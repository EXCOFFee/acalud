import ExcelJS from 'exceljs';
import { celdaSegura, valorLegible } from '../domain/reporte-pi';
import { CONDICION, type DatosReportePi, horas, LEYENDA_ANONIMIZACION, rotacion, UBICACION } from './reporte-pi-datos';

/** RN-29.2: todo texto que viene de usuarios pasa por `celdaSegura` antes de ir a una celda. */
const t = (v: string | null | undefined): string => celdaSegura(v ?? '');

/** CU-29 paso 6 · Libro multi-hoja: Resumen_PI, Sesiones_Detalle, Indicadores_PI y Rotacion_Ejemplares. */
export async function generarExcelReportePi(d: DatosReportePi): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Acalud';
  libro.created = d.emitido;

  // Hoja 1 — metadatos, filtros y KPIs.
  const resumen = libro.addWorksheet('Resumen_PI');
  resumen.columns = [
    { header: 'Campo', key: 'campo', width: 34 },
    { header: 'Valor', key: 'valor', width: 60 },
  ];
  resumen.addRows([
    { campo: 'Institución', valor: t(d.membrete.nombre) },
    { campo: 'CUIT', valor: d.membrete.cuit },
    { campo: 'Tipo de gestión', valor: d.membrete.gestion === 'estatal' ? 'Estatal' : d.membrete.gestion === 'privada' ? 'Privada' : '—' },
    { campo: 'Emitido', valor: d.emitido.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) },
    ...d.filtros.map((f) => ({ campo: `Filtro · ${f.campo}`, valor: t(f.valor) })),
    { campo: 'Sesiones áulicas', valor: d.kpis.sesiones },
    { campo: 'Alumnos alcanzados (participaciones)', valor: d.kpis.alumnos },
    { campo: 'Horas de juego', valor: horas(d.kpis.minutos) },
    { campo: 'Satisfacción promedio (1 a 5)', valor: d.kpis.satisfaccionPromedio ?? '—' },
    { campo: 'Docentes participantes', valor: d.kpis.docentes },
    { campo: 'Préstamos del período', valor: d.kpis.prestamos },
    { campo: 'Rotación (préstamos por ejemplar)', valor: rotacion(d.kpis) ?? '—' },
    { campo: 'Nota', valor: LEYENDA_ANONIMIZACION },
  ]);
  resumen.getRow(1).font = { bold: true };
  resumen.getColumn('valor').alignment = { wrapText: true, vertical: 'top' };

  // Hoja 2 — una fila por sesión + una columna por field_key (RN-05: vacía si la versión no lo tenía).
  const claves = [...new Set(d.respuestas.map((r) => r.clave))].sort();
  const porSesion = new Map<string, Map<string, string | number>>();
  for (const r of d.respuestas) {
    const m = porSesion.get(r.sesionId) ?? new Map<string, string | number>();
    const v = valorLegible(r);
    m.set(r.clave, typeof v === 'string' ? t(v) : v);
    porSesion.set(r.sesionId, m);
  }
  const detalle = libro.addWorksheet('Sesiones_Detalle');
  detalle.columns = [
    { header: 'Fecha', key: 'fecha', width: 12 },
    { header: 'Docente', key: 'docente', width: 28 },
    { header: 'Juego', key: 'juego', width: 28 },
    { header: 'Curso / División', key: 'curso', width: 18 },
    { header: 'Alumnos', key: 'alumnos', width: 10 },
    { header: 'Duración (min)', key: 'duracion', width: 14 },
    { header: 'Satisfacción', key: 'satisfaccion', width: 12 },
    { header: 'Versión del cuestionario', key: 'version', width: 22 },
    ...claves.map((c) => ({ header: c, key: `pi_${c}`, width: 24 })),
  ];
  for (const s of d.sesiones) {
    const resp = porSesion.get(s.id);
    detalle.addRow({
      fecha: s.fecha,
      docente: t(s.docente),
      juego: t(s.titulo),
      curso: t(s.curso),
      alumnos: s.alumnos,
      duracion: s.duracion,
      satisfaccion: s.satisfaccion,
      version: `v${s.version}`,
      ...Object.fromEntries(claves.map((c) => [`pi_${c}`, resp?.get(c) ?? ''])),
    });
  }
  detalle.getRow(1).font = { bold: true };
  detalle.views = [{ state: 'frozen', ySplit: 1 }];

  // Hoja 3 — indicadores agregados (sin los textos libres).
  const ind = libro.addWorksheet('Indicadores_PI');
  ind.columns = [
    { header: 'Clave', key: 'clave', width: 22 },
    { header: 'Pregunta', key: 'pregunta', width: 40 },
    { header: 'Tipo', key: 'tipo', width: 16 },
    { header: 'Versiones', key: 'versiones', width: 14 },
    { header: 'n (sesiones)', key: 'n', width: 12 },
    { header: 'Promedio', key: 'promedio', width: 10 },
    { header: 'Valor u opción', key: 'valor', width: 26 },
    { header: 'Cantidad', key: 'cantidad', width: 10 },
  ];
  const TIPO: Record<string, string> = { scale_1_5: 'Escala 1 a 5', single_choice: 'Selección única', multi_choice: 'Selección múltiple', boolean: 'Sí / No' };
  for (const i of d.indicadores.filter((x) => x.tipo !== 'short_text')) {
    for (const [k, dist] of i.distribucion.entries()) {
      ind.addRow({
        clave: i.clave,
        pregunta: t(i.etiqueta),
        tipo: TIPO[i.tipo] ?? i.tipo,
        versiones: i.versiones.map((v) => `v${v}`).join(', '),
        n: i.n,
        promedio: k === 0 && i.promedio !== null ? i.promedio : '',
        valor: t(dist.valor),
        cantidad: dist.cantidad,
      });
    }
  }
  ind.getRow(1).font = { bold: true };
  if (d.incluirObservaciones) {
    const obs = libro.addWorksheet('Observaciones_PI');
    obs.columns = [
      { header: 'Pregunta', key: 'pregunta', width: 36 },
      { header: 'Fecha', key: 'fecha', width: 12 },
      { header: 'Observación', key: 'texto', width: 70 },
    ];
    for (const i of d.indicadores.filter((x) => x.tipo === 'short_text')) {
      for (const o of i.textos) obs.addRow({ pregunta: t(i.etiqueta), fecha: o.fecha, texto: t(o.texto) });
    }
    obs.getRow(1).font = { bold: true };
  }

  // Hoja 4 — rotación y estado por ejemplar.
  const rot = libro.addWorksheet('Rotacion_Ejemplares');
  rot.columns = [
    { header: 'Código', key: 'codigo', width: 22 },
    { header: 'Juego', key: 'juego', width: 30 },
    { header: 'Préstamos en el período', key: 'prestamos', width: 22 },
    { header: 'Estado de conservación', key: 'condicion', width: 22 },
    { header: 'Ubicación actual', key: 'ubicacion', width: 22 },
  ];
  for (const e of d.rotacion) {
    rot.addRow({ codigo: e.codigo, juego: t(e.titulo), prestamos: e.prestamos, condicion: CONDICION[e.condicion] ?? e.condicion, ubicacion: UBICACION[e.ubicacion] ?? e.ubicacion });
  }
  rot.getRow(1).font = { bold: true };

  return Buffer.from(await libro.xlsx.writeBuffer());
}
