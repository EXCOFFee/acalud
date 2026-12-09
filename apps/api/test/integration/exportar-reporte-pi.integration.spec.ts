import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import pdfParse from 'pdf-parse';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, escenariosB2B } from './helpers/b2b';

// CU-29 (v2) · Exportar Reporte del PI (PDF / Excel) — Encargado.
let ctx: CtxApp;
let b2b: ReturnType<typeof escenariosB2B>;
let admin: string;

beforeAll(async () => {
  ctx = await levantarApp();
  b2b = escenariosB2B(ctx);
  admin = (await b2b.cuenta('admin')).token;
});

afterAll(async () => {
  await ctx?.detener();
});

const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });

/** Escuela activa con préstamo, cuestionario v2 y dos sesiones (una con un curso "peligroso" para RN-29.2). */
async function escenario() {
  const j = await b2b.juego(`Ubongo ${randomUUID().slice(0, 4)}`, 2);
  const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 2 }], { nombre: `Escuela Nº ${randomUUID().slice(0, 4)} "Sarmiento"` });
  const ejemplares = await b2b.activar(admin, s.suscripcionId);
  const docente = await b2b.miembro(s.institucionId);
  const p = await ctx.request
    .post(`/api/v1/instituciones/${s.institucionId}/ludoteca/prestamos`)
    .set(bearer(s.encargado.token))
    .send({ ejemplar_id: ejemplares[0], docente_miembro_id: docente.miembroId, curso: '5° A' });
  await ctx.request
    .post(`/api/v1/instituciones/${s.institucionId}/cuestionario-pi/versiones`)
    .set(bearer(s.encargado.token))
    .send({
      version_base: 1,
      titulo: 'PI 2026',
      declaracion_privacidad: true,
      campos: [
        { clave: 'equipo', etiqueta: 'Trabajo en equipo', tipo: 'scale_1_5', obligatorio: true },
        { clave: 'nota', etiqueta: 'Observación del grupo', tipo: 'short_text', obligatorio: false },
      ],
    });
  const f = (await ctx.request.get(`/api/v1/instituciones/${s.institucionId}/ludoteca/sesiones/formulario`).set(bearer(docente.token))).body;
  const campo = (et: string) => (f.plantilla.campos as { id: string; etiqueta: string }[]).find((c) => c.etiqueta === et)!.id;
  const cargar = (curso: string, sat: number, extra: unknown[]) =>
    ctx.request
      .post(`/api/v1/instituciones/${s.institucionId}/ludoteca/sesiones`)
      .set(bearer(docente.token))
      .send({ prestamo_id: p.body.prestamo_id, plantilla_id: f.plantilla.id, fecha: hoy(), curso, alumnos: 25, duracion: 40, satisfaccion: sat, respuestas: extra });
  await cargar('5° A', 5, [{ campo_id: campo('Trabajo en equipo'), valor: 4 }, { campo_id: campo('Observación del grupo'), valor: '=HYPERLINK("http://malo")' }]);
  await cargar('=1+1', 3, [{ campo_id: campo('Trabajo en equipo'), valor: 2 }]);
  return { ...s, docente, prestamoId: p.body.prestamo_id as string };
}
type Esc = Awaited<ReturnType<typeof escenario>>;

/** Descarga binaria (superagent no trae parser para pdf/xlsx). */
const exportar = (e: Esc, qs: string, token = e.encargado.token) =>
  ctx.request
    .get(`/api/v1/instituciones/${e.institucionId}/ludoteca/dashboard/exportar${qs}`)
    .set(bearer(token))
    .buffer(true)
    .parse((res, cb) => {
      const partes: Buffer[] = [];
      res.on('data', (c: Buffer) => partes.push(c));
      res.on('end', () => cb(null, Buffer.concat(partes)));
    });
const problema = (r: { body: Buffer }) => JSON.parse(r.body.toString('utf8')) as { type?: string; detail?: string };

