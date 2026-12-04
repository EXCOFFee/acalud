/**
 * CU-28 (v2) · Períodos del calendario escolar argentino (decisión del usuario, 2026-12-04).
 *   · Ciclo lectivo en curso: del 1 de marzo a hoy; en enero y febrero, el ciclo anterior completo
 *     (1 de marzo a 31 de diciembre). Es el rango inicial del Dashboard del PI (paso 3).
 *   · Cuatrimestre escolar en curso (atajo): 1º marzo–julio, 2º agosto–diciembre; en enero y
 *     febrero, el 2º del año anterior.
 * Fechas YYYY-MM-DD; `hoy` es la fecha de Argentina.
 */
export interface Rango {
  desde: string;
  hasta: string;
}

export function cicloLectivo(hoy: string): Rango {
  const anio = Number(hoy.slice(0, 4));
  const mes = Number(hoy.slice(5, 7));
  return mes >= 3 ? { desde: `${anio}-03-01`, hasta: hoy } : { desde: `${anio - 1}-03-01`, hasta: `${anio - 1}-12-31` };
}

export function cuatrimestre(hoy: string): Rango {
  const anio = Number(hoy.slice(0, 4));
  const mes = Number(hoy.slice(5, 7));
  if (mes <= 2) return { desde: `${anio - 1}-08-01`, hasta: `${anio - 1}-12-31` };
  return mes <= 7 ? { desde: `${anio}-03-01`, hasta: hoy } : { desde: `${anio}-08-01`, hasta: hoy };
}
