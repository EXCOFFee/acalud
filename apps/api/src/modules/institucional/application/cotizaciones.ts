import {
  CotizacionEnCurso,
  InstitucionSinNiveles,
  JuegosNoDisponibles,
  PaqueteNoDisponible,
  SoloEncargadoCotiza,
} from '../domain/errores';
import type { UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type {
  CicloFacturacion,
  DatosAdministrativos,
  JuegoCotizable,
  PaqueteOfrecido,
  SolicitudEnCurso,
} from '../domain/ports/cotizaciones.repository';
import { autorizarEncargado } from './plantel';

export interface OpcionesCotizacion {
  paquetes: PaqueteOfrecido[];
  catalogo: JuegoCotizable[];
  datosAdministrativos: DatosAdministrativos;
  /** A5 (aviso al entrar): solicitud o suscripción en curso, si hay. */
  enCurso: SolicitudEnCurso | null;
}

/**
 * CU-17 pasos 1–5 + A2 · Lo que el Encargado necesita para armar la solicitud: paquetes base de
 * sus niveles (tarifas orientativas), catálogo curado de esos niveles (sin precios minoristas,
 * RN-01) y los datos administrativos de solo lectura.
 */
export class VerOpcionesCotizacion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string }): Promise<OpcionesCotizacion> {
    return this.uow.transaccion(async (repos) => {
      await autorizarEncargado(repos, input.institucionId, input.usuarioId, () => new SoloEncargadoCotiza());
      if ((await repos.cotizaciones.nivelesDeInstitucion(input.institucionId)).length === 0) {
        throw new InstitucionSinNiveles();
      }
      return {
        paquetes: await repos.cotizaciones.paquetesCompatibles(input.institucionId),
        catalogo: await repos.cotizaciones.catalogoCompatible(input.institucionId),
        datosAdministrativos: await repos.cotizaciones.datosAdministrativos(input.institucionId),
        enCurso: await repos.cotizaciones.solicitudEnCurso(input.institucionId),
      };
    });
  }
}

/**
 * CU-17 pasos 8–10 · Valida (A4, A5), persiste cabecera + ítems en una transacción, audita
 * quote_requested (b2b), avisa a los administradores de Acalud (CU-33) y manda acuse al Encargado.
 */
export class SolicitarCotizacion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: {
    institucionId: string;
    usuarioId: string;
    paqueteId: string | null;
    ciclo: CicloFacturacion;
    jornadas: number;
    items: { productoId: string; cantidad: number }[];
    confirmarAunqueHayaEnCurso: boolean;
  }): Promise<{ cotizacion_id: string; numero: number }> {
    return this.uow.transaccion(async (repos) => {
      const { nombreInstitucion, miembroCaller } = await autorizarEncargado(
        repos,
        input.institucionId,
        input.usuarioId,
        () => new SoloEncargadoCotiza(),
      );
      if ((await repos.cotizaciones.nivelesDeInstitucion(input.institucionId)).length === 0) {
        throw new InstitucionSinNiveles();
      }
      if (input.paqueteId !== null && !(await repos.cotizaciones.paqueteCompatible(input.institucionId, input.paqueteId))) {
        throw new PaqueteNoDisponible();
      }
      // A4: juegos que pasaron a inactivos (o no existen) desde que se armó la pantalla.
      const revision = await repos.cotizaciones.revisarJuegos(input.items.map((i) => i.productoId));
      if (revision.inactivos.length > 0 || revision.inexistentes > 0) throw new JuegosNoDisponibles(revision.inactivos);
      // A5: aviso informativo; se puede continuar confirmando (anexo o renovación).
      const enCurso = await repos.cotizaciones.solicitudEnCurso(input.institucionId);
      if (enCurso !== null && !input.confirmarAunqueHayaEnCurso) throw new CotizacionEnCurso(enCurso.numero);

      const { id, numero } = await repos.cotizaciones.crear({
        institucionId: input.institucionId,
        miembroId: miembroCaller.id,
        paqueteId: input.paqueteId,
        ciclo: input.ciclo,
        jornadas: input.jornadas,
        items: input.items,
      });
      await repos.auditoria.registrar({
        tipo: 'quote_requested',
        modulo: 'b2b',
        sujetoTipo: 'b2b_quotes',
        sujetoId: id,
        actorId: input.usuarioId,
        datos: { numero, ciclo: input.ciclo, jornadas: input.jornadas, juegos: input.items.length, paquete: input.paqueteId },
      });
      // Paso 10: notificación al Backoffice (CU-33) y acuse al Encargado con el número.
      for (const admin of await repos.cotizaciones.administradores()) {
        await repos.notificaciones.crear({
          destinatarioId: admin,
          tipo: 'cotizacion_solicitada',
          titulo: `Nueva solicitud de cotización #${numero}`,
          mensaje: `${nombreInstitucion} solicitó una cotización de ludoteca (#${numero}).`,
          entidadTipo: 'b2b_quotes',
          entidadId: id,
        });
      }
      if (miembroCaller.email) {
        await repos.outbox.encolar({
          tipo: 'cotizacion_solicitada',
          destinatario: miembroCaller.email,
          payload: { numero, institucion: nombreInstitucion },
        });
      }
      return { cotizacion_id: id, numero };
    });
  }
}
