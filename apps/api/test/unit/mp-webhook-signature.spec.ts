import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  antiguedadTsMp,
  firmaWebhookMpEsValida,
  toleranciaWebhookMp,
  verificarWebhookMp,
} from '../../src/platform/security/mp-webhook-signature';

const SECRET = 'secreto-de-prueba';

function firmar(dataId: string, xRequestId: string, ts: string, secret = SECRET): string {
  const manifest = `id:${dataId};request-id:${xRequestId};ts:${ts};`;
  const hash = createHmac('sha256', secret).update(manifest).digest('hex');
  return `ts=${ts},v1=${hash}`;
}

describe('firmaWebhookMpEsValida (CU-12 RN-004/RNF-002/A7)', () => {
  it('acepta una firma calculada con el mismo manifest y secreto', () => {
    const xSignature = firmar('123456789', 'req-1', '1700000000000');
    expect(
      firmaWebhookMpEsValida({ xSignature, xRequestId: 'req-1', dataId: '123456789', secret: SECRET }),
    ).toBe(true);
  });

  it('rechaza si el secreto no coincide', () => {
    const xSignature = firmar('123456789', 'req-1', '1700000000000', 'otro-secreto');
    expect(
      firmaWebhookMpEsValida({ xSignature, xRequestId: 'req-1', dataId: '123456789', secret: SECRET }),
    ).toBe(false);
  });

  it('rechaza si el data.id no coincide con el firmado (forgery)', () => {
    const xSignature = firmar('123456789', 'req-1', '1700000000000');
    expect(
      firmaWebhookMpEsValida({ xSignature, xRequestId: 'req-1', dataId: 'otro-id', secret: SECRET }),
    ).toBe(false);
  });

  it('rechaza si falta el header x-signature', () => {
    expect(
      firmaWebhookMpEsValida({ xSignature: undefined, xRequestId: 'req-1', dataId: '1', secret: SECRET }),
    ).toBe(false);
  });

  it('rechaza un header malformado (sin v1)', () => {
    expect(
      firmaWebhookMpEsValida({
        xSignature: 'ts=1700000000000',
        xRequestId: 'req-1',
        dataId: '1',
        secret: SECRET,
      }),
    ).toBe(false);
  });

  it('rechaza si falta el secreto configurado', () => {
    const xSignature = firmar('123456789', 'req-1', '1700000000000');
    expect(
      firmaWebhookMpEsValida({ xSignature, xRequestId: 'req-1', dataId: '123456789', secret: '' }),
    ).toBe(false);
  });
});

// B-8 (auditoría del 09/12/2026): antigüedad del `ts`. MP lo manda en segundos (doc: `ts=1704908010`).
describe('verificarWebhookMp · antigüedad del ts', () => {
  const AHORA_MS = 1_704_908_010_000; // = ts 1704908010 en segundos
  const base = { xRequestId: 'req-1', dataId: '123', secret: SECRET, ahoraMs: AHORA_MS };

  it('lee `ts` en segundos (y tolera milisegundos por si MP lo cambia)', () => {
    expect(antiguedadTsMp('ts=1704908010,v1=x', AHORA_MS)).toBe(0);
    expect(antiguedadTsMp('ts=1704907110,v1=x', AHORA_MS)).toBe(900); // reintento 15 min después
    expect(antiguedadTsMp('ts=1704908010000,v1=x', AHORA_MS)).toBe(0);
    expect(antiguedadTsMp('ts=1704908070,v1=x', AHORA_MS)).toBe(-60); // reloj de MP adelantado
    expect(antiguedadTsMp('v1=x', AHORA_MS)).toBeNull();
    expect(antiguedadTsMp('ts=abc,v1=x', AHORA_MS)).toBeNull();
  });

  it('sin tolerancia configurada (por defecto) acepta un ts viejo con firma válida y lo informa', () => {
    const viejo = String(1_704_908_010 - 3 * 3600);
    const r = verificarWebhookMp({ ...base, xSignature: firmar('123', 'req-1', viejo) });
    expect(r).toEqual({ valida: true, antiguedadS: 3 * 3600 });
  });

  it('con tolerancia, rechaza por antigüedad un ts fuera de la ventana (pasado o futuro)', () => {
    const viejo = firmar('123', 'req-1', String(1_704_908_010 - 301));
    const futuro = firmar('123', 'req-1', String(1_704_908_010 + 301));
    expect(verificarWebhookMp({ ...base, xSignature: viejo, toleranciaS: 300 })).toEqual({ valida: false, motivo: 'antiguedad', antiguedadS: 301 });
    expect(verificarWebhookMp({ ...base, xSignature: futuro, toleranciaS: 300 })).toMatchObject({ valida: false, motivo: 'antiguedad' });
    const dentro = firmar('123', 'req-1', String(1_704_908_010 - 300));
    expect(verificarWebhookMp({ ...base, xSignature: dentro, toleranciaS: 300 }).valida).toBe(true);
  });

  it('la firma se controla antes que la antigüedad: un ts falsificado da motivo firma', () => {
    const firmado = firmar('123', 'req-1', '1704908010');
    const adulterado = firmado.replace('ts=1704908010', 'ts=1704908011');
    expect(verificarWebhookMp({ ...base, xSignature: adulterado, toleranciaS: 300 })).toMatchObject({ valida: false, motivo: 'firma' });
  });

  it('MP_WEBHOOK_TOLERANCIA_S: vacía, cero, negativa o no numérica = apagada', () => {
    expect(toleranciaWebhookMp(undefined)).toBeUndefined();
    expect(toleranciaWebhookMp('')).toBeUndefined();
    expect(toleranciaWebhookMp('0')).toBeUndefined();
    expect(toleranciaWebhookMp('-5')).toBeUndefined();
    expect(toleranciaWebhookMp('cinco')).toBeUndefined();
    expect(toleranciaWebhookMp('3600')).toBe(3600);
  });
});
