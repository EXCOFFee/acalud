import type { CampoDeVersion, IndicadorPi, RespuestaDeSesion } from './ports/dashboard-pi.repository';

/**
 * CU-28 sección 4 / A4 · RN-05 y RN-25.2: consolida las respuestas del PI entre versiones del
 * cuestionario. Se agrupan SOLO los campos con la misma clave y el mismo tipo; si se filtró una
 * versión puntual, cada campo va por separado. Siempre con n y las versiones en que estuvo.
 */

/** short_text: observaciones más recientes que se listan. */
export const MAX_TEXTOS = 20;

export function consolidarIndicadores(campos: CampoDeVersion[], respuestas: RespuestaDeSesion[], porVersion: boolean): IndicadorPi[] {
  const grupoDe = (c: CampoDeVersion) => (porVersion ? c.id : `${c.clave}|${c.tipo}`);
  const grupos = new Map<string, CampoDeVersion[]>();
  for (const c of campos) grupos.set(grupoDe(c), [...(grupos.get(grupoDe(c)) ?? []), c]);
  const porCampo = new Map<string, RespuestaDeSesion[]>();
  for (const r of respuestas) porCampo.set(r.campoId, [...(porCampo.get(r.campoId) ?? []), r]);

  const indicadores: (IndicadorPi & { orden: number; versionMax: number })[] = [];
  for (const cs of grupos.values()) {
    // La etiqueta y el orden de la versión más reciente en la que estuvo el campo.
    const ultimo = cs.reduce((a, b) => (b.version > a.version ? b : a));
    const rs = cs.flatMap((c) => porCampo.get(c.id) ?? []);
    const ind = {
      clave: ultimo.clave,
      etiqueta: ultimo.etiqueta,
      tipo: ultimo.tipo,
      versiones: [...new Set(cs.map((c) => c.version))].sort((a, b) => a - b),
      n: rs.length,
      promedio: null as number | null,
      distribucion: [] as { valor: string; cantidad: number }[],
      textos: [] as { fecha: string; texto: string }[],
      orden: ultimo.orden,
      versionMax: ultimo.version,
    };
    switch (ultimo.tipo) {
      case 'scale_1_5': {
        const nums = rs.map((r) => r.numero).filter((x): x is number => x !== null);
        ind.promedio = nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100 : null;
        ind.distribucion = [1, 2, 3, 4, 5].map((v) => ({ valor: String(v), cantidad: nums.filter((x) => x === v).length }));
        break;
      }
      case 'boolean':
        ind.distribucion = [
          { valor: 'Sí', cantidad: rs.filter((r) => r.booleano === true).length },
          { valor: 'No', cantidad: rs.filter((r) => r.booleano === false).length },
        ];
        break;
      case 'single_choice':
      case 'multi_choice': {
        // Opciones de todas las versiones agrupadas, en el orden de la más reciente.
        const opciones = [...new Set([...(ultimo.opciones ?? []), ...cs.flatMap((c) => c.opciones ?? [])])];
        const elegidas = rs.flatMap((r) => (ultimo.tipo === 'single_choice' ? (r.texto === null ? [] : [r.texto]) : (r.lista ?? [])));
        for (const e of elegidas) if (!opciones.includes(e)) opciones.push(e);
        ind.distribucion = opciones.map((o) => ({ valor: o, cantidad: elegidas.filter((e) => e === o).length }));
        break;
      }
      case 'short_text':
        ind.textos = rs
          .filter((r) => r.texto !== null && r.texto !== '')
          .sort((a, b) => b.fecha.localeCompare(a.fecha))
          .slice(0, MAX_TEXTOS)
          .map((r) => ({ fecha: r.fecha, texto: r.texto! }));
        break;
    }
    indicadores.push(ind);
  }
  // Primero los de la versión más reciente, en su orden; después los que ya no se usan.
  return indicadores
    .sort((a, b) => b.versionMax - a.versionMax || a.orden - b.orden || a.clave.localeCompare(b.clave))
    .map(({ orden: _o, versionMax: _v, ...ind }) => ind);
}
