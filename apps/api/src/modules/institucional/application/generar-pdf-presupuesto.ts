import PDFDocument from 'pdfkit';
import type { CicloFacturacion } from '../domain/ports/cotizaciones.repository';
import { COLOR_TEXTO_SUAVE } from './pdf-primitivas';

/** Identidad v2 (decisión del plan v2): violeta de los mockups; el tono oscuro da contraste AA sobre blanco. */
const COLOR_MARCA = '#670092';

/**
 * Membrete fiscal de Acalud. Decisión del usuario (2026-12-03): se configura por variables de
 * entorno y el PDF muestra solo los datos cargados; nada fiscal queda escrito en el código.
 */
export interface DatosEmisorAcalud {
  razonSocial: string | null;
  cuit: string | null;
  domicilio: string | null;
  condicionIva: string | null;
}

export interface DatosPresupuestoPdf {
  numero: number;
  /** YYYY-MM-DD. */
  fechaEmision: string;
  validaHasta: string;
  emisor: DatosEmisorAcalud;
  institucion: {
    razonSocial: string;
    cuit: string;
    domicilio: string | null;
    entidadFacturacion: string | null;
  };
  items: { titulo: string; cantidad: number }[];
  jornadas: number;
  precio: number;
  ciclo: CicloFacturacion;
  notas: string | null;
  /** Vista previa (paso 6): marca de agua para que no circule como documento válido. */
  borrador?: boolean;
}

// A4 (RNF-01): 595.28 × 841.89 pt.
const A4_ANCHO = 595.28;
const A4_ALTO = 841.89;
const M = 50;
const ANCHO = A4_ANCHO - M * 2;

export const fechaAr = (iso: string): string => {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
};

const pesos = (n: number): string =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 }).format(n);

/**
 * CU-33 paso 10 · Presupuesto Formal en PDF, apto para Dirección o Cooperadora Escolar
 * (Decreto 2299/11). Contenido exigido por el CU: membrete y datos fiscales de Acalud, número,
 * fechas de emisión y validez, destinatario (institución + entidad de facturación), títulos y
 * cantidades en comodato, jornadas, cobertura de mantenimiento/reposición, importe y ciclo,
 * medios de pago, cláusula de comodato (RN-03) y observaciones.
 */
export async function generarPdfPresupuesto(d: DatosPresupuestoPdf): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: M,
      // Igual que los otros PDF del módulo: sin compresión, legible por cualquier lector (y por
      // pdf-parse en los tests). Para 1–2 páginas de texto la diferencia de tamaño es mínima.
      compress: false,
      info: { Title: `Presupuesto Formal #${d.numero}`, Author: 'Acalud' },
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
      doc.font('Helvetica-Bold').text(`${etiqueta}: `, { continued: true }).font('Helvetica').text(valor);
    };

    if (d.borrador) {
      doc.save().rotate(-35, { origin: [A4_ANCHO / 2, A4_ALTO / 2] });
      doc.font('Helvetica-Bold').fontSize(90).fillColor('#e6e6e6').text('BORRADOR', 0, A4_ALTO / 2 - 50, { width: A4_ANCHO, align: 'center' });
      doc.restore();
    }

    // ── Membrete ────────────────────────────────────────────────────────────
    doc.font('Helvetica-Bold').fontSize(24).fillColor(COLOR_MARCA).text('Acalud', M, M);
    doc.font('Helvetica').fontSize(9).fillColor(COLOR_TEXTO_SUAVE);
    const fiscales = [
      d.emisor.razonSocial,
      d.emisor.cuit && `CUIT ${d.emisor.cuit}`,
      d.emisor.condicionIva,
      d.emisor.domicilio,
    ].filter((x): x is string => Boolean(x));
    for (const linea of fiscales) doc.text(linea);

    const yCabecera = M;
    doc.font('Helvetica-Bold').fontSize(14).fillColor('#000').text(`Presupuesto Formal #${d.numero}`, M, yCabecera, { width: ANCHO, align: 'right' });
    doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXTO_SUAVE);
    doc.text(`Fecha de emisión: ${fechaAr(d.fechaEmision)}`, M, doc.y, { width: ANCHO, align: 'right' });
    doc.text(`Válido hasta: ${fechaAr(d.validaHasta)}`, M, doc.y, { width: ANCHO, align: 'right' });
    doc.y = Math.max(doc.y, M + 24 + fiscales.length * 11);
    doc.x = M;

    // ── Destinatario ────────────────────────────────────────────────────────
    seccion('Destinatario');
    dato('Institución', d.institucion.razonSocial);
    dato('CUIT', d.institucion.cuit);
    if (d.institucion.domicilio) dato('Domicilio', d.institucion.domicilio);
    if (d.institucion.entidadFacturacion) dato('Cooperadora / Entidad de facturación', d.institucion.entidadFacturacion);

    // ── Detalle ─────────────────────────────────────────────────────────────
    seccion('Ludoteca en comodato');
    const colCant = M + ANCHO - 90;
    const yTitulos = doc.y;
    doc.font('Helvetica-Bold').text('Ejemplares', colCant, yTitulos, { width: 90, align: 'right' });
    doc.text('Título', M, yTitulos, { width: ANCHO - 100 });
    doc.font('Helvetica');
    let total = 0;
    for (const it of d.items) {
      if (doc.y > A4_ALTO - M - 40) doc.addPage();
      const y = doc.y + 3;
      doc.text(it.titulo, M, y, { width: ANCHO - 100 });
      const yFin = doc.y;
      doc.text(String(it.cantidad), colCant, y, { width: 90, align: 'right' });
      doc.y = yFin;
      total += it.cantidad;
    }
    doc.moveTo(M, doc.y + 3).lineTo(M + ANCHO, doc.y + 3).strokeColor('#cccccc').lineWidth(0.5).stroke();
    doc.y += 6;
    doc.font('Helvetica-Bold').text(`Total de ejemplares: ${total}`, M, doc.y, { width: ANCHO, align: 'right' });
    doc.font('Helvetica').moveDown(0.6);
    doc.x = M;
    dato('Jornadas especiales incluidas', String(d.jornadas));
    doc.text('Incluye la cobertura de mantenimiento y reposición de los ejemplares cedidos durante la vigencia del servicio.');

    // ── Condiciones económicas ──────────────────────────────────────────────
    seccion('Condiciones económicas');
    dato('Importe acordado', `${pesos(d.precio)} ${d.ciclo === 'monthly' ? 'por mes' : 'por año'}`);
    dato('Ciclo de facturación', d.ciclo === 'monthly' ? 'Mensual' : 'Anual');
    dato('Medios de pago aceptados', 'Transferencia, Orden de Compra, Mercado Pago');

    // ── Comodato (RN-03) y observaciones ────────────────────────────────────
    seccion('Cláusula de comodato');
    doc.text(
      'Los ejemplares físicos se entregan en préstamo en comodato y son propiedad de Acalud. El servicio incluye su ' +
        'mantenimiento y la institución asume la obligación de permitir su recupero físico al finalizar o cancelar el servicio.',
      { align: 'justify' },
    );
    if (d.notas) {
      seccion('Observaciones');
      doc.text(d.notas, { align: 'justify' });
    }

    doc.end();
  });
}
