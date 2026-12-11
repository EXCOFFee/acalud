import { describe, expect, it } from 'vitest';
import { ListarJuegos } from '../../src/modules/catalogo/application/listar-juegos';
import { VerFiltrosCatalogo, VerJuego } from '../../src/modules/catalogo/application/ver-juego';
import { FiltroCatalogoInvalido, JuegoNoEncontrado } from '../../src/modules/catalogo/domain/errores';
import {
  descuentoVolumen,
  distribucionEstrellas,
  type FiltroCatalogo,
  patronBusqueda,
  redondearPromedio,
  validarFiltro,
} from '../../src/modules/catalogo/domain/juego';
import type { CatalogoRepository } from '../../src/modules/catalogo/domain/ports/catalogo.repository';
import { ReportarResena } from '../../src/modules/comunidad/application/resenas-publicas';
import { MotivoReporteInvalido, ReporteDuplicado, ResenaNoEncontrada } from '../../src/modules/comunidad/domain/errores';
import type { ReportesRepository, UnidadDeTrabajoReportes } from '../../src/modules/comunidad/domain/ports/resenas-publicas.repository';
import { normalizarDetalle } from '../../src/modules/comunidad/domain/resena-publica';

const filtro: FiltroCatalogo = {
  q: undefined,
  niveles: [],
  materias: [],
  habilidades: [],
  editoriales: [],
  edad: undefined,
  jugadores: undefined,
  duracionMax: undefined,
  precioMin: undefined,
  precioMax: undefined,
  soloConStock: false,
  orden: 'relevancia',
  pagina: 1,
  tamanio: 24,
};

const repo = (cambios: Partial<CatalogoRepository> = {}): CatalogoRepository => ({
  listarPublicados: async () => ({ datos: [], total: 0 }),
  verPublicado: async () => null,
  similares: async () => [],
  filtros: async () => ({ niveles: [], materias: [], habilidades: [], editoriales: [] }),
  perfilDocente: async () => ({ niveles: [], materias: [] }),
  ...cambios,
});

describe('CU-07 · dominio del catálogo', () => {
  it('A6: precio mínimo mayor al máximo; rango igual o abierto es válido', () => {
    expect(validarFiltro({ precioMin: 5000, precioMax: 100 })).toEqual([{ campo: 'precio_min', mensaje: 'El precio mínimo no puede ser mayor que el precio máximo.' }]);
    expect(validarFiltro({ precioMin: 100, precioMax: 100 })).toEqual([]);
    expect(validarFiltro({ precioMin: 100, precioMax: undefined })).toEqual([]);
  });

  it('RNF-02: los comodines de LIKE se escapan', () => {
    expect(patronBusqueda('50% off_x\\')).toBe('%50\\% off\\_x\\\\%');
    expect(patronBusqueda('Fracciones')).toBe('%Fracciones%');
  });

  it('calificación: un decimal, distribución de 5 a 1 con ceros, tramo de descuento solo si está completo', () => {
    expect(redondearPromedio(4.3333)).toBe(4.3);
    expect(redondearPromedio(null)).toBeNull();
    expect(distribucionEstrellas([{ estrellas: 3, cantidad: 2 }])).toEqual([
      { estrellas: 5, cantidad: 0 },
      { estrellas: 4, cantidad: 0 },
      { estrellas: 3, cantidad: 2 },
      { estrellas: 2, cantidad: 0 },
      { estrellas: 1, cantidad: 0 },
    ]);
    expect(descuentoVolumen(5, 10)).toEqual({ cantidad_minima: 5, descuento_pct: 10 });
    expect(descuentoVolumen(5, null)).toBeNull();
    expect(descuentoVolumen(null, 10)).toBeNull();
    expect(descuentoVolumen(5, 0)).toBeNull();
  });
});

describe('CU-07 · casos de uso del catálogo', () => {
  it('A6 se valida antes de consultar la base', async () => {
    let consultas = 0;
    const uc = new ListarJuegos(repo({ listarPublicados: async () => (consultas++, { datos: [], total: 0 }) }));
    await expect(uc.ejecutar({ ...filtro, precioMin: 10, precioMax: 1 })).rejects.toBeInstanceOf(FiltroCatalogoInvalido);
    expect(consultas).toBe(0);
    expect(await uc.ejecutar(filtro)).toEqual({ datos: [], paginacion: { pagina: 1, tamanio: 24, total: 0 } });
  });

  it('A4: ficha de un juego inexistente o inactivo', async () => {
    await expect(new VerJuego(repo()).ejecutar('x')).rejects.toBeInstanceOf(JuegoNoEncontrado);
  });

  it('A2: perfil docente solo con sesión y si tiene niveles o materias', async () => {
    const conPerfil = repo({ perfilDocente: async () => ({ niveles: ['n1'], materias: [] }) });
    expect((await new VerFiltrosCatalogo(conPerfil).ejecutar(null)).perfil_docente).toBeNull();
    expect((await new VerFiltrosCatalogo(conPerfil).ejecutar('u')).perfil_docente).toEqual({ niveles: ['n1'], materias: [] });
    expect((await new VerFiltrosCatalogo(repo()).ejecutar('u')).perfil_docente).toBeNull();
  });
});

