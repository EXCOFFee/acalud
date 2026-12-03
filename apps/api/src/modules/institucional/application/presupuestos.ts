import type { StorageProvider } from '../../../platform/storage/storage-provider.port';
import {
  CotizacionNoEditable,
  CotizacionNoEncontrada,
  FlotaInsuficiente,
  JuegosNoDisponibles,
  PdfNoGenerado,
  PlantelNoVisible,
  PresupuestoSinPdf,
  SoloEncargadoDescargaPresupuesto,
  SoloSolicitadasSeRechazan,
  SoloVencidasSeDuplican,
  VigenciaInvalida,
} from '../domain/errores';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type {
  CondicionesPresupuesto,
  DetalleCotizacion,
  DisponibilidadJuego,
  FiltroBandeja,
  FilaBandeja,
} from '../domain/ports/presupuestos.repository';
import { type DatosEmisorAcalud, fechaAr, generarPdfPresupuesto } from './generar-pdf-presupuesto';
import { autorizarEncargado } from './plantel';

/** RNF-02: vida corta del enlace firmado de descarga (segundos). */
const VIGENCIA_ENLACE_PDF = 300;

/** Bucket PRIVADO de Supabase Storage (RNF-02): `pdf_url` guarda la ruta, nunca una URL pública. */
export const BUCKET_PRESUPUESTOS = 'presupuestos';

/**
 * CU-33 pasos 1–3 · Bandeja de cotizaciones B2B del Backoffice, filtrable por estado,
 * institución y fecha, con las solicitudes 'requested' destacadas primero. El rol admin lo
 * exige el guard del controller (paso 2 / A1).
 */
export class VerBandejaCotizaciones {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(filtro: FiltroBandeja): Promise<{ filas: FilaBandeja[]; total: number }> {
    return this.uow.transaccion((repos) => repos.presupuestos.listar(filtro));
  }
}

/**
 * CU-33 pasos 4–5 · Contexto del editor del presupuesto: datos institucionales de solo
 * lectura, paquete base de referencia, composición con disponibilidad de flota en depósito
 * (A2, informativa — RN-33.3: no reserva nada) y las condiciones económicas actuales.
 */
export class VerCotizacionAdmin {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(cotizacionId: string): Promise<DetalleCotizacion> {
    return this.uow.transaccion(async (repos) => {
      const detalle = await repos.presupuestos.detalle(cotizacionId);
      if (detalle === null) throw new CotizacionNoEncontrada();
      return detalle;
    });
  }
}

interface Preparado {
  detalle: DetalleCotizacion;
  hoy: string;
  disponibilidad: DisponibilidadJuego[];
}

/**
 * Pasos 8–9 (comunes a emitir y previsualizar): bloquea la fila (RNF-03), exige un estado
 * editable (A5 / RN-33.4), vigencia desde hoy (A6) y juegos existentes y activos (A6).
 */
async function preparar(repos: ReposInstitucional, cotizacionId: string, c: CondicionesPresupuesto): Promise<Preparado> {
  const fila = await repos.presupuestos.bloquear(cotizacionId);
  if (fila === null) throw new CotizacionNoEncontrada();
  // A3: 'sent' se puede re-emitir mientras no esté aprobada, rechazada ni vencida.
  if (fila.estado !== 'requested' && fila.estado !== 'sent') throw new CotizacionNoEditable(fila.estado);
  const hoy = await repos.presupuestos.hoy();
  if (c.validaHasta < hoy) throw new VigenciaInvalida(); // YYYY-MM-DD: el orden de texto es el de fechas
  const revision = await repos.cotizaciones.revisarJuegos(c.items.map((i) => i.productoId));
  if (revision.inactivos.length > 0 || revision.inexistentes > 0) throw new JuegosNoDisponibles(revision.inactivos);
  const detalle = (await repos.presupuestos.detalle(cotizacionId))!;
  const disponibilidad = await repos.presupuestos.disponibilidad(c.items.map((i) => i.productoId));
  return { detalle, hoy, disponibilidad };
}

