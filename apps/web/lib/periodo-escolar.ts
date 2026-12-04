/**
 * CU-28 · Atajos de fechas del calendario escolar (decisión del usuario, 2026-12-04). Mismo
 * criterio que el servidor (domain/periodo-escolar.ts de la API): ciclo lectivo 1/3 → hoy (en
 * enero y febrero, el ciclo anterior completo); cuatrimestre 1º mar–jul, 2º ago–dic.
 */
export interface Rango {
  desde: string;
  hasta: string;
}

export const hoyAr = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });

export function cicloLectivo(hoy = hoyAr()): Rango {
  const anio = Number(hoy.slice(0, 4));
  return Number(hoy.slice(5, 7)) >= 3 ? { desde: `${anio}-03-01`, hasta: hoy } : { desde: `${anio - 1}-03-01`, hasta: `${anio - 1}-12-31` };
}

export function cuatrimestre(hoy = hoyAr()): Rango {
  const anio = Number(hoy.slice(0, 4));
  const mes = Number(hoy.slice(5, 7));
  if (mes <= 2) return { desde: `${anio - 1}-08-01`, hasta: `${anio - 1}-12-31` };
  return mes <= 7 ? { desde: `${anio}-03-01`, hasta: hoy } : { desde: `${anio}-08-01`, hasta: hoy };
}

export function ultimosDias(n: number, hoy = hoyAr()): Rango {
  const d = new Date(`${hoy}T12:00:00`);
  d.setDate(d.getDate() - (n - 1));
  return { desde: d.toISOString().slice(0, 10), hasta: hoy };
}
