import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Verificación de la firma de un webhook de Mercado Pago (CU-12 RN-004/RNF-002/A7).
 *
 * Algoritmo verificado contra el código fuente oficial de `mercadopago/sdk-nodejs`
 * (`src/utils/webhook/index.ts`), no documentado con precisión en la doc pública:
 *  - Header `x-signature`: `ts=<epoch_s>,v1=<hmac_hex>` (orden de claves no garantizado). `ts` va en
 *    SEGUNDOS: el SDK hace `Number(ts) * 1000` y el ejemplo de la doc es `ts=1704908010` (V116;
 *    antes este comentario decía milisegundos, sin efecto porque `ts` solo entra al HMAC como texto).
 *  - Manifest: `id:<dataId>;request-id:<xRequestId>;ts:<ts>;` — los pares con valor ausente se
 *    omiten, `ts` siempre va. `dataId` es el query param `data.id` de la notificación (NO el
 *    body: la firma no cubre el body).
 *  - HMAC-SHA256 hex de ese manifest con `MP_WEBHOOK_SECRET` como clave, comparado contra `v1`
 *    en tiempo constante.
 */
export function firmaWebhookMpEsValida(input: {
  xSignature: string | undefined;
  xRequestId: string | undefined;
  dataId: string | undefined;
  secret: string;
}): boolean {
  if (!input.xSignature || !input.secret) return false;

  let ts: string | undefined;
  let hashV1: string | undefined;
  for (const parte of input.xSignature.split(',')) {
    const [clave, valor] = parte.split('=').map((s) => s.trim());
    if (clave === 'ts') ts = valor;
    else if (clave === 'v1') hashV1 = valor;
  }
  if (!ts || !hashV1) return false;

  const partes: string[] = [];
  if (input.dataId) partes.push(`id:${input.dataId}`);
  if (input.xRequestId) partes.push(`request-id:${input.xRequestId}`);
  partes.push(`ts:${ts}`);
  const manifest = partes.join(';') + ';';

  const calculado = createHmac('sha256', input.secret).update(manifest).digest('hex');

  const a = Buffer.from(calculado);
  const b = Buffer.from(hashV1);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Valor de una clave (`ts`, `v1`) del header `x-signature`, o `undefined` si no está. */
function claveDeFirma(xSignature: string | undefined, buscada: string): string | undefined {
  for (const parte of (xSignature ?? '').split(',')) {
    const [clave, valor] = parte.split('=').map((s) => s.trim());
    if (clave === buscada) return valor;
  }
  return undefined;
}

/**
 * Segundos entre el `ts` firmado y `ahoraMs` (negativo si el `ts` está en el futuro), o `null` si
 * el header no trae un `ts` numérico. La doc no declara la unidad: un valor de 13 dígitos o más se
 * toma como milisegundos, por las dudas.
 */
export function antiguedadTsMp(xSignature: string | undefined, ahoraMs: number = Date.now()): number | null {
  const crudo = claveDeFirma(xSignature, 'ts');
  if (crudo === undefined || !/^\d+$/.test(crudo)) return null;
  const n = Number(crudo);
  const tsSegundos = n >= 1e12 ? n / 1000 : n;
  return Math.round(ahoraMs / 1000 - tsSegundos);
}

/**
 * Tolerancia de antigüedad del `ts` en segundos (`MP_WEBHOOK_TOLERANCIA_S`), o `undefined` si no
 * está configurada (no se controla). Apagada por defecto, como en el SDK oficial: MP reintenta
 * cada 15 minutos y la doc no dice si el reintento lleva un `ts` nuevo; una ventana corta podría
 * rechazar la confirmación de un pago real. Se enciende después de medir los reintentos reales
 * con la antigüedad que registran los controllers.
 */
export function toleranciaWebhookMp(valor: string | undefined = process.env.MP_WEBHOOK_TOLERANCIA_S): number | undefined {
  if (valor === undefined || valor.trim() === '') return undefined;
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export type VerificacionWebhookMp =
  | { valida: true; antiguedadS: number | null }
  | { valida: false; motivo: 'firma' | 'antiguedad'; antiguedadS: number | null };

/**
 * Firma (siempre) y, si hay tolerancia, antigüedad del `ts` en valor absoluto (también cubre un
 * reloj adelantado), como `toleranceSeconds` del SDK: se controla después del HMAC, así un `ts`
 * falsificado nunca llega a evaluarse. Auditoría del 09/12/2026, B-8.
 */
export function verificarWebhookMp(input: {
  xSignature: string | undefined;
  xRequestId: string | undefined;
  dataId: string | undefined;
  secret: string;
  toleranciaS?: number | undefined;
  ahoraMs?: number | undefined;
}): VerificacionWebhookMp {
  const antiguedadS = antiguedadTsMp(input.xSignature, input.ahoraMs);
  if (!firmaWebhookMpEsValida(input)) return { valida: false, motivo: 'firma', antiguedadS };
  if (input.toleranciaS !== undefined && (antiguedadS === null || Math.abs(antiguedadS) > input.toleranciaS)) {
    return { valida: false, motivo: 'antiguedad', antiguedadS };
  }
  return { valida: true, antiguedadS };
}