function armarPdf(emisor: DatosEmisorAcalud, p: Preparado, c: CondicionesPresupuesto, borrador: boolean): Promise<Buffer> {
  const titulos = new Map(p.disponibilidad.map((d) => [d.productoId, d.titulo]));
  return generarPdfPresupuesto({
    numero: p.detalle.numero,
    fechaEmision: p.hoy,
    validaHasta: c.validaHasta,
    emisor,
    institucion: {
      razonSocial: p.detalle.institucion.razonSocial,
      cuit: p.detalle.institucion.cuit,
      domicilio: p.detalle.institucion.domicilio,
      entidadFacturacion: p.detalle.institucion.entidadFacturacion,
    },
    items: c.items
      .map((i) => ({ titulo: titulos.get(i.productoId) ?? '', cantidad: i.cantidad }))
      .sort((a, b) => a.titulo.localeCompare(b.titulo, 'es')),
    jornadas: c.jornadas,
    precio: c.precio,
    ciclo: c.ciclo,
    notas: c.notas,
    borrador,
  });
}

/**
 * CU-33 paso 6 · "Previsualizar PDF": mismo documento, con marca BORRADOR, sin guardar nada
 * ni cambiar el estado (la transacción solo lee y bloquea mientras arma el archivo).
 */
export class PrevisualizarPresupuesto {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly emisor: DatosEmisorAcalud,
  ) {}

  async ejecutar(cotizacionId: string, c: CondicionesPresupuesto): Promise<Buffer> {
    return this.uow.transaccion(async (repos) => {
      const p = await preparar(repos, cotizacionId, c);
      try {
        return await armarPdf(this.emisor, p, c, true);
      } catch {
        throw new PdfNoGenerado();
      }
    });
  }
}

export interface ResultadoEmision {
  numero: number;
  institucion: string;
  validaHasta: string;
  /** A3: true si era una re-emisión de un presupuesto ya enviado. */
  revision: boolean;
}

/**
 * CU-33 pasos 7–12 (+ A2, A3, A6, A7) · Emite el Presupuesto Formal: valida, renderiza el PDF,
 * lo guarda en el bucket privado y, en la MISMA transacción, sincroniza ítems, pasa la
 * cotización a 'sent', audita y avisa al Encargado. Si algo falla, rollback: la cotización
 * queda como estaba y el PDF subido se borra (best-effort) para no dejar huérfanos.
 * RN-33.3: no toca physical_copies.
 */
