import { TerminoTaxonomiaEnUso, TerminoTaxonomiaNoEncontrado } from '../domain/errores';
import type { UnidadDeTrabajoCatalogoAdmin } from '../domain/ports/catalogo-admin.uow';
import type { NivelTaxonomia, TerminoTaxonomia, TipoTaxonomia } from '../domain/ports/taxonomia-admin.repository';

const ENTIDAD = { materia: 'subjects', habilidad: 'soft_skills' } as const;
const PREFIJO = { materia: 'subject', habilidad: 'soft_skill' } as const;

/** CU-30 A3 · Las tres listas de la solapa Taxonomía Pedagógica. */
export class VerTaxonomia {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}

  async ejecutar(): Promise<{ niveles: NivelTaxonomia[]; materias: TerminoTaxonomia[]; habilidades: TerminoTaxonomia[] }> {
    return this.uow.transaccion(async (repos) => ({
      niveles: await repos.taxonomia.niveles(),
      materias: await repos.taxonomia.listar('materia'),
      habilidades: await repos.taxonomia.listar('habilidad'),
    }));
  }
}

/** CU-30 A3 · Alta o renombrado de materia / habilidad blanda (nombre único). */
export class GuardarTerminoTaxonomia {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}

  async ejecutar(input: {
    tipo: TipoTaxonomia;
    id?: string | undefined;
    nombre: string;
    descripcion: string | null;
    adminId: string;
  }): Promise<TerminoTaxonomia> {
    return this.uow.transaccion(async (repos) => {
      let id = input.id;
      if (id === undefined) {
        id = await repos.taxonomia.crear(input.tipo, input.nombre, input.descripcion);
      } else {
        if ((await repos.taxonomia.buscar(input.tipo, id)) === null) throw new TerminoTaxonomiaNoEncontrado();
        await repos.taxonomia.actualizar(input.tipo, id, input.nombre, input.descripcion);
      }
      await repos.auditoria.registrar({
        tipo: `${PREFIJO[input.tipo]}_${input.id === undefined ? 'created' : 'updated'}`,
        modulo: 'backoffice',
        sujetoTipo: ENTIDAD[input.tipo],
        sujetoId: id,
        actorId: input.adminId,
        datos: { nombre: input.nombre },
      });
      return (await repos.taxonomia.buscar(input.tipo, id))!;
    });
  }
}

/** CU-30 A3 · Borrado físico solo si nadie lo usa; si no, se informa qué juegos/perfiles lo usan. */
export class EliminarTerminoTaxonomia {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}

  async ejecutar(input: { tipo: TipoTaxonomia; id: string; adminId: string }): Promise<void> {
    await this.uow.transaccion(async (repos) => {
      const t = await repos.taxonomia.buscar(input.tipo, input.id);
      if (t === null) throw new TerminoTaxonomiaNoEncontrado();
      if (t.juegos.length > 0 || t.perfiles > 0) throw new TerminoTaxonomiaEnUso(t.juegos, t.perfiles);
      await repos.taxonomia.eliminar(input.tipo, input.id);
      await repos.auditoria.registrar({
        tipo: `${PREFIJO[input.tipo]}_deleted`,
        modulo: 'backoffice',
        sujetoTipo: ENTIDAD[input.tipo],
        sujetoId: input.id,
        actorId: input.adminId,
        datos: { nombre: t.nombre },
      });
    });
  }
}