describe('CU-29 · exportar reporte del PI', () => {
  it('PDF: membrete, KPIs iguales a CU-28, indicadores con n, leyenda, pie y nombre estándar; audita', async () => {
    const e = await escenario();
    const r = await exportar(e, '?formato=pdf');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.headers['content-disposition']).toMatch(new RegExp(`^attachment; filename="Acalud_Reporte_PI_Escuela_N_[A-Za-z0-9]+_Sarmiento_${hoy()}\\.pdf"$`));
    const texto = (await pdfParse(r.body as Buffer)).text.replace(/\s+/g, ' ');
    expect(texto).toContain('Reporte del Proyecto Institucional');
    expect(texto).toContain('Sarmiento');
    expect(texto).toContain('Sesiones áulicas: 2');
    expect(texto).toContain('Alumnos alcanzados (participaciones por curso): 50');
    expect(texto).toContain('Satisfacción general promedio: 4 / 5');
    expect(texto).toContain('n = 2 sesiones');
    expect(texto).toContain('Decreto 2299/11 y Ley 25.326');
    expect(texto).toContain('Generado por Módulo Ludotecas Acalud — Uso Institucional Exclusivo');
    expect(texto).toMatch(/Página 1 de \d/);
    expect(texto).not.toContain('HYPERLINK'); // sin observaciones: el anexo es opcional (paso 2)
    // RN-29.1: mismas cifras que la pantalla.
    const d = await ctx.request.get(`/api/v1/instituciones/${e.institucionId}/ludoteca/dashboard`).set(bearer(e.encargado.token));
    expect(d.body.kpis).toMatchObject({ sesiones: 2, alumnos: 50, satisfaccion_promedio: 4 });
    const aud = await ctx.pg.query<{ new_values: { formato: string; observaciones: boolean } }>(
      `SELECT new_values FROM audit_log WHERE action = 'pi_report_exported' AND entity_id = $1 AND module = 'b2b' AND entity_type = 'institutions'`,
      [e.institucionId],
    );
    expect(aud.rows[0]!.new_values).toMatchObject({ formato: 'pdf', observaciones: false });
  });

  it('PDF con anexo de observaciones: incluye los textos libres', async () => {
    const e = await escenario();
    const texto = (await pdfParse((await exportar(e, '?formato=pdf&observaciones=true')).body as Buffer)).text;
    expect(texto).toContain('HYPERLINK');
  });

  it('Excel: 4 hojas (+ observaciones), columnas por field_key y celdas neutralizadas (RN-29.2)', async () => {
    const e = await escenario();
    const r = await exportar(e, '?formato=xlsx&observaciones=true');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const libro = new ExcelJS.Workbook();
    // El tipo exacto que pide ExcelJS: con TypeScript 6, `Buffer` a secas ya no le es asignable.
    await libro.xlsx.load(r.body as Parameters<typeof libro.xlsx.load>[0]);
    expect(libro.worksheets.map((w) => w.name)).toEqual(['Resumen_PI', 'Sesiones_Detalle', 'Indicadores_PI', 'Observaciones_PI', 'Rotacion_Ejemplares']);
    const det = libro.getWorksheet('Sesiones_Detalle')!;
    const encabezados = (det.getRow(1).values as unknown[]).slice(1);
    expect(encabezados).toEqual(['Fecha', 'Docente', 'Juego', 'Curso / División', 'Alumnos', 'Duración (min)', 'Satisfacción', 'Versión del cuestionario', 'equipo', 'nota']);
    expect(det.rowCount).toBe(3);
    const celdas = [det.getRow(2).values, det.getRow(3).values].map((v) => (v as unknown[]).slice(1));
    const cursos = celdas.map((c) => c[3]);
    expect(cursos).toContain("'=1+1"); // RN-29.2
    expect(celdas.flat()).toContain('\'=HYPERLINK("http://malo")');
    // RN-05: la sesión sin "nota" deja la celda vacía.
    const sinNota = celdas.find((c) => c[3] === "'=1+1")!;
    expect(sinNota[9] ?? '').toBe('');
    const rot = libro.getWorksheet('Rotacion_Ejemplares')!;
    expect(rot.rowCount).toBe(3); // 2 ejemplares
  });

  it('A1: un docente no exporta → 403 con el texto del CU', async () => {
    const e = await escenario();
    const r = await exportar(e, '?formato=pdf', e.docente.token);
    expect(r.status).toBe(403);
    expect(problema(r).detail).toBe('No tenés permisos para exportar reportes institucionales');
  });

  it('A2: sin datos con los filtros → 409 con el texto del CU; no audita', async () => {
    const e = await escenario();
    const r = await exportar(e, `?formato=xlsx&docente_miembro_id=${randomUUID()}`);
    expect(r.status).toBe(409);
    expect(problema(r)).toMatchObject({
      type: 'urn:acalud:problema:reporte-sin-datos',
      detail: 'No hay datos para exportar con los filtros actuales. Ajustá el período o los criterios de búsqueda.',
    });
    expect((await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'pi_report_exported' AND entity_id = $1`, [e.institucionId])).rows).toHaveLength(0);
  });

  it('A3: más de 5.000 sesiones → 422 que sugiere acotar el período', async () => {
    const e = await escenario();
    // Volumen sintético sobre el mismo préstamo (RN-26.2: N sesiones por préstamo).
    await ctx.pg.query(
      `INSERT INTO game_sessions (subscription_id, physical_loan_id, product_id, teacher_member_id, template_id, session_date, course_group, student_count, duration_minutes, general_satisfaction)
       SELECT subscription_id, physical_loan_id, product_id, teacher_member_id, template_id, session_date, course_group, student_count, duration_minutes, general_satisfaction
         FROM game_sessions, generate_series(1, 5000) WHERE physical_loan_id = $1 LIMIT 5000`,
      [e.prestamoId],
    );
    const r = await exportar(e, '?formato=pdf');
    expect(r.status).toBe(422);
    expect(problema(r).type).toBe('urn:acalud:problema:reporte-demasiado-grande');
    expect(problema(r).detail).toContain('Acotá el rango de fechas por ciclo lectivo o cuatrimestre');
  });
});
