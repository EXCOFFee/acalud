import PDFDocument from 'pdfkit';
import { COLOR_MARCA, COLOR_TEXTO_SUAVE } from './pdf-primitivas';
import { CONDICION, type DatosReportePi, horas, LEYENDA_ANONIMIZACION, rotacion } from './reporte-pi-datos';

const A4_ANCHO = 595.28;
const A4_ALTO = 841.89;
const M = 50;
const ANCHO = A4_ANCHO - M * 2;
/** Línea más baja utilizable antes del pie de página. */
const LIMITE = A4_ALTO - M - 30;
const num = (n: number) => n.toLocaleString('es-AR');

/**
 * CU-29 paso 6 · Documento formal del PI en A4 (RNF-01): encabezado institucional con filtros y
 * leyenda legal, KPIs (bloque 1), juegos / habilidades / flota (bloque 2), indicadores del PI con
 * n y versiones (bloque 3, observaciones opcionales) y pie con numeración y sello en cada página.
 * Sin precios ni contenido comercial (RN-01).
 */
export async function generarPdfReportePi(d: DatosReportePi): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: M,
      bufferPages: true, // para numerar "Página X de Y" al final
      compress: false, // mismo criterio que el resto de los PDF del módulo (legible por pdf-parse en tests)
      info: { Title: `Reporte del Proyecto Institucional — ${d.membrete.nombre}`, Author: 'Acalud' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    /** Evita cortes bruscos: si el bloque no entra en lo que queda de la hoja, empieza otra. */
    const asegurar = (alto: number): void => {
      if (doc.y + alto > LIMITE) doc.addPage();
    };
    const seccion = (titulo: string): void => {
      asegurar(60);
      doc.moveDown(0.8);
      doc.font('Helvetica-Bold').fontSize(12).fillColor(COLOR_MARCA).text(titulo, M, doc.y, { width: ANCHO });
      doc.moveTo(M, doc.y + 2).lineTo(M + ANCHO, doc.y + 2).strokeColor(COLOR_MARCA).lineWidth(0.8).stroke();
      doc.moveDown(0.5);
      doc.font('Helvetica').fontSize(10).fillColor('#000');
    };
    const par = (etiqueta: string, valor: string): void => {
      asegurar(16);
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#000').text(`${etiqueta}: `, M, doc.y, { continued: true, width: ANCHO }).font('Helvetica').text(valor);
    };
    /** Fila de tabla simple con columnas de ancho fijo; nunca se parte entre hojas. */
    const fila = (celdas: string[], anchos: number[], negrita = false): void => {
      asegurar(18);
      const y = doc.y;
      let x = M;
      doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor('#000');
      celdas.forEach((c, i) => {
        doc.text(c, x, y, { width: anchos[i]! - 6, ellipsis: true, lineBreak: false });
        x += anchos[i]!;
      });
      doc.y = y + 15;
    };
    const barra = (etiqueta: string, valor: number, maximo: number, sufijo = ''): void => {
      asegurar(18);
      const y = doc.y;
      const anchoMax = ANCHO - 230;
      const ancho = maximo > 0 ? Math.max(2, (valor / maximo) * anchoMax) : 0;
      doc.font('Helvetica').fontSize(9).fillColor('#000').text(etiqueta, M, y, { width: 165, ellipsis: true, lineBreak: false });
      doc.roundedRect(M + 170, y + 1, ancho, 9, 2).fill(COLOR_MARCA);
      doc.fillColor('#000').text(`${num(valor)}${sufijo}`, M + 176 + ancho, y, { lineBreak: false });
      doc.y = y + 16;
    };

    // Encabezado institucional.
    doc.font('Helvetica-Bold').fontSize(18).fillColor(COLOR_MARCA).text('Reporte del Proyecto Institucional', M, M, { width: ANCHO });
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#000').text(d.membrete.nombre, { width: ANCHO });
    doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXTO_SUAVE);
    doc.text(`CUIT ${d.membrete.cuit} · Gestión ${d.membrete.gestion ?? '—'}`, { width: ANCHO });
    doc.text(`Emitido el ${d.emitido.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}`, { width: ANCHO });
    doc.moveDown(0.5);
    doc.font('Helvetica').fontSize(9).fillColor('#000');
    for (const f of d.filtros) par(f.campo, f.valor);
    doc.moveDown(0.4);
    doc.font('Helvetica-Oblique').fontSize(8.5).fillColor(COLOR_TEXTO_SUAVE).text(LEYENDA_ANONIMIZACION, M, doc.y, { width: ANCHO });

    // Bloque 1 — KPIs.
    seccion('1. Indicadores principales');
    const k = d.kpis;
    par('Sesiones áulicas', num(k.sesiones));
    par('Alumnos alcanzados (participaciones por curso)', num(k.alumnos));
    par('Horas de juego pedagógico', num(horas(k.minutos)));
    par('Satisfacción general promedio', k.satisfaccionPromedio === null ? '—' : `${num(k.satisfaccionPromedio)} / 5`);
    par('Docentes participantes', num(k.docentes));
    const rot = rotacion(k);
    par('Rotación de la flota', rot === null ? '—' : `${num(rot)} préstamos por ejemplar (${num(k.prestamos)} préstamos, ${num(k.ejemplares)} ejemplares)`);

    // Bloque 2 — juegos, habilidades y flota.
    seccion('2. Uso de la ludoteca');
    if (d.graficos.juegos.length > 0) {
      doc.font('Helvetica-Bold').fontSize(10).text('Juegos más utilizados', M, doc.y);
      doc.moveDown(0.3);
      const anchos = [ANCHO - 170, 80, 90];
      fila(['Juego', 'Sesiones', 'Satisfacción'], anchos, true);
      for (const j of d.graficos.juegos) fila([j.titulo, num(j.sesiones), `${num(j.satisfaccionPromedio)} / 5`], anchos);
      doc.moveDown(0.6);
    }
    if (d.graficos.habilidades.length > 0) {
      asegurar(40);
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#000').text('Habilidades blandas trabajadas (sesiones)', M, doc.y);
      doc.moveDown(0.3);
      const max = Math.max(...d.graficos.habilidades.map((h) => h.sesiones));
      for (const h of d.graficos.habilidades) barra(h.nombre, h.sesiones, max);
      doc.moveDown(0.6);
    }
    asegurar(90);
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#000').text('Estado de los ejemplares físicos', M, doc.y);
    doc.moveDown(0.3);
    const cond = d.graficos.flota.condicion;
    const maxCond = Math.max(1, ...Object.values(cond));
    for (const [c, n] of Object.entries(cond)) barra(CONDICION[c] ?? c, n, maxCond);
    doc.font('Helvetica').fontSize(9).fillColor(COLOR_TEXTO_SUAVE).text(`Préstamos del período: ${d.graficos.flota.prestamosAbiertos} abiertos · ${d.graficos.flota.prestamosDevueltos} devueltos`, M, doc.y);

    // Bloque 3 — indicadores del PI (RN-25.2: n y versiones siempre visibles).
    seccion('3. Indicadores del cuestionario del PI');
    const indicadores = d.indicadores.filter((i) => i.tipo !== 'short_text' || d.incluirObservaciones);
    if (indicadores.length === 0) {
      doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXTO_SUAVE).text('Las sesiones del período relevaron solo el núcleo fijo.', M, doc.y, { width: ANCHO });
    }
    for (const i of indicadores) {
      asegurar(50);
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#000').text(i.etiqueta, M, doc.y, { width: ANCHO });
      doc.font('Helvetica').fontSize(8.5).fillColor(COLOR_TEXTO_SUAVE).text(`n = ${i.n} sesiones · ${i.versiones.length === 1 ? 'versión' : 'versiones'} ${i.versiones.map((v) => `v${v}`).join(', ')}`, M, doc.y);
      doc.moveDown(0.2);
      if (i.tipo === 'short_text') {
        doc.font('Helvetica').fontSize(9).fillColor('#000');
        for (const o of i.textos) {
          asegurar(16);
          doc.text(`${o.fecha.slice(8, 10)}/${o.fecha.slice(5, 7)} — ${o.texto}`, M + 8, doc.y, { width: ANCHO - 8 });
        }
      } else {
        if (i.promedio !== null) doc.font('Helvetica-Bold').fontSize(9).fillColor('#000').text(`Promedio: ${num(i.promedio)} / 5`, M, doc.y);
        const max = Math.max(1, ...i.distribucion.map((x) => x.cantidad));
        for (const x of i.distribucion) {
          const pct = i.n === 0 ? 0 : Math.round((x.cantidad / i.n) * 100);
          barra(i.tipo === 'scale_1_5' ? `${x.valor} de 5` : x.valor, x.cantidad, max, ` (${pct}%)`);
        }
      }
      doc.moveDown(0.6);
    }

    // Pie en cada página: sello y numeración.
    const rango = doc.bufferedPageRange();
    for (let p = rango.start; p < rango.start + rango.count; p++) {
      doc.switchToPage(p);
      // Sin margen inferior mientras se escribe el pie: si no, pdfkit agregaría una hoja en blanco.
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(8).fillColor(COLOR_TEXTO_SUAVE);
      doc.text('Generado por Módulo Ludotecas Acalud — Uso Institucional Exclusivo', M, A4_ALTO - M - 10, { width: ANCHO, align: 'left', lineBreak: false });
      doc.text(`Página ${p - rango.start + 1} de ${rango.count}`, M, A4_ALTO - M - 10, { width: ANCHO, align: 'right', lineBreak: false });
    }
    doc.end();
  });
}