export class EmitirPresupuesto {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly storage: StorageProvider,
    private readonly emisor: DatosEmisorAcalud,
  ) {}

  async ejecutar(input: {
    cotizacionId: string;
    adminId: string;
    condiciones: CondicionesPresupuesto;
    confirmarFlotaInsuficiente: boolean;
  }): Promise<ResultadoEmision> {
    const c = input.condiciones;
    let subido = null as string | null; // se asigna dentro de la transacción
    try {
      return await this.uow.transaccion(async (repos) => {
        const p = await preparar(repos, input.cotizacionId, c);
        const revision = p.detalle.estado === 'sent';

        // A2: advertencia no bloqueante, requiere confirmación explícita.
        const disponibles = new Map(p.disponibilidad.map((d) => [d.productoId, d]));
        const faltantes = c.items
          .map((i) => {
            const d = disponibles.get(i.productoId)!;
            return { titulo: d.titulo, faltan: i.cantidad - d.disponibles };
          })
          .filter((f) => f.faltan > 0);
        if (faltantes.length > 0 && !input.confirmarFlotaInsuficiente) throw new FlotaInsuficiente(faltantes);

        // Pasos 10–11 (A7): sin PDF almacenado no hay 'sent'.
        const ruta = `${p.detalle.institucion.id}/${input.cotizacionId}/presupuesto-${p.detalle.numero}-${Date.now()}.pdf`;
        try {
          const pdf = await armarPdf(this.emisor, p, c, false);
          await this.storage.subirArchivo(BUCKET_PRESUPUESTOS, ruta, pdf, 'application/pdf');
        } catch {
          throw new PdfNoGenerado();
        }
        subido = ruta;

        await repos.presupuestos.guardarEmision(input.cotizacionId, c, ruta);
        await repos.auditoria.registrar({
          tipo: revision ? 'b2b_quote_revised' : 'b2b_quote_sent',
          modulo: 'backoffice',
          sujetoTipo: 'b2b_quotes',
          sujetoId: input.cotizacionId,
          actorId: input.adminId,
          datos: {
            numero: p.detalle.numero,
            importe: c.precio,
            ciclo: c.ciclo,
            vigencia: c.validaHasta,
            jornadas: c.jornadas,
            ejemplares: c.items.reduce((t, i) => t + i.cantidad, 0),
            faltantes_confirmados: faltantes.length > 0 ? faltantes : undefined,
          },
        });

        // Paso 12 (y A3): alerta interna + correo al Encargado solicitante.
        const titulo = revision ? `Presupuesto Formal #${p.detalle.numero} actualizado` : `Presupuesto Formal #${p.detalle.numero} disponible`;
        const usuario = await repos.presupuestos.usuarioEncargado(input.cotizacionId);
        if (usuario !== null) {
          await repos.notificaciones.crear({
            destinatarioId: usuario,
            tipo: 'presupuesto_emitido',
            titulo,
            mensaje: `Acalud ${revision ? 'actualizó' : 'emitió'} el presupuesto de la ludoteca de ${p.detalle.institucion.razonSocial}. Vigente hasta ${fechaAr(c.validaHasta)}.`,
            entidadTipo: 'b2b_quotes',
            entidadId: input.cotizacionId,
          });
        }
        if (p.detalle.encargado.email) {
          await repos.outbox.encolar({
            tipo: 'presupuesto_emitido',
            destinatario: p.detalle.encargado.email,
            payload: {
              numero: p.detalle.numero,
              institucion: p.detalle.institucion.razonSocial,
              importe: c.precio,
              ciclo: c.ciclo,
              vigencia: fechaAr(c.validaHasta),
              revision,
            },
          });
        }
        return { numero: p.detalle.numero, institucion: p.detalle.institucion.razonSocial, validaHasta: c.validaHasta, revision };
      });
    } catch (e) {
      if (subido !== null) await this.storage.eliminarArchivo(BUCKET_PRESUPUESTOS, subido).catch(() => undefined);
      throw e;
    }
  }
}

/**
 * CU-33 A4 · El Administrador rechaza una solicitud no viable (requested → rejected) con un
 * motivo obligatorio, que queda en admin_notes. Audita y avisa cordialmente al Encargado.
 */
export class RechazarSolicitudCotizacion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { cotizacionId: string; adminId: string; motivo: string }): Promise<{ numero: number }> {
    return this.uow.transaccion(async (repos) => {
      const fila = await repos.presupuestos.bloquear(input.cotizacionId);
      if (fila === null) throw new CotizacionNoEncontrada();
      if (fila.estado !== 'requested') throw new SoloSolicitadasSeRechazan();
      const d = (await repos.presupuestos.detalle(input.cotizacionId))!;
      await repos.presupuestos.rechazar(input.cotizacionId, input.motivo);
      await repos.auditoria.registrar({
        tipo: 'b2b_quote_rejected_by_admin',
        modulo: 'backoffice',
        sujetoTipo: 'b2b_quotes',
        sujetoId: input.cotizacionId,
        actorId: input.adminId,
        datos: { numero: d.numero, motivo: input.motivo },
      });
      const usuario = await repos.presupuestos.usuarioEncargado(input.cotizacionId);
      if (usuario !== null) {
        await repos.notificaciones.crear({
          destinatarioId: usuario,
          tipo: 'cotizacion_rechazada',
          titulo: `Solicitud de cotización #${d.numero}`,
          mensaje: `No podemos avanzar con la solicitud de ${d.institucion.razonSocial}. Motivo: ${input.motivo}`,
          entidadTipo: 'b2b_quotes',
          entidadId: input.cotizacionId,
        });
      }
      if (d.encargado.email) {
        await repos.outbox.encolar({
          tipo: 'cotizacion_rechazada',
          destinatario: d.encargado.email,
          payload: { numero: d.numero, institucion: d.institucion.razonSocial, motivo: input.motivo },
        });
      }
      return { numero: d.numero };
    });
  }
}