describe('CU-07 · A5 reportar reseña', () => {
  function uow(estado: 'published' | 'flagged' | null, yaReportada = false, aval = false) {
    const hechos: string[] = [];
    const r: ReportesRepository = {
      bloquearVisible: async () => (estado === null ? null : { estado, aval }),
      registrarReporte: async () => (hechos.push('reporte'), !yaReportada),
      marcarReportada: async () => void hechos.push('flagged'),
      ocultarPorReporte: async () => void hechos.push('hidden'),
      auditar: async (e) => void hechos.push(e.accion === 'review_flagged' ? `audit:${e.motivo}:${e.detalle ?? '-'}` : `${e.accion}:${e.antes.aval}->${e.despues.aval}`),
    };
    const u: UnidadDeTrabajoReportes = { transaccion: (fn) => fn(r) };
    return { u, hechos };
  }

  it('V40: "Otro" exige detalle; en el resto es opcional y se recorta', () => {
    expect(normalizarDetalle('otro', '  ')).toEqual({ ok: false, mensaje: 'Contanos brevemente qué problema tiene la reseña.' });
    expect(normalizarDetalle('spam', '  ')).toEqual({ ok: true, detalle: null });
    expect(normalizarDetalle('spam', ' link a otra tienda ')).toEqual({ ok: true, detalle: 'link a otra tienda' });
  });

  it('publicada → flagged + auditoría; ya reportada por otro → solo reporte y auditoría', async () => {
    const pub = uow('published');
    await new ReportarResena(pub.u).ejecutar({ resenaId: 'r', usuarioId: 'u', motivo: 'spam', detalle: undefined });
    expect(pub.hechos).toEqual(['reporte', 'flagged', 'audit:spam:-']);
    const flag = uow('flagged');
    await new ReportarResena(flag.u).ejecutar({ resenaId: 'r', usuarioId: 'u', motivo: 'ofensivo', detalle: 'insulta' });
    expect(flag.hechos).toEqual(['reporte', 'audit:ofensivo:insulta']);
  });

  it('V118: datos de menores oculta en el acto (también si ya estaba reportada o tenía aval) y audita la acción automática', async () => {
    const pub = uow('published', false, true);
    await new ReportarResena(pub.u).ejecutar({ resenaId: 'r', usuarioId: 'u', motivo: 'datos_menores', detalle: undefined });
    expect(pub.hechos).toEqual(['reporte', 'hidden', 'review_auto_hidden_minor_data:true->false']);
    const flag = uow('flagged');
    await new ReportarResena(flag.u).ejecutar({ resenaId: 'r', usuarioId: 'u', motivo: 'datos_menores', detalle: 'nombra a un alumno' });
    expect(flag.hechos).toEqual(['reporte', 'hidden', 'review_auto_hidden_minor_data:false->false']);
  });

  it('no visible → 404; mismo usuario otra vez → duplicado (V7); "Otro" vacío no toca la base', async () => {
    await expect(new ReportarResena(uow(null).u).ejecutar({ resenaId: 'r', usuarioId: 'u', motivo: 'spam', detalle: undefined })).rejects.toBeInstanceOf(ResenaNoEncontrada);
    const dup = uow('flagged', true);
    await expect(new ReportarResena(dup.u).ejecutar({ resenaId: 'r', usuarioId: 'u', motivo: 'spam', detalle: undefined })).rejects.toBeInstanceOf(ReporteDuplicado);
    expect(dup.hechos).toEqual(['reporte']);
    const vacio = uow('published');
    await expect(new ReportarResena(vacio.u).ejecutar({ resenaId: 'r', usuarioId: 'u', motivo: 'otro', detalle: '' })).rejects.toBeInstanceOf(MotivoReporteInvalido);
    expect(vacio.hechos).toEqual([]);
  });
});
