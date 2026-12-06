import PDFDocument from 'pdfkit';
import type { DetalleOrdenHistorial } from '../domain/ports/historial.repository';

/** Membrete de Acalud: viene de las variables de entorno y el PDF muestra solo lo cargado (igual que CU-33). */
export interface EmisorComprobante {
  razonSocial: string | null;
  cuit: string | null;
  domicilio: string | null;
  condicionIva: string | null;
}

const COLOR_MARCA = '#670092'; // identidad v2: violeta, contraste AA sobre blanco
const COLOR_SUAVE = '#4f4253';
// A4: 595.28 × 841.89 pt.
const A4_ANCHO = 595.28;
const A4_ALTO = 841.89;
const M = 50;
const ANCHO = A4_ANCHO - M * 2;

const ETIQUETA_ESTADO: Record<string, string> = {
  pending: 'Pendiente de pago',
  under_review: 'En revisión',
  paid: 'Pagado',
  preparing: 'En preparación',
  shipped: 'Despachado',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
};
const ETIQUETA_MEDIO: Record<string, string> = { mercado_pago: 'Mercado Pago', bank_transfer: 'Transferencia bancaria' };
const ETIQUETA_ENVIO: Record<string, string> = {
  home_delivery: 'Envío a domicilio',
  branch_pickup: 'Retiro en sucursal del correo',
  acalud_pickup: 'Retiro en punto Acalud',
};

const pesos = (n: number): string =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 }).format(n);
const fechaHoraAr = (d: Date): string =>
  new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Argentina/Buenos_Aires' }).format(d);

/**
 * CU-13 A4 · Comprobante resumen de la compra, A4. Es una constancia de la orden —no una factura—
 * y toma todos los importes de los campos congelados (RN-13.3): nada se recalcula contra el precio vigente.
 */
export async function generarPdfComprobante(o: DetalleOrdenHistorial, emisor: EmisorComprobante): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: M,
      compress: false, // legible por cualquier lector y por pdf-parse en los tests
      info: { Title: `Comprobante de compra #${o.numero}`, Author: 'Acalud' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const seccion = (titulo: string): void => {
      doc.moveDown(1.2);
      doc.font('Helvetica-Bold').fontSize(11).fillColor(COLOR_MARCA).text(titulo.toUpperCase(), M, doc.y, { width: ANCHO });
      doc.moveTo(M, doc.y + 2).lineTo(M + ANCHO, doc.y + 2).strokeColor(COLOR_MARCA).lineWidth(0.6).stroke();
      doc.moveDown(0.5);
      doc.font('Helvetica').fontSize(10).fillColor('#000');
    };
    const dato = (etiqueta: string, valor: string): void => {
      doc.font('Helvetica-Bold').text(`${etiqueta}: `, M, doc.y, { continued: true }).font('Helvetica').text(valor);
    };

    // ── Membrete ──
    doc.font('Helvetica-Bold').fontSize(24).fillColor(COLOR_MARCA).text('Acalud', M, M);
    doc.font('Helvetica').fontSize(9).fillColor(COLOR_SUAVE);
    const fiscales = [emisor.razonSocial, emisor.cuit && `CUIT ${emisor.cuit}`, emisor.condicionIva, emisor.domicilio].filter(
      (x): x is string => Boolean(x),
    );
    for (const linea of fiscales) doc.text(linea);
    doc.font('Helvetica-Bold').fontSize(14).fillColor('#000').text(`Comprobante de compra #${o.numero}`, M, M, { width: ANCHO, align: 'right' });
    doc.font('Helvetica').fontSize(10).fillColor(COLOR_SUAVE).text(`Fecha de compra: ${fechaHoraAr(o.fecha)}`, M, doc.y, { width: ANCHO, align: 'right' });
    doc.y = Math.max(doc.y, M + 24 + fiscales.length * 11);
    doc.x = M;
    doc.fillColor('#000');

    // ── Datos de la orden ──
    seccion('Orden');
    dato('Estado', ETIQUETA_ESTADO[o.estado] ?? o.estado);
    dato('Medio de pago', ETIQUETA_MEDIO[o.medio_pago] ?? o.medio_pago);

    // ── Productos ──
    seccion('Productos');
    const colSub = M + ANCHO - 80;
    const colPrecio = colSub - 90;
    const colCant = colPrecio - 50;
    const anchoTitulo = colCant - M - 8;
    const yEnc = doc.y;
    doc.font('Helvetica-Bold');
    doc.text('Juego', M, yEnc, { width: anchoTitulo });
    doc.text('Cant.', colCant, yEnc, { width: 45, align: 'right' });
    doc.text('Precio unit.', colPrecio, yEnc, { width: 85, align: 'right' });
    doc.text('Subtotal', colSub, yEnc, { width: 80, align: 'right' });
    doc.font('Helvetica');
    for (const l of o.lineas) {
      if (doc.y > A4_ALTO - M - 60) doc.addPage();
      const y = doc.y + 4;
      const titulo = l.descuento_pct > 0 ? `${l.nombre} (−${l.descuento_pct}% por volumen)` : l.nombre;
      doc.text(titulo, M, y, { width: anchoTitulo });
      const yFin = doc.y;
      doc.text(String(l.cantidad), colCant, y, { width: 45, align: 'right' });
      doc.text(pesos(l.precio_unitario), colPrecio, y, { width: 85, align: 'right' });
      doc.text(pesos(l.subtotal), colSub, y, { width: 80, align: 'right' });
      doc.y = yFin;
    }
    doc.moveTo(M, doc.y + 4).lineTo(M + ANCHO, doc.y + 4).strokeColor('#cccccc').lineWidth(0.5).stroke();
    doc.y += 10;

    // ── Importes (congelados) ──
    const fila = (etiqueta: string, valor: string, negrita = false): void => {
      doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica');
      const y = doc.y;
      doc.text(etiqueta, M, y, { width: ANCHO - 120, align: 'right' });
      doc.text(valor, M + ANCHO - 110, y, { width: 110, align: 'right' });
    };
    fila('Subtotal', pesos(o.subtotal));
    if (o.descuento_total > 0) fila('Descuento por volumen', `−${pesos(o.descuento_total)}`);
    fila('Envío', o.envio_costo === 0 ? 'Sin costo' : pesos(o.envio_costo));
    fila('Total', pesos(o.total), true);
    doc.font('Helvetica');

    // ── Entrega ──
    seccion('Entrega');
    dato('Modalidad', ETIQUETA_ENVIO[o.modalidad_envio] ?? o.modalidad_envio);
    const d = o.domicilio;
    if (d.calle) dato('Domicilio', `${d.calle} ${d.numero ?? ''}, ${d.localidad ?? ''}, ${d.provincia ?? ''} (CP ${d.codigo_postal ?? ''})`);
    if (o.tracking_code) dato('Código de seguimiento', o.tracking_code);

    doc.moveDown(1.5);
    doc.fontSize(8).fillColor(COLOR_SUAVE).text('Constancia de la compra emitida por Acalud. No reemplaza a la factura.', M, doc.y, { width: ANCHO });
    doc.end();
  });
}