/**
 * CU-33 A5 · "Duplicar como nueva cotización" sobre un presupuesto vencido: nueva solicitud
 * 'requested' con la misma composición, para volver a cotizarla en el editor. La vencida no cambia.
 */
export class DuplicarCotizacion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { cotizacionId: string; adminId: string }): Promise<{ cotizacionId: string; numero: number }> {
    return this.uow.transaccion(async (repos) => {
      const fila = await repos.presupuestos.bloquear(input.cotizacionId);
      if (fila === null) throw new CotizacionNoEncontrada();
      if (fila.estado !== 'expired') throw new SoloVencidasSeDuplican();
      const nueva = await repos.presupuestos.duplicar(input.cotizacionId);
      await repos.auditoria.registrar({
        tipo: 'b2b_quote_duplicated',
        modulo: 'backoffice',
        sujetoTipo: 'b2b_quotes',
        sujetoId: nueva.id,
        actorId: input.adminId,
        datos: { numero: nueva.numero, duplicada_de: input.cotizacionId },
      });
      return { cotizacionId: nueva.id, numero: nueva.numero };
    });
  }
}

/** RNF-02 · Enlace firmado y de vida corta al PDF del bucket privado. */
async function enlacePdf(
  storage: StorageProvider,
  pdf: { ruta: string | null; numero: number },
): Promise<{ url: string; numero: number; expiraEnSegundos: number }> {
  if (pdf.ruta === null) throw new PresupuestoSinPdf();
  const url = await storage.generarUrlFirmada(BUCKET_PRESUPUESTOS, pdf.ruta, VIGENCIA_ENLACE_PDF);
  return { url, numero: pdf.numero, expiraEnSegundos: VIGENCIA_ENLACE_PDF };
}

/** CU-33 paso 12 / RNF-02 · Descarga del PDF desde el Backoffice (el guard exige admin). */
export class DescargarPresupuestoAdmin {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly storage: StorageProvider,
  ) {}

  async ejecutar(cotizacionId: string): Promise<{ url: string; numero: number; expiraEnSegundos: number }> {
    const pdf = await this.uow.transaccion((repos) => repos.presupuestos.pdf(cotizacionId));
    if (pdf === null) throw new CotizacionNoEncontrada();
    return enlacePdf(this.storage, pdf);
  }
}

/**
 * CU-33 RNF-02 · Descarga del PDF por un Encargado de la institución destinataria (el acceso
 * del CU-18). Un docente de la escuela → 403; alguien ajeno o una cotización de otra escuela → 404.
 */
export class DescargarPresupuestoEncargado {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly storage: StorageProvider,
  ) {}

  async ejecutar(input: { institucionId: string; cotizacionId: string; usuarioId: string }): Promise<{ url: string; numero: number; expiraEnSegundos: number }> {
    const pdf = await this.uow.transaccion(async (repos) => {
      await autorizarEncargado(repos, input.institucionId, input.usuarioId, () => new SoloEncargadoDescargaPresupuesto());
      const p = await repos.presupuestos.pdf(input.cotizacionId);
      if (p === null || p.institucionId !== input.institucionId) throw new PlantelNoVisible();
      return p;
    });
    return enlacePdf(this.storage, pdf);
  }
}
