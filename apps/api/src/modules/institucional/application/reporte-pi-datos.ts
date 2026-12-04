import type {
  GraficosDashboard,
  IndicadorPi,
  KpisDashboard,
  MembreteInstitucion,
  RespuestaExportable,
  RotacionEjemplar,
  SesionExportable,
} from '../domain/ports/dashboard-pi.repository';

/** CU-29 · Todo lo que necesita un generador (PDF o Excel), calculado por el mismo motor de CU-28 (RN-29.1). */
export interface DatosReportePi {
  membrete: MembreteInstitucion;
  emitido: Date;
  /** Filtros aplicados en texto legible (período, nivel, juego, docente, versión). */
  filtros: { campo: string; valor: string }[];
  kpis: KpisDashboard;
  graficos: GraficosDashboard;
  indicadores: IndicadorPi[];
  sesiones: SesionExportable[];
  respuestas: RespuestaExportable[];
  rotacion: RotacionEjemplar[];
  /** Paso 2: anexo de observaciones de texto libre (short_text). */
  incluirObservaciones: boolean;
}

/** RN-02: nota obligatoria sobre el carácter anonimizado y grupal. */
export const LEYENDA_ANONIMIZACION =
  'Datos agregados por curso o grupo, sin nombres, DNI ni diagnósticos de alumnos (Decreto 2299/11 y Ley 25.326). "Alumnos alcanzados" suma participaciones por sesión: no identifica personas.';

export const horas = (minutos: number): number => Math.round((minutos / 60) * 10) / 10;
export const rotacion = (k: KpisDashboard): number | null => (k.ejemplares === 0 ? null : Math.round((k.prestamos / k.ejemplares) * 100) / 100);
export const CONDICION: Record<string, string> = { intact: 'Íntegro', incomplete: 'Incompleto', damaged: 'Dañado', retired: 'De baja' };
export const UBICACION: Record<string, string> = {
  warehouse: 'Depósito Acalud',
  assigned_to_school: 'En la escuela',
  on_loan: 'Prestado',
  in_maintenance: 'En mantenimiento',
  pending_retrieval: 'A retirar',
  lost: 'Extraviado',
  transferred_to_retail: 'Transferido',
};
