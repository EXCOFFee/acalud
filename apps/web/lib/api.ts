import { Capacitor } from '@capacitor/core';
import { avisarCambioCarrito, leerCarritoLocal, vaciarCarritoLocal } from '@/lib/carrito-local';

// Cliente HTTP de la API. En WEB las llamadas son relativas (`/api/v1/...`) y el rewrite de
// Vercel las lleva a Render same-site → la cookie httpOnly viaja sola (ADR-004). En la APK
// (Capacitor) la cookie NO cruza origen, así que se usa **Bearer**: se guarda el token opaco de
// la sesión y se envía en `Authorization`. La base absoluta (APK/dev) se fija con NEXT_PUBLIC_API_BASE.
const BASE = process.env.NEXT_PUBLIC_API_BASE ?? '';

function esNativo(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

const CLAVE_TOKEN = 'acalud_token';
let tokenSesion: string | null = null;

/** Guarda o limpia el token de sesión — SOLO en la APK; la web nunca lo toca (usa cookie). */
export function guardarTokenSesion(token: string | null): void {
  if (!esNativo()) return;
  tokenSesion = token;
  try {
    if (token) localStorage.setItem(CLAVE_TOKEN, token);
    else localStorage.removeItem(CLAVE_TOKEN);
  } catch {
    /* sin localStorage (SSR/export) */
  }
}

function tokenActual(): string | null {
  if (!esNativo()) return null;
  if (tokenSesion !== null) return tokenSesion;
  try {
    tokenSesion = localStorage.getItem(CLAVE_TOKEN);
  } catch {
    /* sin localStorage */
  }
  return tokenSesion;
}

export interface ProblemDetails {
  /** 'about:blank' o un URN propio que la UI distingue sin comparar textos (CU-21 A2/A4). */
  type?: string;
  title?: string;
  detail?: string;
  status?: number;
  trace_id?: string;
  /** Errores por campo de un formulario (CU-25 A4/A5); `campo` null = error general. */
  errores?: { campo: number | string | null; mensaje: string }[];
  /** CU-10 A2: stock comercial y unidades que ya había en el carrito (para "ajustar al máximo"). */
  stock?: { disponible: number; en_carrito: number };
  /** CU-12 A3: juegos que ya no tienen stock suficiente al confirmar la compra. */
  juegos?: { juego_id: string; nombre: string; disponible: number }[];
  /** CU-12 A7: importes recalculados por el servidor. */
  resumen?: ResumenImportes;
}

/** CU-12 A3 / A7: problemas del checkout que la pantalla distingue sin comparar textos. */
export const PROBLEMA_CHECKOUT_SIN_STOCK = 'urn:acalud:problema:checkout-sin-stock';
export const PROBLEMA_IMPORTES_ACTUALIZADOS = 'urn:acalud:problema:importes-actualizados';

/** CU-12 Paso 3: importes recalculados por el servidor. */
export interface ResumenImportes {
  subtotal: number;
  descuento_total: number;
  envio_costo: number;
  total: number;
}

/** CU-12 A2 (V50): cuenta de Acalud y plazo de reserva del stock. */
export interface DatosTransferenciaAcalud {
  cbu: string;
  alias: string | null;
  cuit: string | null;
  titular: string | null;
  vigencia_horas: number;
}

export type MedioPago = 'mercado_pago' | 'bank_transfer';

export interface CheckoutCreado {
  pedido_id: string;
  numero: string;
  medio_pago: MedioPago;
  init_point: string | null;
  resumen: ResumenImportes;
  transferencia: DatosTransferenciaAcalud | null;
}

export interface DomicilioEntrega {
  calle: string;
  numero: string;
  codigo_postal: string;
  provincia: string;
  localidad: string;
}

/** CU-10: tipos de problema que la pantalla del carrito distingue sin comparar textos. */
export const PROBLEMA_SIN_STOCK = 'urn:acalud:problema:sin-stock';
export const PROBLEMA_STOCK_INSUFICIENTE = 'urn:acalud:problema:stock-insuficiente';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problema: ProblemDetails,
  ) {
    super(problema.detail ?? problema.title ?? `Error ${status}`);
    this.name = 'ApiError';
  }
}

async function pedir<T>(metodo: string, ruta: string, cuerpo?: unknown, extra?: Record<string, string>): Promise<T> {
  const headers: Record<string, string> = { ...extra };
  if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
  const token = tokenActual(); // solo en APK; en web es null → viaja la cookie
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const init: RequestInit = { method: metodo, credentials: 'include' };
  if (Object.keys(headers).length > 0) init.headers = headers;
  if (cuerpo !== undefined) init.body = JSON.stringify(cuerpo);

  const res = await fetch(`${BASE}/api/v1${ruta}`, init);
  if (!res.ok) {
    let problema: ProblemDetails = {};
    try {
      problema = (await res.json()) as ProblemDetails;
    } catch {
      /* respuesta sin cuerpo */
    }
    throw new ApiError(res.status, problema);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Como `pedir`, pero para `multipart/form-data` — nunca fijar Content-Type a mano, el
 * navegador arma el boundary solo cuando el body es un FormData. */
async function subirMultipart<T>(ruta: string, campo: string, archivo: File): Promise<T> {
  const headers: Record<string, string> = {};
  const token = tokenActual();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const cuerpo = new FormData();
  cuerpo.append(campo, archivo);

  const res = await fetch(`${BASE}/api/v1${ruta}`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: cuerpo,
  });
  if (!res.ok) {
    let problema: ProblemDetails = {};
    try {
      problema = (await res.json()) as ProblemDetails;
    } catch {
      /* respuesta sin cuerpo */
    }
    throw new ApiError(res.status, problema);
  }
  return (await res.json()) as T;
}

/** CU-02 paso 7 · A qué contextos puede entrar la cuenta (decide la redirección tras ingresar). */
export interface ContextoCuenta {
  es_admin: boolean;
  escuelas: { id: string; nombre: string; rol: 'encargado' | 'docente' }[];
  invitaciones_pendientes: number;
}

/** CU-01/CU-02 A5 · Ajustes del carrito al fusionarlo; la barra los muestra una vez al entrar a la tienda. */
export const CLAVE_AJUSTES_CARRITO = 'acalud_ajustes_carrito';
function recordarAjustes(ajustes: AjusteCarrito[]): void {
  if (ajustes.length === 0) return;
  try {
    sessionStorage.setItem(CLAVE_AJUSTES_CARRITO, JSON.stringify(ajustes));
  } catch {
    /* sin sessionStorage: el aviso se pierde, el carrito igual quedó bien */
  }
}

export interface PerfilPropio {
  nombre: string;
  apellido: string;
  email: string;
  estado: string;
  es_admin: boolean;
  capacidades_limitadas: boolean;
}

/** CU-05 · "Mi perfil": datos de la cuenta, elecciones, catálogos completos y membresías (solo lectura). */
export interface PerfilPedagogico {
  nombre_completo: string;
  email: string;
  email_verificado: boolean;
  niveles: string[];
  materias: string[];
  notify_offers: boolean;
  catalogo: { niveles: OpcionPerfil[]; materias: OpcionPerfil[] };
  instituciones: { id: string; nombre: string; rol: 'encargado' | 'docente'; estado: 'active' | 'invited' }[];
}
export interface OpcionPerfil {
  id: string;
  nombre: string;
}
/** CU-06 · Correo vigente y, si hay, el cambio pendiente de confirmar. */
export interface CambioCorreoPendiente {
  email_actual: string;
  pendiente: { nuevo_email: string; vence_en: string } | null;
}

/** Aviso a la barra de navegación de que el nombre visible cambió (CU-05 paso 10). */
export const EVENTO_PERFIL = 'acalud:perfil';

// CU-07 (v2) · Catálogo curado.
export type OrdenCatalogo = 'relevancia' | 'calificacion' | 'precio_asc' | 'precio_desc' | 'recientes';

export interface Calificacion {
  promedio: number | null;
  cantidad: number;
}

export interface DescuentoVolumen {
  cantidad_minima: number;
  descuento_pct: number;
}

export interface JuegoResumen {
  id: string;
  nombre: string;
  imagen_url: string | null;
  editorial: { id: string; nombre: string; slug: string | null } | null;
  niveles: string[];
  habilidades: string[];
  edad_min: number | null;
  edad_max: number | null;
  jugadores_min: number | null;
  jugadores_max: number | null;
  duracion_minutos: number | null;
  calificacion: Calificacion;
  precio: number;
  descuento_volumen: DescuentoVolumen | null;
  con_stock: boolean;
}

export interface EtiquetaCatalogo {
  id: string;
  nombre: string;
}

export interface JuegoDetalle {
  id: string;
  sku: string | null;
  nombre: string;
  descripcion: string;
  imagen_url: string | null;
  editorial: { id: string; nombre: string; slug: string | null; logo_url: string | null; propia: boolean } | null;
  precio: number;
  descuento_volumen: DescuentoVolumen | null;
  stock: number;
  resumen_pedagogico: string | null;
  plan_continuidad: string | null;
  tutorial_url: string | null;
  niveles: EtiquetaCatalogo[];
  materias: EtiquetaCatalogo[];
  habilidades: (EtiquetaCatalogo & { descripcion: string | null })[];
  edad_min: number | null;
  edad_max: number | null;
  jugadores_min: number | null;
  jugadores_max: number | null;
  duracion_minutos: number | null;
  peso_gramos: number | null;
  dimensiones_cm: { largo: number; ancho: number; alto: number } | null;
  calificacion: Calificacion & { distribucion: { estrellas: number; cantidad: number }[] };
}

export interface ListadoJuegos {
  datos: JuegoResumen[];
  paginacion: { pagina: number; tamanio: number; total: number };
}

export interface FiltrosCatalogo {
  niveles: EtiquetaCatalogo[];
  materias: EtiquetaCatalogo[];
  habilidades: (EtiquetaCatalogo & { descripcion: string | null })[];
  editoriales: { id: string; nombre: string; slug: string | null; propia: boolean }[];
  perfil_docente: { niveles: string[]; materias: string[] } | null;
}

export interface FiltroCatalogo {
  q?: string | undefined;
  nivel?: string[] | undefined;
  materia?: string[] | undefined;
  habilidad?: string[] | undefined;
  editorial?: string[] | undefined;
  edad?: number | undefined;
  jugadores?: number | undefined;
  duracion_max?: number | undefined;
  precio_min?: number | undefined;
  precio_max?: number | undefined;
  con_stock?: boolean | undefined;
  orden?: OrdenCatalogo | undefined;
  pagina?: number | undefined;
}

export interface ResenaPublica {
  id: string;
  autor: string;
  nivel: string;
  verificacion: 'compra_verificada' | 'uso_en_ludoteca';
  aval_institucional: string | null;
  calificacion: number;
  comentario: string;
  fecha: string;
  reportada_por_mi: boolean;
}

export type MotivoReporte = 'spam' | 'datos_menores' | 'ofensivo' | 'otro';

/** CU-15: con qué respaldo se verifica la reseña (RN-06). */
export type RespaldoResena =
  | { tipo: 'b2c_order'; pedido_id: string; numero_pedido: string }
  | { tipo: 'b2b_ludoteca'; institucion_id: string; institucion: string };

export interface MiResena {
  id: string;
  numero: number;
  calificacion: number;
  nivel_id: string;
  comentario: string;
  verificacion: 'b2c_order' | 'b2b_ludoteca';
  institucion: string | null;
  aval_institucional: boolean;
  estado: 'published' | 'flagged' | 'hidden';
}

export interface FormularioResena {
  estado: 'puede_publicar' | 'puede_editar' | 'moderada' | 'no_elegible';
  /** Texto del CU para A2 (no elegible) y A4 (moderada). */
  mensaje: string | null;
  juego: { id: string; nombre: string; imagen_url: string | null; editorial: string | null };
  /** RN-15.1: con este nombre se firma la reseña. */
  autor: string;
  respaldos: RespaldoResena[];
  resena: MiResena | null;
  niveles: { id: string; nombre: string; admitido_en_ludoteca: boolean }[];
}

export interface DatosResenaEnvio {
  calificacion: number;
  nivel_id: string;
  comentario: string;
}

/** Arma la query del catálogo: los filtros de varias opciones van repetidos (`nivel=a&nivel=b`). */
export function queryCatalogo(f: FiltroCatalogo): string {
  const qs = new URLSearchParams();
  for (const [clave, valor] of Object.entries(f)) {
    if (valor === undefined || valor === '' || valor === false) continue;
    if (Array.isArray(valor)) for (const v of valor) qs.append(clave, String(v));
    else qs.set(clave, String(valor));
  }
  return qs.toString();
}

export interface ContenidoDemo {
  juegoId: string;
  demoId: string;
  tipo: 'publica' | 'completa';
  formato: 'html5' | 'pdf' | 'video';
  urlEmbebido: string;
}

export interface LineaCarrito {
  juego_id: string;
  nombre: string;
  imagen_url: string | null;
  editorial: string | null;
  cantidad: number;
  precio_lista: number;
  descuento_pct: number;
  precio_unitario: number;
  subtotal_bruto: number;
  subtotal: number;
  ahorro: number;
  stock_disponible: number;
  disponible: boolean;
  umbral_volumen: number | null;
  descuento_volumen_pct: number | null;
  unidades_para_descuento: number | null;
  /** Paso 8: "Agregá N unidades más de este juego para obtener X% de descuento por volumen". */
  aviso_volumen: string | null;
}

export interface CarritoView {
  lineas: LineaCarrito[];
  subtotal: number;
  descuento_total: number;
  total: number;
  ahorro_total: number;
  /** Unidades totales, para el contador del ícono del carrito. */
  cantidad_items: number;
  contexto: null;
}

export interface OperacionCarrito {
  tipo: 'agregar' | 'fijar';
  producto_id: string;
  cantidad: number;
}

/** acalud_pickup = retiro sin costo en el punto Acalud (V53). */
export type ModalidadEnvio = 'home_delivery' | 'branch_pickup' | 'acalud_pickup';

export interface OpcionEnvio {
  modalidad: ModalidadEnvio;
  nombre_servicio: string;
  costo: number;
  /** null en el retiro por el punto Acalud (se avisa por correo). */
  plazo_estimado_dias: number | null;
  tracking_disponible: boolean;
  /** CU-11 A6: paquetes en que se fracciona el envío (1 = un solo bulto). */
  bultos: number;
  /** Solo en acalud_pickup: dirección del punto Acalud. */
  direccion_retiro?: string;
}

export type EstadoPedido = 'pending' | 'paid' | 'preparing' | 'shipped' | 'delivered' | 'cancelled' | 'under_review';
export interface OrdenHistorial {
  id: string;
  numero: string;
  fecha: string; // ISO 8601
  total: number;
  estado: EstadoPedido;
  tracking_code: string | null;
  medio_pago: MedioPago;
  /** Unidades compradas en la orden. */
  cantidad_productos: number;
  /** Transferencia con comprobante adjunto (CU-13: "En revisión de transferencia"). */
  comprobante_cargado: boolean;
}

export interface ResultadoPaginado<T> {
  items: T[];
  total_items: number;
  total_paginas: number;
  pagina_actual: number;
}

export interface LineaOrdenHistorial {
  juego_id: string;
  nombre: string;
  imagen_url: string | null;
  editorial: string | null;
  cantidad: number;
  /** Ya con el descuento por volumen, congelado al comprar. */
  precio_unitario: number;
  descuento_pct: number;
  subtotal: number;
  /** A6: false si el juego fue dado de baja (se conservan los datos, sin ficha). */
  disponible: boolean;
  /** RN-06: orden confirmada y sin reseña previa. */
  puede_resenar: boolean;
}

export interface DetalleOrdenHistorial {
  id: string;
  numero: string;
  fecha: string;
  estado: EstadoPedido;
  subtotal: number;
  descuento_total: number;
  envio_costo: number;
  total: number;
  tracking_code: string | null;
  /** CU-12: medio de pago, modalidad de entrega y si ya se adjuntó el comprobante (A2). */
  medio_pago: MedioPago;
  modalidad_envio: ModalidadEnvio;
  comprobante_cargado: boolean;
  domicilio: {
    calle: string | null;
    numero: string | null;
    localidad: string | null;
    provincia: string | null;
    codigo_postal: string | null;
  };
  lineas: LineaOrdenHistorial[];
}

export interface EventoTracking {
  estado: string;
  ubicacion: string | null;
  descripcion: string;
  fecha: string | null;
}

/** CU-14: seguimiento. `movimientos.estado` distingue una falla del correo de un pedido que no pasa por él. */
export interface Seguimiento {
  numero: string;
  estado: EstadoPedido;
  modalidad_envio: ModalidadEnvio;
  hitos: { clave: 'creado' | 'pagado' | 'preparacion' | 'despachado' | 'entregado'; fecha: string | null }[];
  cancelado_en: string | null;
  mensaje: string | null;
  despacho: { operador: string; tracking_code: string | null; enlace_oficial: string; direccion_destino: string | null } | null;
  retiro: { direccion: string | null; horario: string | null; codigo_orden: string } | null;
  movimientos: {
    estado: 'ok' | 'sin_eventos' | 'no_disponible' | 'no_aplica';
    estado_actual: string | null;
    eventos: EventoTracking[];
    fecha_estimada_entrega: string | null;
    desde_cache: boolean;
    ultima_actualizacion: string | null;
  };
}

/** CU-08: forma pública de una editorial. Sin correo ni margen mayorista ni sitio externo (RN-07, RN-08.2). */
export interface EditorialResumen {
  id: string;
  slug: string;
  nombre: string;
  logo_url: string | null;
  descripcion: string | null;
  /** Marca propia de Acalud (RN-08.1). */
  propia: boolean;
  juegos_activos: number;
}

export type EditorialDetalle = EditorialResumen;

// CU-09 (v2): favoritos de juegos y editoriales; los recursos descargables pasaron a Fase 2.
export type TipoFavorito = 'product' | 'editorial_partner';

export interface FavoritoResumen {
  id: string;
  tipo: TipoFavorito;
  item_id: string;
  titulo: string;
  /** Solo editoriales: arma el enlace al perfil. */
  slug?: string | null;
  creado_en: string;
  /** A4: `false` si el juego o la editorial fue desactivado. */
  disponible?: boolean;
  /** Juego: imagen. Editorial: logotipo. */
  imagen_url?: string | null;
  /** Juego: nombre de su editorial. */
  editorial?: string | null;
  precio?: number | null;
  stock?: number | null;
  propia?: boolean | null;
  juegos_activos?: number | null;
}

export interface DomicilioInstitucion {
  calle: string;
  numero: string;
  localidad: string;
  provincia: string;
  codigo_postal: string;
}

export interface DatosFacturacionEnvio {
  nombre_legal: string;
  identificador_tributario: string;
  domicilio: DomicilioInstitucion | null;
}

export interface MiInstitucion {
  institucion_id: string | null;
  es_encargado: boolean;
  datos_facturacion_envio: DatosFacturacionEnvio | null;
}

/** CU-21 (v2) · Plantel docente. */
export type RolMiembro = 'encargado' | 'docente';
export type EstadoMiembro = 'invited' | 'active' | 'revoked';

export interface MiembroPlantel {
  miembro_id: string;
  /** null mientras la invitación sea a un correo sin cuenta. */
  nombre: string | null;
  email: string;
  rol: RolMiembro;
  estado: EstadoMiembro;
  tiene_cuenta: boolean;
  invitado_en: string;
  ingreso_en: string | null;
}

export interface InvitacionRecibida {
  miembro_id: string;
  institucion_id: string;
  institucion_nombre: string;
  rol: RolMiembro;
  invitado_en: string;
}

/** Problemas que la UI de CU-21 distingue por `type` (RFC 9457). */
export const PROBLEMA = {
  correoSinCuenta: 'urn:acalud:problema:correo-sin-cuenta',
  miembroRevocado: 'urn:acalud:problema:miembro-revocado',
  invitacionPendiente: 'urn:acalud:problema:invitacion-pendiente',
} as const;

/** CU-17 (v2) · Opciones para solicitar una cotización de ludoteca. */
export interface OpcionesCotizacion {
  paquetes: {
    id: string;
    nombre: string;
    descripcion: string;
    nivel: string;
    precio_mensual_orientativo: number;
    precio_anual_orientativo: number;
    jornadas_incluidas: number;
    items: { producto_id: string; titulo: string; cantidad: number }[];
  }[];
  /** Sin precios minoristas ni stock (RN-01). */
  catalogo: { producto_id: string; titulo: string; editorial: string | null; niveles: string[]; imagen_url: string | null }[];
  datos_administrativos: { razon_social: string; cuit: string; entidad_facturacion: string | null };
  en_curso: { numero: number | null } | null;
}

export interface SolicitudCotizacionInput {
  paquete_id: string | null;
  ciclo: 'monthly' | 'annual';
  jornadas: number;
  items: { producto_id: string; cantidad: number }[];
  confirmar_aunque_haya_en_curso?: boolean;
}

export const PROBLEMA_COTIZACION_EN_CURSO = 'urn:acalud:problema:cotizacion-en-curso';

/** CU-33 (v2) · Cotizaciones y Presupuestos B2B del Backoffice. */
export type EstadoCotizacion = 'requested' | 'sent' | 'approved' | 'rejected' | 'expired';

export interface CotizacionAdminFila {
  id: string;
  numero: number;
  institucion: string;
  estado: EstadoCotizacion;
  solicitada_en: string;
  ciclo: 'monthly' | 'annual';
  juegos: number;
  precio: number | null;
  /** Fecha de calendario AAAA-MM-DD (sin zona horaria). */
  valida_hasta: string | null;
}

export interface PaginaCotizacionesAdmin {
  datos: CotizacionAdminFila[];
  paginacion: { pagina: number; tamanio: number; total: number };
}

export interface FiltroCotizacionesAdmin {
  estado?: EstadoCotizacion | undefined;
  institucion?: string | undefined;
  desde?: string | undefined;
  hasta?: string | undefined;
  pagina?: number | undefined;
  tamanio?: number | undefined;
}

export interface CotizacionAdminDetalle {
  id: string;
  numero: number;
  estado: EstadoCotizacion;
  solicitada_en: string;
  institucion: {
    id: string;
    razon_social: string;
    cuit: string;
    tipo_gestion: 'estatal' | 'privada' | null;
    niveles: string[];
    domicilio: string | null;
    email: string;
    entidad_facturacion: string | null;
  };
  encargado: { nombre: string | null; email: string | null };
  paquete_base: {
    id: string;
    nombre: string;
    precio_mensual_orientativo: number;
    precio_anual_orientativo: number;
    jornadas_incluidas: number;
  } | null;
  ciclo: 'monthly' | 'annual';
  jornadas: number;
  precio: number | null;
  valida_hasta: string | null;
  notas: string | null;
  tiene_pdf: boolean;
  items: {
    producto_id: string;
    titulo: string;
    sku: string | null;
    cantidad: number;
    activo: boolean;
    /** A2: copias en depósito e intactas. */
    disponibles_deposito: number;
    stock_minorista: number;
  }[];
}

export interface PresupuestoInput {
  ciclo: 'monthly' | 'annual';
  jornadas: number;
  precio: number;
  valida_hasta: string;
  notas: string | null;
  items: { producto_id: string; cantidad: number }[];
  confirmar_flota_insuficiente?: boolean;
}

export interface EnlacePresupuestoPdf {
  url: string;
  numero: number;
  expira_en_segundos: number;
}

export const PROBLEMA_FLOTA_INSUFICIENTE = 'urn:acalud:problema:flota-insuficiente';
export const PROBLEMA_COTIZACION_NO_EDITABLE = 'urn:acalud:problema:cotizacion-no-editable';

/** CU-18 (v2) · Presupuesto que ve el Encargado (sin datos internos de flota ni stock). */
export interface PresupuestoEncargado {
  id: string;
  numero: number;
  estado: EstadoCotizacion;
  emitido_en: string;
  /** Fecha de calendario AAAA-MM-DD. */
  valida_hasta: string | null;
  institucion: { razon_social: string; cuit: string; entidad_facturacion: string | null };
  items: { titulo: string; cantidad: number }[];
  jornadas: number;
  ciclo: 'monthly' | 'annual';
  precio: number | null;
  notas: string | null;
  tiene_pdf: boolean;
  /** Solo mientras se puede aprobar; los valores pueden faltar si Acalud no los configuró. */
  transferencia: { cbu: string | null; alias: string | null; cuit: string | null; referencia: string } | null;
}

export interface PresupuestoPorAprobar {
  id: string;
  numero: number;
  emitido_en: string;
  valida_hasta: string;
  precio: number;
  ciclo: 'monthly' | 'annual';
}

export const PROBLEMA_PRESUPUESTO_VENCIDO = 'urn:acalud:problema:presupuesto-vencido';
export const PROBLEMA_PRESUPUESTO_YA_PROCESADO = 'urn:acalud:problema:presupuesto-ya-procesado';

/** CU-37 (v2) · Suscripción, cotizaciones y pagos de la ludoteca (Encargado). */
export type EstadoSuscripcion = 'pending_payment' | 'active' | 'past_due' | 'cancellation_requested' | 'retrieving' | 'closed' | 'cancelled';
export type EstadoPagoSuscripcion = 'pending_review' | 'approved' | 'rejected';

export interface LudotecaInstitucional {
  suscripcion: {
    id: string;
    estado: EstadoSuscripcion;
    ciclo: 'monthly' | 'annual';
    precio: number;
    inicio: string | null;
    proximo_vencimiento: string | null;
    numero_presupuesto: number;
  } | null;
  puede_informar_renovacion: boolean;
  cotizaciones: {
    id: string;
    numero: number;
    solicitada_en: string;
    ciclo: 'monthly' | 'annual';
    estado: EstadoCotizacion;
    valida_hasta: string | null;
    precio: number | null;
    tiene_pdf: boolean;
  }[];
  pagos: {
    id: string;
    periodo_inicio: string;
    periodo_fin: string;
    importe: number;
    metodo: 'transfer' | 'purchase_order' | 'mercado_pago';
    estado: EstadoPagoSuscripcion;
    motivo_rechazo: string | null;
    acreditado_en: string | null;
    tiene_comprobante: boolean;
    reemplazable: boolean;
  }[];
  transferencia: { cbu: string | null; alias: string | null; cuit: string | null; referencia: string } | null;
}

export const PROBLEMA_COMPROBANTE_YA_INFORMADO = 'urn:acalud:problema:comprobante-ya-informado';

/** CU-31 (v2) · Compras mayoristas e inventario segregado (Backoffice). */
export type EstadoCompra = 'ordered' | 'received' | 'cancelled';
export type CondicionCopia = 'intact' | 'incomplete' | 'damaged' | 'retired';
export type UbicacionCopia = 'warehouse' | 'assigned_to_school' | 'on_loan' | 'in_maintenance' | 'pending_retrieval' | 'lost' | 'transferred_to_retail';

export interface CompraAdminFila {
  id: string;
  numero: number;
  editorial: string;
  /** AAAA-MM-DD. */
  fecha: string;
  factura: string | null;
  estado: EstadoCompra;
  total: number;
  unidades: number;
}

export interface CompraAdminDetalle extends CompraAdminFila {
  editorial_id: string;
  marca_propia: boolean;
  notas: string | null;
  registrada_por: string | null;
  items: { producto_id: string; titulo: string; sku: string | null; cantidad: number; retail: number; comodato: number; costo_unitario: number; subtotal: number }[];
  codigos: { producto_id: string; codigo: string }[];
}

export interface RecepcionLote {
  numero: number;
  unidades_b2c: number;
  ejemplares: number;
  codigos: string[];
}

export interface CompraInput {
  editorial_id: string;
  factura: string | null;
  fecha: string | null;
  notas: string | null;
  items: { producto_id: string; cantidad: number; retail: number; comodato: number; costo_unitario: number }[];
  recibir_ahora: boolean;
}

export interface StockSegregado {
  producto_id: string;
  titulo: string;
  sku: string | null;
  editorial: string | null;
  stock_b2c: number;
  en_deposito: number;
  en_escuelas: number;
  en_mantenimiento: number;
  retiro_pendiente: number;
}

export interface CopiaFlota {
  id: string;
  codigo: string;
  producto_id: string;
  titulo: string;
  condicion: CondicionCopia;
  ubicacion: UbicacionCopia;
  adquirida_en: string;
  escuela: string | null;
  sin_prestamos: boolean;
}

/** CU-34 (v2) · Suscripciones, tickets y acta de recupero (Backoffice). */
// CU-32 (v2): Backoffice de órdenes B2C y despachos.
export type EstadoOrden = 'pending' | 'under_review' | 'paid' | 'preparing' | 'shipped' | 'delivered' | 'cancelled';
export type MedioPagoOrden = 'mercado_pago' | 'bank_transfer';
export type AccionOrden = 'confirmar_pago' | 'preparar' | 'despachar' | 'entregar' | 'cancelar' | 'corregir_tracking';
export interface ContadoresOrdenes {
  pendientes: number;
  transferencias_por_revisar: number;
  pagadas: number;
  en_preparacion: number;
  despachadas: number;
  en_revision: number;
}
export interface OrdenAdminFila {
  id: string;
  numero: string;
  fecha: string;
  comprador: string;
  email: string;
  medio: MedioPagoOrden;
  total: number;
  estado: EstadoOrden;
  tiene_comprobante: boolean;
}
export interface FichaOrdenAdmin {
  id: string;
  numero: string;
  fecha: string;
  estado: EstadoOrden;
  comprador: { nombre: string; email: string };
  entrega: { calle: string | null; numero: string | null; localidad: string | null; provincia: string | null; codigo_postal: string | null; servicio: 'home_delivery' | 'branch_pickup' };
  lineas: { sku: string | null; titulo: string; cantidad: number; precio_unitario: number; descuento_pct: number; subtotal: number }[];
  totales: { subtotal: number; descuento: number; envio: number; total: number };
  pago: { medio: MedioPagoOrden; id_externo: string | null; tiene_comprobante: boolean };
  tracking_code: string | null;
  historial: { accion: string; fecha: string; actor: string | null; datos: Record<string, unknown> }[];
  acciones: AccionOrden[];
}
export interface FiltroOrdenesAdmin {
  estado?: EstadoOrden | undefined;
  medio?: MedioPagoOrden | undefined;
  desde?: string | undefined;
  hasta?: string | undefined;
  q?: string | undefined;
  pagina?: number;
  tamanio?: number;
}
export const PROBLEMA_TRANSICION_ORDEN = 'urn:acalud:problema:transicion-orden-invalida';
// CU-36 (v2) · Métricas Comerciales Internas.
export interface FiltroMetricas {
  desde?: string | undefined;
  hasta?: string | undefined;
  /** Id de editorial, "propia" o "aliadas". */
  editorial?: string | undefined;
  producto_id?: string | undefined;
  gestion?: 'estatal' | 'privada' | undefined;
  estado_suscripcion?: EstadoSuscripcion | undefined;
  umbral?: number | undefined;
}
export interface TableroMetricas {
  periodo: { desde: string; hasta: string; dias: number };
  kpis: {
    ingresos_b2c: { ordenes: number | null; total_con_envio: number | null; envio: number | null; neto_productos: number };
    unidades: number;
    descuentos_volumen: number;
    margen: { monto: number; pct: number | null; productos_estimados: number; productos_sin_dato: number };
    ingresos_b2b: { cobrado: number; recurrente_mensual: number };
    conversion_b2b: { emitidas: number; aprobadas: number; pct: number | null };
    ordenes_no_confirmadas: { pendientes: number; canceladas: number };
  };
  editoriales: {
    id: string | null;
    nombre: string;
    propia: boolean;
    unidades: number;
    ventas: number;
    costo: number;
    margen: number;
    margen_pct: number | null;
    margen_referencial_pct: number | null;
    desvio_pp: number | null;
    con_estimados: boolean;
    con_sin_dato: boolean;
  }[];
  productos: {
    id: string;
    titulo: string;
    sku: string | null;
    editorial: string | null;
    unidades: number;
    ventas: number;
    descuento_volumen: number;
    costo: number | null;
    margen: number | null;
    margen_pct: number | null;
    origen_costo: 'real' | 'estimado' | 'sin_dato';
  }[];
  alertas_stock: {
    umbral: number;
    datos: { id: string; titulo: string; sku: string | null; editorial: string | null; stock: number; ultimo_costo: number | null; vendidas_periodo: number; cobertura_dias: number | null }[];
  };
  cartera: {
    por_estado: Partial<Record<EstadoSuscripcion, number>>;
    alertas: { id: string; numero_presupuesto: number | null; institucion: string; estado: EstadoSuscripcion; proximo_vencimiento: string | null; precio: number; ciclo: 'monthly' | 'annual' }[];
  };
  flota: {
    por_ubicacion: Record<string, number>;
    por_condicion: Record<string, number>;
    copias_activas: number;
    inversion: number;
    ingresos_b2b_acumulados: number;
    tickets_abiertos: number;
    tasa_tickets_pct: number | null;
    cargos_recupero: number;
  };
}
// CU-35 (v2) · Moderar Reseñas Pedagógicas.
export type EstadoModeracion = 'flagged' | 'published' | 'hidden';
export type FuenteVerificacion = 'b2c_order' | 'b2b_ludoteca';
export type AccionResena = 'aprobar' | 'restituir' | 'ocultar' | 'otorgar_aval' | 'revocar_aval';
export interface ContadoresResenas {
  reportadas: number;
  publicadas: number;
  ocultas: number;
  con_aval: number;
}
export interface ResenaAdminFila {
  id: string;
  numero: number;
  fecha: string;
  juego: string;
  editorial: string | null;
  autor: string;
  fuente: FuenteVerificacion;
  nivel: string;
  calificacion: number;
  extracto: string;
  estado: EstadoModeracion;
  aval: boolean;
}
export interface FichaResenaAdmin {
  id: string;
  numero: number;
  creada: string;
  editada: string;
  juego: string;
  editorial: string | null;
  calificacion: number;
  nivel: string;
  comentario: string;
  autor: { nombre: string; email: string };
  fuente: FuenteVerificacion;
  orden: { id: string; numero: string; estado: string } | null;
  institucion: { id: string; nombre: string; estado_suscripcion: string | null } | null;
  estado: EstadoModeracion;
  aval: boolean;
  historial: { accion: string; fecha: string; actor: string | null; datos: Record<string, unknown> }[];
  acciones: AccionResena[];
}
export interface FiltroResenasAdmin {
  estado?: EstadoModeracion | undefined;
  fuente?: FuenteVerificacion | undefined;
  producto?: string | undefined;
  editorial_id?: string | undefined;
  aval?: 'true' | 'false' | undefined;
  pagina?: number;
  tamanio?: number;
}
export interface SuscripcionAdminFila {
  id: string;
  numero_presupuesto: number;
  institucion: string;
  estado: EstadoSuscripcion;
  ciclo: 'monthly' | 'annual';
  precio: number;
  inicio: string | null;
  proximo_vencimiento: string | null;
  pagos_por_revisar: number;
  alerta: 'activar' | 'pago_por_revisar' | 'vence_pronto' | null;
}

export interface FichaSuscripcionAdmin {
  id: string;
  numero_presupuesto: number;
  estado: EstadoSuscripcion;
  ciclo: 'monthly' | 'annual';
  precio: number;
  inicio: string | null;
  proximo_vencimiento: string | null;
  jornadas_incluidas: number;
  institucion: { id: string; razon_social: string; cuit: string; entidad_facturacion: string | null };
  pagos: {
    id: string;
    periodo_inicio: string;
    periodo_fin: string;
    importe: number;
    metodo: 'transfer' | 'purchase_order' | 'mercado_pago';
    estado: EstadoPagoSuscripcion;
    motivo_rechazo: string | null;
    acreditado_en: string | null;
    tiene_comprobante: boolean;
  }[];
  items: { producto_id: string; titulo: string; sku: string | null; cantidad: number; disponibles: { id: string; codigo: string; adquirida_en: string }[] }[];
  asignados: { id: string; codigo: string; titulo: string; ubicacion: string; condicion: string }[];
}

export type TipoTicket = 'maintenance' | 'replacement' | 'special_workshop' | 'retrieval';
export type EstadoTicket = 'open' | 'scheduled' | 'in_progress' | 'resolved' | 'closed';

export interface TicketAdmin {
  id: string;
  tipo: TipoTicket;
  estado: EstadoTicket;
  institucion: string;
  suscripcion_id: string;
  codigo_ejemplar: string | null;
  titulo_ejemplar: string | null;
  descripcion: string;
  fecha_agendada: string | null;
  fuera_de_cupo: boolean;
  creado_en: string;
}

export interface TicketAdminDetalle extends TicketAdmin {
  notas_resolucion: string | null;
  ejemplar: { id: string; codigo: string; producto_id: string; titulo: string; ubicacion: string; condicion: string; en_la_escuela: boolean } | null;
  reemplazos_disponibles: { id: string; codigo: string }[];
}

export interface RecuperoFila {
  ticket_id: string;
  suscripcion_id: string;
  institucion: string;
  estado_ticket: EstadoTicket;
  estado_suscripcion: EstadoSuscripcion;
  fecha_retiro: string | null;
  verificados: number;
  total: number;
}

export interface RecuperoDetalle extends RecuperoFila {
  numero_presupuesto: number;
  ejemplares_vinculados: number;
  items: {
    id: string;
    ejemplar_id: string;
    codigo: string;
    titulo: string;
    condicion_recibida: 'intact' | 'incomplete' | 'damaged' | 'missing' | null;
    cargo: number;
    notas: string | null;
    verificado_en: string | null;
  }[];
}

export const PROBLEMA_FLOTA_INSUFICIENTE_ACTIVACION = 'urn:acalud:problema:flota-insuficiente-activacion';
export const PROBLEMA_EJEMPLARES_NO_DISPONIBLES = 'urn:acalud:problema:ejemplares-no-disponibles';
export const PROBLEMA_ACTA_INCOMPLETA = 'urn:acalud:problema:acta-incompleta';

/** CU-22 (v2) · Catálogo de la ludoteca escolar (sin datos comerciales, RN-01). */
export interface JuegoLudoteca {
  producto_id: string;
  titulo: string;
  editorial: string | null;
  imagen_url: string | null;
  niveles: string[];
  materias: string[];
  habilidades: string[];
  duracion_minutos: number | null;
  edad_min: number | null;
  edad_max: number | null;
  jugadores_min: number | null;
  jugadores_max: number | null;
  disponibles: number;
  prestados: number;
  no_disponibles: number;
  total: number;
  alguno_incompleto: boolean;
}

export interface CatalogoLudoteca {
  rol: 'encargado' | 'docente';
  estado_suscripcion: EstadoSuscripcion | null;
  prestamos_habilitados: boolean;
  en_preparacion: boolean;
  juegos: JuegoLudoteca[];
  opciones: { niveles: { id: string; nombre: string }[]; materias: { id: string; nombre: string }[]; habilidades: { id: string; nombre: string }[] };
}

export interface FichaLudotecaVista {
  rol: 'encargado' | 'docente';
  prestamos_habilitados: boolean;
  ficha: JuegoLudoteca & { descripcion: string | null; resumen_pedagogico: string | null; notas_continuidad: string | null; tutorial_url: string | null };
  /** RN-22.2: solo para el Encargado. */
  ejemplares:
    | {
        id: string;
        codigo: string;
        ubicacion: string;
        condicion: string;
        prestamo: { docente: string | null; curso: string; desde: string } | null;
        tickets_abiertos: { tipo: string; estado: string }[];
      }[]
    | null;
  tiene_prestamo_activo: boolean;
}

/** CU-23 (v2) · Préstamos físicos de la ludoteca. */
export interface FormularioPrestamo {
  estado_suscripcion: EstadoSuscripcion | null;
  prestamos_habilitados: boolean;
  ejemplares: { id: string; codigo: string; producto_id: string; titulo: string; condicion: 'intact' | 'incomplete'; ultima_nota: string | null }[];
  docentes: { miembro_id: string; nombre: string | null; email: string; rol: 'encargado' | 'docente' }[];
}

export interface PrestamoAbierto {
  id: string;
  ejemplar_id: string;
  codigo: string;
  titulo: string;
  docente: string | null;
  docente_miembro_id: string;
  curso: string;
  desde: string;
  /** CU-24 paso 3: sesiones del PI cargadas para el préstamo. */
  sesiones: number;
  /** Historial (CU-24): cuándo y cómo volvió. */
  devuelto_en: string | null;
  condicion_devolucion: CondicionDevolucion | null;
  notas_devolucion: string | null;
}

/** CU-24 (v2) · estado de conservación al reingreso. */
export type CondicionDevolucion = 'intact' | 'incomplete' | 'damaged';

/** CU-25 (v2) · Cuestionario del Proyecto Institucional. */
export type TipoCampoPi = 'scale_1_5' | 'single_choice' | 'multi_choice' | 'boolean' | 'short_text';
export interface CampoPi {
  clave: string;
  etiqueta: string;
  tipo: TipoCampoPi;
  opciones: string[] | null;
  obligatorio: boolean;
}
export interface VersionPi {
  id: string;
  version: number;
  titulo: string;
  activa: boolean;
  creada_en: string;
  autor: string | null;
  sesiones: number;
  cantidad_campos: number;
}
export interface CuestionarioPi {
  activa: (VersionPi & { campos: CampoPi[] }) | null;
  versiones: VersionPi[];
  sugeridas: { nivel: 'Inicial' | 'Primaria' | 'Secundaria'; titulo: string; campos: CampoPi[] }[];
}
export const PROBLEMA_CAMPO_PI_PROHIBIDO = 'urn:acalud:problema:campo-pi-prohibido';
export const PROBLEMA_PLANTILLA_PI_INVALIDA = 'urn:acalud:problema:plantilla-pi-invalida';
export const PROBLEMA_VERSION_PI_DESACTUALIZADA = 'urn:acalud:problema:version-pi-desactualizada';

/** CU-26 (v2) · carga de sesión áulica. */
export interface FormularioSesion {
  prestamos: { id: string; titulo: string; codigo: string; curso: string; desde: string; devuelto_en: string | null; sesiones: number; habilitado: boolean }[];
  plantilla: { id: string; version: number; titulo: string; campos: (Omit<CampoPi, 'clave'> & { id: string })[] };
}
export type ValorRespuestaPi = number | string | boolean | string[] | null;
export interface GuardarSesionInput {
  prestamo_id: string;
  plantilla_id: string;
  fecha: string;
  curso: string;
  alumnos: number;
  duracion: number;
  satisfaccion: number;
  respuestas: { campo_id: string; valor: ValorRespuestaPi }[];
}
export const PROBLEMA_SIN_PRESTAMOS = 'urn:acalud:problema:sin-prestamos';
export const PROBLEMA_SESIONES_CERRADAS = 'urn:acalud:problema:sesiones-cerradas';

export const PROBLEMA_PRESTAMO_YA_DEVUELTO = 'urn:acalud:problema:prestamo-ya-devuelto';
export const PROBLEMA_EJEMPLAR_INCOMPLETO = 'urn:acalud:problema:ejemplar-incompleto';
export const PROBLEMA_EJEMPLAR_NO_DISPONIBLE = 'urn:acalud:problema:ejemplar-no-disponible';

/** POST /instituciones (CU-16 v2). */
export interface RegistrarInstitucionInput {
  nombre_legal: string;
  identificador_tributario: string;
  tipo_gestion: 'estatal' | 'privada';
  /** Nombres de nivel B2B (RN-08), al menos uno. */
  niveles: string[];
  email_institucional: string;
  domicilio: DomicilioInstitucion;
  telefono?: string | null;
  /** RN-16.3: Cooperadora Escolar o razón social administrativa. */
  entidad_facturacion?: string | null;
}

export interface ItemInventarioInstitucional {
  producto_id: string;
  nombre_producto: string;
  descripcion_producto: string | null;
  cantidad_adquirida: number;
  cantidad_asignada: number;
  cantidad_disponible: number;
  ultima_compra_en: string | null;
  total_gastado: number | null;
}

export interface InventarioInstitucional {
  institucion_id: string;
  resumen: {
    total_adquiridas: number;
    docentes_asignados: number;
    total_en_uso: number;
    total_disponibles: number;
  };
  items: ItemInventarioInstitucional[];
}

export interface DetalleProductoInventario {
  producto_id: string;
  nombre_producto: string;
  descripcion_producto: string | null;
  precio: number;
  cantidad_adquirida: number;
  cantidad_asignada: number;
  cantidad_disponible: number;
  compras: { orden_id: string; numero: string; fecha: string; cantidad: number; monto: number }[];
  docentes: {
    docente_id: string;
    nombre: string;
    cantidad: number;
    asignada_en: string;
    estado: 'active' | 'revoked';
  }[];
}

export type OrdenInventario = 'cantidad_adquirida' | 'cantidad_asignada' | 'cantidad_disponible' | 'ultima_compra' | 'nombre';

export interface FiltroInventario {
  orden?: OrdenInventario;
  direccion?: 'asc' | 'desc';
}

export interface DocenteInstitucion {
  docente_id: string;
  nombre: string;
  email: string;
  total_licencias: number;
}

export interface ListadoDocentesInstitucion {
  institucion_id: string;
  docentes: DocenteInstitucion[];
}

export interface LicenciasAsignadas {
  producto_id: string;
  asignaciones: { asignacion_id: string; docente_id: string; cantidad: number }[];
  cantidad_disponible: number;
}

export interface LicenciaRevocada {
  producto_id: string;
  docente_id: string;
  cantidad_revocada: number;
  cantidad_restante: number;
}

// CU-28: listado completo de docentes con sus asignaciones (a diferencia de `DocenteInstitucion`,
// que solo trae lo mínimo para el picker de CU-26).
export interface AsignacionDocente {
  producto_id: string;
  nombre_producto: string;
  cantidad: number;
  asignada_en: string;
  asignada_por: string | null;
  estado: 'active' | 'revoked';
}

export interface DocenteAsignado {
  docente_id: string;
  nombre: string;
  email: string;
  total_licencias: number;
  ultima_asignacion_en: string | null;
  asignaciones: AsignacionDocente[];
}

export interface ResumenDocentesAsignados {
  total_docentes_con_asignaciones: number;
  total_licencias_asignadas: number;
  productos_mas_asignados: { producto_id: string; nombre_producto: string; total: number }[];
}

export interface ListadoDocentesAsignados {
  institucion_id: string;
  resumen: ResumenDocentesAsignados;
  docentes: DocenteAsignado[];
}

export interface FiltroDocentesAsignados {
  producto_id?: string | undefined;
  buscar?: string | undefined;
  orden?: 'total_licencias' | 'nombre' | undefined;
  direccion?: 'asc' | 'desc' | undefined;
}

export interface DetalleDocenteAsignaciones {
  docente_id: string;
  nombre: string;
  email: string;
  vinculado_en: string | null;
  asignaciones: (AsignacionDocente & {
    revocada_en: string | null;
    revocada_por: string | null;
    razon_revocacion: string | null;
  })[];
}

export interface FiltroPedidos {
  estado?: EstadoPedido | undefined;
  /** YYYY-MM-DD, día argentino inclusivo. */
  desde?: string | undefined;
  hasta?: string | undefined;
  /** Número de orden o título de un juego comprado. */
  q?: string | undefined;
  orden_por?: 'created_at' | 'total_amount' | undefined;
  orden_dir?: 'asc' | 'desc' | undefined;
  pagina?: number | undefined;
  limite?: number | undefined;
}

// CU-29/CU-30: juegos asignados al docente autenticado + sesiones de uso que cargó.
export interface MiJuegoAsignado {
  producto_id: string;
  nombre_producto: string;
  cantidad: number;
  asignada_en: string;
  total_sesiones: number;
  ultima_sesion_en: string | null;
}

/** CU-19 (v2) · Soporte y Servicios de Ludoteca. */
export type TipoSolicitud = 'maintenance' | 'replacement' | 'special_workshop';
export interface FormularioSolicitud {
  estado_suscripcion: EstadoSuscripcion | null;
  habilitado: boolean;
  ejemplares: { id: string; codigo: string; titulo: string; condicion: string; ubicacion: string; ticket_activo: { numero: number; estado: EstadoTicket } | null }[];
  cupo: { incluidas: number; usadas: number; periodo: { desde: string; hasta: string } } | null;
}
export interface SolicitudServicio {
  id: string;
  numero: number;
  tipo: TipoSolicitud | 'retrieval';
  estado: EstadoTicket;
  descripcion: string;
  fecha: string | null;
  fuera_de_cupo: boolean;
  ejemplar: { codigo: string; titulo: string } | null;
  notas_resolucion: string | null;
  creada: string;
}
// CU-20 (v2): solicitud de cancelación de la suscripción.
export interface VistaCancelacion {
  suscripcion: { id: string; estado: EstadoSuscripcion; ciclo: 'monthly' | 'annual'; proximo_vencimiento: string | null; numero_presupuesto: number } | null;
  ejemplares: { titulo: string; codigo: string; condicion: string }[];
  prestamos_abiertos: { titulo: string; codigo: string; docente: string | null; desde: string }[];
  retiro: { numero: number; estado: EstadoTicket; fecha: string | null; total: number; verificados: number } | null;
  motivos: { valor: string; texto: string }[];
}
export interface PedidoCancelacion {
  motivo: string;
  detalle: string;
  fecha: string;
  horario: string;
  contacto: string;
  confirmacion: boolean;
}
export const PROBLEMA_BAJA_EN_CURSO = 'urn:acalud:problema:baja-en-curso';
export const PROBLEMA_PRESTAMOS_ABIERTOS = 'urn:acalud:problema:prestamos-abiertos';
export const PROBLEMA_ALTA_PENDIENTE = 'urn:acalud:problema:alta-pendiente';
export const PROBLEMA_EJEMPLAR_PRESTADO = 'urn:acalud:problema:ejemplar-prestado';
export const PROBLEMA_TICKET_EXISTENTE = 'urn:acalud:problema:ticket-existente';
export const PROBLEMA_CUPO_AGOTADO = 'urn:acalud:problema:cupo-jornadas-agotado';

/** CU-28 (v2) · Dashboard y Reportes del PI. */
export interface FiltroDashboardPi {
  suscripcion_id?: string | undefined;
  desde?: string | undefined;
  hasta?: string | undefined;
  nivel_id?: string | undefined;
  producto_id?: string | undefined;
  docente_miembro_id?: string | undefined;
  plantilla_id?: string | undefined;
  orden?: 'fecha' | 'satisfaccion' | 'alumnos' | 'duracion' | undefined;
  dir?: 'asc' | 'desc' | undefined;
  pagina?: number | undefined;
  limite?: number | undefined;
}
export interface DashboardPi {
  filtro: { suscripcion_id: string; desde: string; hasta: string; nivel_id: string | null; producto_id: string | null; docente_miembro_id: string | null; plantilla_id: string | null } | null;
  periodo_finalizado: boolean;
  opciones: {
    suscripciones: { id: string; estado: EstadoSuscripcion; creada: string }[];
    niveles: { id: string; nombre: string }[];
    juegos: { id: string; titulo: string }[];
    docentes: { id: string; nombre: string }[];
    plantillas: { id: string; version: number; titulo: string }[];
  };
  kpis: { sesiones: number; alumnos: number; horas: number; satisfaccion_promedio: number | null; docentes: number; prestamos: number; ejemplares: number; rotacion: number | null };
  graficos: {
    evolucion: { mes: string; sesiones: number; prestamos: number }[];
    juegos: { id: string; titulo: string; sesiones: number; satisfaccion_promedio: number }[];
    habilidades: { nombre: string; sesiones: number }[];
    flota: { condicion: { intact: number; incomplete: number; damaged: number; retired: number }; prestamos_abiertos: number; prestamos_devueltos: number };
  };
  indicadores: {
    clave: string;
    etiqueta: string;
    tipo: TipoCampoPi;
    versiones: number[];
    n: number;
    promedio: number | null;
    distribucion: { valor: string; cantidad: number }[];
    textos: { fecha: string; texto: string }[];
  }[];
  sesiones: { id: string; fecha: string; docente: string | null; titulo: string; curso: string; alumnos: number; duracion: number; satisfaccion: number }[];
  total_paginas: number;
}
export const PROBLEMA_DASHBOARD_SOLO_ENCARGADO = 'urn:acalud:problema:dashboard-solo-encargado';
export const PROBLEMA_REPORTE_SIN_DATOS = 'urn:acalud:problema:reporte-sin-datos';
export const PROBLEMA_REPORTE_DEMASIADO_GRANDE = 'urn:acalud:problema:reporte-demasiado-grande';

/** CU-27 (v2) · Ver Mis Sesiones. */
export interface FiltroMisSesiones {
  desde?: string | undefined;
  hasta?: string | undefined;
  producto_id?: string | undefined;
  curso?: string | undefined;
  pagina?: number | undefined;
  limite?: number | undefined;
}
export interface MisSesiones {
  resumen: { total: number; juegos: number; satisfaccion_promedio: number | null };
  items: { id: string; fecha: string; producto_id: string; titulo: string; curso: string; alumnos: number; duracion: number; satisfaccion: number; version: number }[];
  pagina: number;
  total_paginas: number;
  juegos: { id: string; titulo: string }[];
  carga_habilitada: boolean;
}
export interface DetalleMiSesion {
  id: string;
  fecha: string;
  titulo: string;
  curso: string;
  alumnos: number;
  duracion: number;
  satisfaccion: number;
  prestamo: { codigo: string; desde: string; devuelto_en: string | null; condicion_devolucion: CondicionDevolucion | null };
  plantilla: { titulo: string; version: number };
  respuestas: { etiqueta: string; tipo: TipoCampoPi; opciones: string[] | null; valor: ValorRespuestaPi }[];
}

// Bloque E: catálogo público de niveles/materias — resuelve `nivel_educativo_id`/`materia_id` a
// un nombre legible para los selectores de /encuestas, /propuestas y /admin/encuestas.
export interface NivelEducativo {
  id: string;
  nombre: string;
}

export interface Materia {
  id: string;
  nombre: string;
}

// CU-14/CU-16: encuestas comunitarias — listado público, resultados (con o sin sesión) y voto
// (requiere sesión).
export type EstadoEncuesta = 'active' | 'closed';

export interface EncuestaResumen {
  id: string;
  pregunta: string;
  estado: EstadoEncuesta;
  nivel_educativo_id: string | null;
  total_votos: number;
  creada_en: string;
  /** CU-16: fecha de cierre; null salvo estado 'closed'. */
  finalizada_en: string | null;
}

export interface OpcionResultado {
  id: string;
  texto: string;
  votos: number;
  porcentaje: number;
}

export interface ResultadosEncuesta {
  poll_id: string;
  pregunta: string;
  estado: EstadoEncuesta;
  finalizada_en: string | null;
  total_votos: number;
  opciones: OpcionResultado[];
  ya_voto: boolean;
  opcion_votada_id: string | null;
}

// CU-15: propuestas de juego — envío (requiere sesión) y "mis propuestas". `materia_id`/
// `nivel_educativo_id` son opcionales.
export type EstadoPropuesta = 'pending' | 'reviewed' | 'approved' | 'rejected';

export interface MiPropuesta {
  id: string;
  titulo: string;
  estado: EstadoPropuesta;
  creada_en: string;
  actualizada_en: string;
}

export interface PropuestaCreada {
  id: string;
  titulo: string;
  descripcion: string;
  materia_id: string | null;
  nivel_educativo_id: string | null;
  estado: EstadoPropuesta;
  creada_en: string;
}

// CU-19 A7 (Bloque F, admin): ABM de categorías del catálogo. Requiere `es_admin` global
// (rol de plataforma, distinto del "encargado" institucional) — el backend responde 403 vía
// AdminGuard si no lo es, a diferencia del resto del proyecto que usa 404 para "ajeno".
export interface CategoriaAdmin {
  id: string;
  nombre: string;
}

// CU-30 (v2, admin): ABM de juegos físicos. Sin stock editable (RN-30.2), sin URL de compra
// externa (RN-07), sin categoría ni demo (Fase 2).
export interface ProductoAdminResumen {
  id: string;
  sku: string | null;
  titulo: string;
  editorial_nombre: string | null;
  precio: number;
  /** Solo lectura (RN-30.2). */
  stock: number;
  activo: boolean;
  umbral_mayorista: number | null;
  descuento_mayorista_porcentaje: number | null;
}

export interface ProductoAdminInput {
  editorial_id: string;
  sku: string;
  titulo: string;
  descripcion: string;
  imagen_url: string | null;
  resumen_pedagogico: string;
  notas_continuidad: string | null;
  tutorial_url: string | null;
  niveles: string[];
  materias: string[];
  habilidades: string[];
  edad_minima: number;
  edad_maxima: number | null;
  jugadores_min: number;
  jugadores_max: number;
  duracion_minutos: number;
  peso_gramos: number;
  largo_cm: number | null;
  ancho_cm: number | null;
  alto_cm: number | null;
  precio: number;
  umbral_mayorista: number | null;
  descuento_mayorista_porcentaje: number | null;
  activo: boolean;
}

/** Los juegos v1 pueden traer en null lo que v2 vuelve obligatorio: el formulario lo pide al editar. */
export type ProductoAdminDetalle = {
  [K in keyof ProductoAdminInput]: ProductoAdminInput[K] extends string ? string | null
    : ProductoAdminInput[K] extends number ? number | null
    : ProductoAdminInput[K];
} & { id: string; editorial_nombre: string | null; stock: number; creado_en: string; actualizado_en: string };

// CU-30 A2: editoriales.
export interface EditorialAdmin {
  id: string;
  nombre: string;
  slug: string;
  descripcion: string | null;
  logo_url: string | null;
  email_contacto: string | null;
  margen_mayorista_pct: number | null;
  marca_propia: boolean;
  activa: boolean;
  productos_activos: number;
}
export interface EditorialAdminInput {
  nombre: string;
  slug: string;
  descripcion: string;
  logo_url: string | null;
  email_contacto: string | null;
  margen_mayorista_pct: number | null;
  marca_propia: boolean;
  activa: boolean;
  confirmar_con_productos_activos?: boolean;
}

// CU-30 A3: taxonomía pedagógica.
export interface NivelTaxonomia {
  id: string;
  nombre: string;
  habilitado_b2b: boolean;
  orden: number;
}
export interface TerminoTaxonomia {
  id: string;
  nombre: string;
  descripcion?: string | null;
  juegos_que_la_usan: number;
  perfiles_que_la_usan: number;
}
export type TipoTaxonomia = 'materias' | 'habilidades';

// CU-30 A4: paquetes base B2B.
export interface PaqueteBase {
  id: string;
  nombre: string;
  descripcion: string;
  nivel_id: string;
  nivel_nombre: string;
  precio_mensual: number;
  precio_anual: number;
  jornadas_incluidas: number;
  activo: boolean;
  items: { producto_id: string; producto_nombre: string; cantidad: number }[];
}
export interface PaqueteBaseInput {
  nombre: string;
  descripcion: string;
  nivel_id: string;
  precio_mensual: number;
  precio_anual: number;
  jornadas_incluidas: number;
  activo: boolean;
  items: { producto_id: string; cantidad: number }[];
}

/** Problemas que la UI del Backoffice distingue por `type`. */
export const PROBLEMA_EDITORIAL_CON_PRODUCTOS = 'urn:acalud:problema:editorial-con-productos';

export interface PaginaProductosAdmin {
  datos: ProductoAdminResumen[];
  paginacion: { pagina: number; tamanio: number; total: number };
}

// CU-19 A8 (F3, admin): una demo por producto. `configuracion_json` es un blob libre en el
// backend, pero solo tipo/formato/contenido_ref importan funcionalmente (ver lado de lectura
// pública en CU-06/CU-07) — el form solo pide esos 3 + la URL opcional de Unity WebGL.
export type TipoDemo = 'publica' | 'completa';
export type FormatoDemo = 'html5' | 'pdf' | 'video';

export interface DemoAdminDetalle {
  asignada: boolean;
  id: string | null;
  producto_id: string;
  configuracion_json: {
    tipo?: TipoDemo;
    formato?: FormatoDemo;
    contenido_ref?: string;
    unity_webgl_url?: string;
  } | null;
}

export interface DemoAdminInput {
  tipo: TipoDemo;
  formato: FormatoDemo;
  contenido_ref: string;
  url_unity_webgl: string | null;
}

// CU-19 A9 (F4, admin): ABM de recursos. A diferencia de productos, el listado YA trae todos
// los campos (no hace falta un GET de detalle aparte) y la baja es física, no lógica.
export type TipoRecurso = 'pdf' | 'link';

export interface RecursoAdmin {
  id: string;
  titulo: string;
  tipo: TipoRecurso;
  url: string;
  licenciado: boolean;
  producto_id: string | null;
}

export interface RecursoAdminInput {
  titulo: string;
  tipo: TipoRecurso;
  url: string;
  licenciado: boolean;
  producto_id: string | null;
}

// CU-20 (F5, admin): ABM de encuestas.
export type EstadoEncuestaAdmin = 'draft' | 'active' | 'closed';

export interface EncuestaAdminResumen {
  id: string;
  pregunta: string;
  estado: EstadoEncuestaAdmin;
  nivel_educativo_id: string | null;
  creada_en: string;
  /** Fecha de cierre (D5); null salvo estado 'closed'. */
  finalizada_en: string | null;
  total_votos: number;
}

export interface OpcionEncuestaAdmin {
  id: string;
  texto: string;
}

export interface EncuestaAdminDetalle {
  id: string;
  pregunta: string;
  estado: EstadoEncuestaAdmin;
  nivel_educativo_id: string | null;
  creada_en: string;
  /** Fecha de cierre (D5); null salvo estado 'closed'. */
  finalizada_en: string | null;
  opciones: OpcionEncuestaAdmin[];
}

export interface EncuestaAdminInput {
  pregunta: string;
  nivel_educativo_id: string | null;
  opciones: string[];
}

// CU-21 (F6, admin): revisar propuestas de juegos enviadas por docentes. Sin gap de backend acá
// — GET /admin/proposals/:id ya existe (a diferencia de F2/F3/F5).
export type EstadoPropuestaAdmin = 'pending' | 'reviewed' | 'approved' | 'rejected';

export interface PropuestaAdminResumen {
  id: string;
  titulo: string;
  autor: string;
  estado: EstadoPropuestaAdmin;
  creada_en: string;
}

export interface PropuestaAdminDetalle {
  id: string;
  titulo: string;
  descripcion: string;
  autor: { id: string; nombre: string; email: string };
  materia_id: string | null;
  nivel_educativo_id: string | null;
  estado: EstadoPropuestaAdmin;
  feedback_admin: string | null;
  creada_en: string;
  actualizada_en: string;
}

export interface FiltroPropuestasAdmin {
  status?: EstadoPropuestaAdmin | undefined;
  search?: string | undefined;
  order?: 'asc' | 'desc' | undefined;
}

/**
 * CU-10 A1 · Al iniciar sesión o registrarse, suma el carrito del navegador al de la cuenta. Es de
 * mejor esfuerzo: si falla, el carrito local se conserva y se vuelve a intentar en el próximo ingreso.
 */
export interface AjusteCarrito {
  producto_id: string;
  nombre: string | null;
  solicitado: number;
  aplicado: number;
  motivo: 'no_disponible' | 'stock';
}

async function fusionarCarritoLocal(): Promise<AjusteCarrito[]> {
  const lineas = leerCarritoLocal();
  if (lineas.length === 0) return [];
  try {
    const carrito = await pedir<CarritoView & { ajustes?: AjusteCarrito[] }>('POST', '/carrito/fusionar', { lineas });
    vaciarCarritoLocal();
    avisarCambioCarrito(carrito.cantidad_items);
    return carrito.ajustes ?? [];
  } catch {
    /* se conserva el carrito local */
    return [];
  }
}

export const api = {
  /**
   * CU-01 v2 · Crea la cuenta y deja la sesión abierta. Después suma el carrito del navegador al de
   * la cuenta (A4) y devuelve los ítems que hubo que descartar o recortar para avisar al usuario.
   */
  registro: async (d: {
    nombre_completo: string;
    email: string;
    contrasena: string;
    confirmar_contrasena: string;
    acepta_terminos: boolean;
    /** V90 · trampa anti-bot (siempre vacía) y milisegundos que el formulario estuvo en pantalla. */
    sitio_web?: string;
    ms_formulario?: number;
  }) => {
    const r = await pedir<{ token: string; mensaje: string }>('POST', '/auth/registro', d);
    guardarTokenSesion(r.token); // no-op en web; guarda el Bearer en la APK
    const ajustes = await fusionarCarritoLocal();
    return { mensaje: r.mensaje, ajustes };
  },
  /** CU-01 A5/A6 · Pide un correo de verificación nuevo (invalida el anterior). */
  reenviarVerificacion: () => pedir<{ mensaje: string; ya_verificada: boolean }>('POST', '/auth/verificacion/reenvio'),
  /**
   * CU-02 v2 · En la web la sesión viaja solo en la cookie HttpOnly: el token del cuerpo se ignora
   * (lo guarda únicamente la APK). Un admin no absorbe el carrito del navegador (RN-02.4): se descarta.
   */
  login: async (d: { email: string; contrasena: string }) => {
    const r = await pedir<{ token: string; capacidades_limitadas: boolean; contexto: ContextoCuenta }>('POST', '/auth/sesion', d);
    guardarTokenSesion(r.token); // no-op en web; guarda el Bearer en la APK
    if (r.contexto.es_admin) {
      vaciarCarritoLocal();
      avisarCambioCarrito(0);
    } else {
      recordarAjustes(await fusionarCarritoLocal());
    }
    return { capacidades_limitadas: r.capacidades_limitadas, contexto: r.contexto };
  },
  /** CU-02 A1 y selector de contexto. */
  contexto: () => pedir<ContextoCuenta>('GET', '/me/contexto'),
  verificar: async (token: string) => {
    const r = await pedir<{ token: string; capacidades_limitadas: boolean }>('POST', '/auth/verificacion', { token });
    guardarTokenSesion(r.token);
    await fusionarCarritoLocal();
    return r;
  },
  /** CU-04 fase 1. La respuesta es la misma exista o no el correo (RN-04.1). */
  recuperar: (email: string) => pedir<{ mensaje: string }>('POST', '/auth/recuperacion', { email }),
  /** CU-04 paso 9. Comprueba el enlace sin consumirlo; 410 si venció o ya se usó (A3). */
  validarEnlaceRecuperacion: (token: string) => pedir<{ valido: true }>('POST', '/auth/recuperacion/validar', { token }),
  /** CU-04 fase 2. Errores por campo en `problema.errores` (A4); 410 si el enlace ya no sirve (A3). */
  restablecer: (token: string, contrasena_nueva: string, confirmar_contrasena: string) =>
    pedir<{ mensaje: string }>('POST', '/auth/recuperacion/restablecer', { token, contrasena_nueva, confirmar_contrasena }),
  /**
   * CU-03 v2 · Cierra la sesión en el servidor y deja el dispositivo limpio pase lo que pase (A2/A5).
   * El carrito de la cuenta sigue en la base (RN-03.2); acá solo se borra la copia local (RN-03.1).
   * Devuelve cómo terminó el cierre para que la pantalla elija el aviso.
   */
  logout: async (): Promise<'cerrada' | 'ya_cerrada' | 'sin_confirmar'> => {
    let resultado: 'cerrada' | 'ya_cerrada' | 'sin_confirmar' = 'sin_confirmar';
    try {
      const r = await pedir<{ ya_cerrada: boolean }>('DELETE', '/auth/sesion');
      resultado = r.ya_cerrada ? 'ya_cerrada' : 'cerrada';
    } catch {
      /* sin red o servidor caído: igual se limpia lo local */
    }
    guardarTokenSesion(null);
    vaciarCarritoLocal(); // CU-10 RNF-02 / CU-03: nada del carrito queda en el dispositivo
    avisarCambioCarrito(0);
    return resultado;
  },
  me: () => pedir<PerfilPropio>('GET', '/me'),
  /** CU-06 paso 2: correo vigente y solicitud de cambio pendiente. 401 sin sesión (A1). */
  verCambioCorreo: () => pedir<CambioCorreoPendiente>('GET', '/me/cambio-correo'),
  /** CU-06 pasos 4 a 8. 422 con `errores` por campo; 401 con `errores[contrasena]` si la contraseña no es; 429 si bloqueó. */
  cambioCorreo: (d: { nuevo_email: string; confirmar_email: string; contrasena: string }) =>
    pedir<{ mensaje: string }>('POST', '/me/cambio-correo', d),
  reenviarCambioCorreo: () => pedir<{ mensaje: string }>('POST', '/me/cambio-correo/reenvio'),
  cancelarCambioCorreo: () => pedir<{ mensaje: string }>('DELETE', '/me/cambio-correo'),
  /** CU-06 pasos 10 a 12. 410 vencido o usado (A5); 409 si otra cuenta tomó el correo (A4). Cierra todas las sesiones. */
  confirmarCambioCorreo: (token: string) =>
    pedir<{ mensaje: string; email: string }>('POST', '/auth/cambio-correo/confirmar', { token }),
  /** CU-05 pasos 2 a 4. 401 si no hay sesión (A1). */
  verPerfilPedagogico: () => pedir<PerfilPedagogico>('GET', '/me/perfil'),
  /** CU-05 pasos 6 a 9. 422 con `errores` por campo si el nombre o una opción no valen (A4). */
  guardarPerfilPedagogico: async (d: { nombre_completo: string; niveles: string[]; materias: string[]; notify_offers: boolean }) => {
    const r = await pedir<PerfilPedagogico & { mensaje: string }>('PUT', '/me/perfil', d);
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENTO_PERFIL, { detail: r.nombre_completo }));
    return r;
  },
  // CU-07 (v2): catálogo curado.
  verFiltrosCatalogo: () => pedir<FiltrosCatalogo>('GET', '/catalogo/filtros'),
  listarJuegos: (f: FiltroCatalogo = {}) => {
    const cola = queryCatalogo(f);
    return pedir<ListadoJuegos>('GET', `/catalogo/juegos${cola ? `?${cola}` : ''}`);
  },
  verJuego: (id: string) => pedir<JuegoDetalle>('GET', `/catalogo/juegos/${encodeURIComponent(id)}`),
  verJuegosSimilares: (id: string) =>
    pedir<{ datos: JuegoResumen[] }>('GET', `/catalogo/juegos/${encodeURIComponent(id)}/similares`),
  verResenasJuego: (id: string, pagina = 1) =>
    pedir<{ datos: ResenaPublica[]; paginacion: { pagina: number; tamanio: number; total: number } }>(
      'GET',
      `/catalogo/juegos/${encodeURIComponent(id)}/resenas?pagina=${pagina}`,
    ),
  /** CU-15: qué puede hacer el usuario con este juego (401 si no hay sesión). */
  verFormularioResena: (juegoId: string) =>
    pedir<FormularioResena>('GET', `/catalogo/juegos/${encodeURIComponent(juegoId)}/mi-resena`),
  publicarResena: (juegoId: string, d: DatosResenaEnvio & { respaldo?: { tipo: 'b2c_order' } | { tipo: 'b2b_ludoteca'; institucion_id: string } }) =>
    pedir<{ id: string; numero: number; mensaje: string }>('POST', `/catalogo/juegos/${encodeURIComponent(juegoId)}/resenas`, d),
  editarMiResena: (juegoId: string, d: DatosResenaEnvio) =>
    pedir<{ mensaje: string; aval_retirado: boolean }>('PUT', `/catalogo/juegos/${encodeURIComponent(juegoId)}/mi-resena`, d),
  reportarResena: (id: string, motivo: MotivoReporte, detalle?: string) =>
    pedir<{ mensaje: string }>('POST', `/resenas/${id}/reportes`, detalle ? { motivo, detalle } : { motivo }),
  // CU-06: pública, sin sesión. CU-07: completa, requiere sesión (401 si no hay).
  probarDemoPublica: (juegoId: string) => pedir<ContenidoDemo>('GET', `/catalogo/juegos/${juegoId}/demo/publica`),
  probarDemoCompleta: (juegoId: string) => pedir<ContenidoDemo>('GET', `/catalogo/juegos/${juegoId}/demo/completa`),
  // CU-08 (recurso libre, sin sesión) / CU-09 (licenciado, requiere haberlo comprado).
  descargarRecurso: (recursoId: string) =>
    pedir<{ url_firmada: string; expira_en?: string }>('POST', `/catalogo/recursos/${recursoId}/descarga`),
  // CU-10 · carrito B2C de la cuenta (el institucional quedó oculto, V45).
  verCarrito: () => pedir<CarritoView>('GET', '/carrito'),
  agregarAlCarrito: (producto_id: string, cantidad: number) =>
    pedir<CarritoView>('POST', '/carrito/lineas', { producto_id, cantidad }),
  /** Fija la cantidad (no la suma); 0 quita la línea. */
  ponerLinea: (juegoId: string, cantidad: number) =>
    pedir<CarritoView>('PUT', `/carrito/lineas/${juegoId}`, { cantidad }),
  quitarLinea: (juegoId: string) => pedir<CarritoView>('DELETE', `/carrito/lineas/${juegoId}`),
  // CU-10 A1 · visitante sin sesión: el servidor cotiza el carrito del navegador sin guardarlo.
  cotizarCarrito: (lineas: { producto_id: string; cantidad: number }[], operacion?: OperacionCarrito) =>
    pedir<CarritoView>('POST', '/carrito/cotizar', operacion ? { lineas, operacion } : { lineas }),
  fusionarCarrito: (lineas: { producto_id: string; cantidad: number }[]) =>
    pedir<CarritoView>('POST', '/carrito/fusionar', { lineas }),
  // CU-11: cotización en tiempo real, sin autenticación (también la usa un usuario anónimo).
  calcularEnvio: (codigo_postal: string, items: { product_id: string; quantity: number }[]) =>
    pedir<{ opciones: OpcionEnvio[] }>('POST', '/shipping/calculate', { codigo_postal, items }),
  // CU-12 v2 · Finalizar compra B2C.
  mediosDePago: () =>
    pedir<{ mercado_pago: boolean; transferencia: DatosTransferenciaAcalud | null }>('GET', '/checkout/medios-de-pago'),
  iniciarCheckout: (d: {
    medio_pago: MedioPago;
    modalidad_envio: ModalidadEnvio;
    codigo_postal?: string;
    domicilio?: DomicilioEntrega;
    total_esperado: number;
  }) => pedir<CheckoutCreado>('POST', '/checkout', d),
  adjuntarComprobante: (pedidoId: string, archivo: File) =>
    subirMultipart<{ numero: string; comprobante_cargado: true }>(`/pedidos/${pedidoId}/comprobante`, 'comprobante', archivo),
  listarPedidos: (filtro?: FiltroPedidos) => {
    const qs = new URLSearchParams();
    if (filtro?.estado) qs.set('estado', filtro.estado);
    if (filtro?.desde) qs.set('desde', filtro.desde);
    if (filtro?.hasta) qs.set('hasta', filtro.hasta);
    if (filtro?.q) qs.set('q', filtro.q);
    if (filtro?.orden_por) qs.set('orden_por', filtro.orden_por);
    if (filtro?.orden_dir) qs.set('orden_dir', filtro.orden_dir);
    if (filtro?.pagina) qs.set('pagina', String(filtro.pagina));
    if (filtro?.limite) qs.set('limite', String(filtro.limite));
    const cola = qs.toString() ? `?${qs.toString()}` : '';
    return pedir<ResultadoPaginado<OrdenHistorial>>('GET', `/pedidos${cola}`);
  },
  verPedido: (id: string) => pedir<DetalleOrdenHistorial>('GET', `/pedidos/${id}`),
  /** CU-13 RNF-02: enlace firmado y temporal al comprobante propio. */
  verComprobantePedido: (id: string) => pedir<{ url: string; expira_en_segundos: number }>('GET', `/pedidos/${id}/comprobante`),
  /** CU-13 A4: el PDF llega como archivo (no JSON), así que no pasa por `pedir`. */
  descargarResumenPedido: async (id: string): Promise<Blob> => {
    const headers: Record<string, string> = {};
    const token = tokenActual();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${BASE}/api/v1/pedidos/${id}/resumen-pdf`, { credentials: 'include', headers });
    if (!res.ok) {
      let problema: ProblemDetails = {};
      try {
        problema = (await res.json()) as ProblemDetails;
      } catch {
        /* respuesta sin cuerpo */
      }
      throw new ApiError(res.status, problema);
    }
    return res.blob();
  },
  // CU-13: RNF-009, el código de tracking nunca va en la URL — se resuelve server-side por order_id.
  verSeguimiento: (id: string) => pedir<Seguimiento>('GET', `/pedidos/${id}/tracking`),
  // CU-08: directorio y perfil públicos (anónimo o logueado), solo lectura.
  listarEditoriales: (f: { q?: string | undefined; nivel?: string[] | undefined } = {}) => {
    const p = new URLSearchParams();
    if (f.q) p.set('q', f.q);
    for (const n of f.nivel ?? []) p.append('nivel', n);
    const qs = p.toString();
    return pedir<{ datos: EditorialResumen[] }>('GET', `/editoriales${qs ? `?${qs}` : ''}`).then((r) => r.datos);
  },
  verEditorial: (slug: string) => pedir<EditorialDetalle>('GET', `/editoriales/${encodeURIComponent(slug)}`),
  // CU-09: favoritos de juegos y editoriales; requiere sesión (A1).
  misFavoritos: () => pedir<FavoritoResumen[]>('GET', '/favorites'),
  guardarFavorito: (campo: 'producto_id' | 'editorial_id', id: string) =>
    pedir<{ id: string }>('POST', '/favorites', { [campo]: id }),
  quitarFavorito: (favoritoId: string) => pedir<void>('DELETE', `/favorites/${favoritoId}`),
  // CU-23/BC Institucional. `miInstitucion` es la única forma de recuperar institucion_id
  // fuera del instante de creación (registrarInstitucion lo devuelve una sola vez).
  miInstitucion: () => pedir<MiInstitucion>('GET', '/instituciones/mine'),
  registrarInstitucion: (d: RegistrarInstitucionInput) =>
    pedir<{ institucion_id: string }>('POST', '/instituciones', d),
  // CU-17 (v2) · Solicitar cotización B2B.
  opcionesCotizacion: (institucionId: string) =>
    pedir<OpcionesCotizacion>('GET', `/instituciones/${institucionId}/cotizaciones/opciones`),
  solicitarCotizacion: (institucionId: string, d: SolicitudCotizacionInput) =>
    pedir<{ cotizacion_id: string; numero: number }>('POST', `/instituciones/${institucionId}/cotizaciones`, d),
  // CU-21 (v2) · Plantel docente (lado del Encargado).
  verPlantel: (institucionId: string, filtro: { estado?: EstadoMiembro; q?: string } = {}) => {
    const qs = new URLSearchParams();
    if (filtro.estado) qs.set('estado', filtro.estado);
    if (filtro.q) qs.set('q', filtro.q);
    const sufijo = qs.toString() ? `?${qs.toString()}` : '';
    return pedir<{ miembros: MiembroPlantel[] }>('GET', `/instituciones/${institucionId}/plantel${sufijo}`);
  },
  invitarMiembro: (institucionId: string, d: { email: string; rol: RolMiembro; invitar_sin_cuenta?: boolean }) =>
    pedir<{ miembro: MiembroPlantel }>('POST', `/instituciones/${institucionId}/plantel/invitaciones`, d),
  reenviarInvitacion: (institucionId: string, miembroId: string) =>
    pedir<{ miembro: MiembroPlantel }>('POST', `/instituciones/${institucionId}/plantel/${miembroId}/reenvio`),
  revocarMiembro: (institucionId: string, miembroId: string) =>
    pedir<{ miembro: MiembroPlantel }>('POST', `/instituciones/${institucionId}/plantel/${miembroId}/revocacion`),
  cambiarRolMiembro: (institucionId: string, miembroId: string, rol: RolMiembro) =>
    pedir<{ miembro: MiembroPlantel }>('PATCH', `/instituciones/${institucionId}/plantel/${miembroId}`, { rol }),
  rehabilitarMiembro: (institucionId: string, miembroId: string, rol: RolMiembro) =>
    pedir<{ miembro: MiembroPlantel }>('POST', `/instituciones/${institucionId}/plantel/${miembroId}/rehabilitacion`, { rol }),
  // CU-21 (v2) A3 · Lado del docente invitado.
  misInvitaciones: () => pedir<{ invitaciones: InvitacionRecibida[] }>('GET', '/docentes/me/invitaciones'),
  aceptarInvitacion: (miembroId: string) =>
    pedir<{ institucion_id: string }>('POST', `/docentes/me/invitaciones/${miembroId}/aceptacion`),
  rechazarInvitacion: (miembroId: string) => pedir<void>('POST', `/docentes/me/invitaciones/${miembroId}/rechazo`),
  // CU-25: RN-004, solo el encargado (is_admin) ve el inventario — el backend responde 404 (no
  // 403) para cualquier otro caso, mismo criterio "ajeno = 404" del resto del proyecto.
  verInventario: (institucionId: string, filtro?: FiltroInventario) => {
    const qs = new URLSearchParams();
    if (filtro?.orden) qs.set('orden', filtro.orden);
    if (filtro?.direccion) qs.set('direccion', filtro.direccion);
    const cola = qs.toString() ? `?${qs.toString()}` : '';
    return pedir<InventarioInstitucional>('GET', `/instituciones/${institucionId}/inventario${cola}`);
  },
  verDetalleInventario: (institucionId: string, productoId: string) =>
    pedir<DetalleProductoInventario>('GET', `/instituciones/${institucionId}/inventario/${productoId}`),
  // CU-28: se usa acá solo para poblar el selector de docentes de CU-26 (D3) — el listado
  // completo con asignaciones (D4) trae más campos que esta unidad no necesita.
  listarDocentesInstitucion: (institucionId: string) =>
    pedir<ListadoDocentesInstitucion>('GET', `/instituciones/${institucionId}/docentes/asignaciones`),
  // CU-26: uno o más docentes por request; esta unidad manda de a un docente por vez (simplifica
  // la UI, el backend igual acepta batch si en el futuro se arma un formulario multi-línea).
  asignarLicencias: (
    institucionId: string,
    d: { producto_id: string; asignaciones: { docente_id: string; cantidad: number }[]; observaciones?: string | null },
  ) => pedir<LicenciasAsignadas>('POST', `/instituciones/${institucionId}/asignaciones`, d),
  // CU-27.
  revocarLicencia: (
    institucionId: string,
    d: { docente_id: string; producto_id: string; cantidad_a_revocar: number; observaciones?: string | null },
  ) => pedir<LicenciaRevocada>('POST', `/instituciones/${institucionId}/revocaciones`, d),
  // CU-28: listado completo (A6 filtro por producto, A7 búsqueda por nombre, A8 orden). No
  // soporta filtrar por estado de asignación — el backend no expone ese parámetro todavía.
  verDocentesAsignados: (institucionId: string, filtro?: FiltroDocentesAsignados) => {
    const qs = new URLSearchParams();
    if (filtro?.producto_id) qs.set('producto_id', filtro.producto_id);
    if (filtro?.buscar) qs.set('buscar', filtro.buscar);
    if (filtro?.orden) qs.set('orden', filtro.orden);
    if (filtro?.direccion) qs.set('direccion', filtro.direccion);
    const cola = qs.toString() ? `?${qs.toString()}` : '';
    return pedir<ListadoDocentesAsignados>('GET', `/instituciones/${institucionId}/docentes/asignaciones${cola}`);
  },
  // CU-28 A9: detalle de un docente, incluye asignaciones revocadas (RN-007/RN-008).
  verDetalleDocenteAsignado: (institucionId: string, docenteId: string) =>
    pedir<DetalleDocenteAsignaciones>('GET', `/instituciones/${institucionId}/docentes/asignaciones/${docenteId}`),
  // CU-29 paso 2/CU-30: juegos que el propio docente tiene asignados (lista vacía si no está
  // vinculado a ninguna institución — no es un error, RN de CU-29 A1).
  misJuegosAsignados: () => pedir<{ juegos: MiJuegoAsignado[] }>('GET', '/docentes/me/asignaciones'),
  // CU-27 (v2): historial propio en la escuela, con filtros, y detalle con la versión exacta del cuestionario.
  misSesiones: (institucionId: string, filtro: FiltroMisSesiones = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filtro)) if (v !== undefined && v !== '') qs.set(k, String(v));
    const cola = qs.toString() ? `?${qs.toString()}` : '';
    return pedir<MisSesiones>('GET', `/instituciones/${institucionId}/ludoteca/sesiones${cola}`);
  },
  // CU-19 (v2): solicitudes de mantenimiento, reposición y jornadas especiales.
  formularioSolicitud: (institucionId: string) => pedir<FormularioSolicitud>('GET', `/instituciones/${institucionId}/ludoteca/servicios/formulario`),
  solicitudesServicio: (institucionId: string) => pedir<{ solicitudes: SolicitudServicio[] }>('GET', `/instituciones/${institucionId}/ludoteca/servicios`),
  crearSolicitudServicio: (
    institucionId: string,
    d: { tipo: TipoSolicitud; ejemplar_id: string | null; severidad: 'incomplete' | 'damaged' | null; descripcion: string; fecha: string | null; confirmar_fuera_de_cupo: boolean },
  ) => pedir<{ numero: number }>('POST', `/instituciones/${institucionId}/ludoteca/servicios`, d),
  verCancelacion: (institucionId: string) => pedir<VistaCancelacion>('GET', `/instituciones/${institucionId}/suscripcion/cancelacion`),
  solicitarCancelacion: (institucionId: string, d: PedidoCancelacion) =>
    pedir<{ numero: number; ejemplares: number }>('POST', `/instituciones/${institucionId}/suscripcion/cancelacion`, d),
  cancelarAltaPendiente: (institucionId: string) => pedir<void>('POST', `/instituciones/${institucionId}/suscripcion/cancelacion-alta`),
  // CU-28 (v2): panel unificado del PI y respuestas de cualquier sesión de la escuela.
  dashboardPi: (institucionId: string, filtro: FiltroDashboardPi = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filtro)) if (v !== undefined && v !== '') qs.set(k, String(v));
    const cola = qs.toString() ? `?${qs.toString()}` : '';
    return pedir<DashboardPi>('GET', `/instituciones/${institucionId}/ludoteca/dashboard${cola}`);
  },
  sesionDashboard: (institucionId: string, sesionId: string) => pedir<DetalleMiSesion>('GET', `/instituciones/${institucionId}/ludoteca/dashboard/sesiones/${sesionId}`),
  detalleMiSesion: (institucionId: string, sesionId: string) => pedir<DetalleMiSesion>('GET', `/instituciones/${institucionId}/ludoteca/sesiones/${sesionId}`),
  // CU-29 (v2): descarga el PDF o Excel del Reporte del PI con los mismos filtros del panel (RN-28.2).
  // No pasa por `pedir` porque la respuesta es un archivo; misma auth (cookie web / Bearer APK).
  exportarReportePi: async (institucionId: string, filtro: FiltroDashboardPi, formato: 'pdf' | 'xlsx', observaciones: boolean): Promise<void> => {
    const headers: Record<string, string> = {};
    const token = tokenActual();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const qs = new URLSearchParams({ formato, observaciones: String(observaciones) });
    for (const [k, v] of Object.entries(filtro)) if (v !== undefined && v !== '' && !['orden', 'dir', 'pagina', 'limite'].includes(k)) qs.set(k, String(v));
    const res = await fetch(`${BASE}/api/v1/instituciones/${institucionId}/ludoteca/dashboard/exportar?${qs.toString()}`, { method: 'GET', credentials: 'include', headers });
    if (!res.ok) {
      let problema: ProblemDetails = {};
      try {
        problema = (await res.json()) as ProblemDetails;
      } catch {
        /* respuesta sin cuerpo */
      }
      throw new ApiError(res.status, problema);
    }
    const nombre = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `Acalud_Reporte_PI.${formato}`;
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  // Bloque E: catálogo público de niveles/materias (sin sesión).
  listarNiveles: () => pedir<NivelEducativo[]>('GET', '/levels'),
  listarMaterias: () => pedir<Materia[]>('GET', '/subjects'),
  // CU-16: listado público de encuestas (sin sesión). Bloque E: filtro opcional por nivel.
  listarEncuestas: (status?: EstadoEncuesta, levelId?: string) => {
    const qs = new URLSearchParams();
    if (status) qs.set('status', status);
    if (levelId) qs.set('level_id', levelId);
    const cola = qs.toString() ? `?${qs.toString()}` : '';
    return pedir<EncuestaResumen[]>('GET', `/polls${cola}`);
  },
  // CU-16: resultados de una encuesta puntual — funciona logueado o anónimo (OpcionalAuthGuard).
  verResultadosEncuesta: (pollId: string) => pedir<ResultadosEncuesta>('GET', `/polls/${pollId}/results`),
  // CU-14: votar, requiere sesión. Devuelve los resultados actualizados (mismo shape que arriba).
  votarEncuesta: (pollId: string, opcionId: string) =>
    pedir<ResultadosEncuesta>('POST', `/polls/${pollId}/responses`, { opcion_id: opcionId }),
  // CU-15: "mis propuestas" (requiere sesión, solo las propias).
  misPropuestas: () => pedir<MiPropuesta[]>('GET', '/proposals'),
  enviarPropuesta: (d: {
    titulo: string;
    descripcion: string;
    materia_id?: string | null;
    nivel_educativo_id?: string | null;
  }) => pedir<PropuestaCreada>('POST', '/proposals', d),
  // CU-19 A7 (admin): ABM de categorías.
  listarCategoriasAdmin: () => pedir<CategoriaAdmin[]>('GET', '/admin/categories'),
  crearCategoriaAdmin: (nombre: string) => pedir<CategoriaAdmin>('POST', '/admin/categories', { nombre }),
  actualizarCategoriaAdmin: (id: string, nombre: string) =>
    pedir<CategoriaAdmin>('PUT', `/admin/categories/${id}`, { nombre }),
  eliminarCategoriaAdmin: (id: string) => pedir<void>('DELETE', `/admin/categories/${id}`),
  // CU-19/CU-22 (admin): ABM de productos.
  listarProductosAdmin: (params?: {
    q?: string | undefined;
    editorial_id?: string | undefined;
    nivel_id?: string | undefined;
    estado?: 'activo' | 'inactivo' | undefined;
    pagina?: number | undefined;
    tamanio?: number | undefined;
  }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.editorial_id) qs.set('editorial_id', params.editorial_id);
    if (params?.nivel_id) qs.set('nivel_id', params.nivel_id);
    if (params?.estado) qs.set('estado', params.estado);
    if (params?.pagina) qs.set('pagina', String(params.pagina));
    if (params?.tamanio) qs.set('tamanio', String(params.tamanio));
    const cola = qs.toString() ? `?${qs.toString()}` : '';
    return pedir<PaginaProductosAdmin>('GET', `/admin/products${cola}`);
  },
  // CU-19 A1: detalle completo, para precargar el formulario de edición.
  verProductoAdmin: (id: string) => pedir<ProductoAdminDetalle>('GET', `/admin/products/${id}`),
  // CU-19 ("Imagen del producto: subida de archivo") — sube antes de guardar el form, igual que
  // antes se pegaba una URL a mano; el resultado se pone directo en imagen_url.
  subirImagenProducto: (archivo: File) =>
    subirMultipart<{ imagen_url: string }>('/admin/products/imagen', 'archivo', archivo),
  crearProductoAdmin: (d: ProductoAdminInput) => pedir<ProductoAdminDetalle>('POST', '/admin/products', d),
  actualizarProductoAdmin: (id: string, d: ProductoAdminInput) =>
    pedir<ProductoAdminDetalle>('PUT', `/admin/products/${id}`, d),
  // CU-19 A2: baja lógica (RNF-008) — nunca borra la fila.
  desactivarProductoAdmin: (id: string) => pedir<ProductoAdminDetalle>('DELETE', `/admin/products/${id}`),
  // F2: inverso de la baja lógica.
  reactivarProductoAdmin: (id: string) => pedir<ProductoAdminDetalle>('POST', `/admin/products/${id}/reactivar`),
  // CU-30 A2 · editoriales.
  listarEditorialesAdmin: (q?: string) =>
    pedir<{ editoriales: EditorialAdmin[] }>('GET', `/admin/editoriales${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  crearEditorialAdmin: (d: EditorialAdminInput) => pedir<{ editorial: EditorialAdmin }>('POST', '/admin/editoriales', d),
  actualizarEditorialAdmin: (id: string, d: EditorialAdminInput) =>
    pedir<{ editorial: EditorialAdmin }>('PUT', `/admin/editoriales/${id}`, d),
  // CU-30 A3 · taxonomía pedagógica.
  verTaxonomiaAdmin: () =>
    pedir<{ niveles: NivelTaxonomia[]; materias: TerminoTaxonomia[]; habilidades: TerminoTaxonomia[] }>('GET', '/admin/taxonomia'),
  crearTerminoTaxonomia: (tipo: TipoTaxonomia, d: { nombre: string; descripcion?: string | null }) =>
    pedir<{ termino: TerminoTaxonomia }>('POST', `/admin/taxonomia/${tipo}`, d),
  editarTerminoTaxonomia: (tipo: TipoTaxonomia, id: string, d: { nombre: string; descripcion?: string | null }) =>
    pedir<{ termino: TerminoTaxonomia }>('PUT', `/admin/taxonomia/${tipo}/${id}`, d),
  eliminarTerminoTaxonomia: (tipo: TipoTaxonomia, id: string) => pedir<void>('DELETE', `/admin/taxonomia/${tipo}/${id}`),
  // CU-30 A4 · paquetes base B2B.
  listarPaquetesAdmin: () => pedir<{ paquetes: PaqueteBase[] }>('GET', '/admin/paquetes'),
  crearPaqueteAdmin: (d: PaqueteBaseInput) => pedir<{ paquete: PaqueteBase }>('POST', '/admin/paquetes', d),
  actualizarPaqueteAdmin: (id: string, d: PaqueteBaseInput) => pedir<{ paquete: PaqueteBase }>('PUT', `/admin/paquetes/${id}`, d),
  // CU-23 (v2) · préstamos físicos.
  formularioPrestamo: (institucionId: string) => pedir<FormularioPrestamo>('GET', `/instituciones/${institucionId}/ludoteca/prestamos/formulario`),
  prestamos: (institucionId: string, estado: 'abiertos' | 'cerrados' = 'abiertos') =>
    pedir<{ prestamos: PrestamoAbierto[] }>('GET', `/instituciones/${institucionId}/ludoteca/prestamos?estado=${estado}`),
  // CU-26 (v2) · sesión áulica (Idempotency-Key: la misma clave en un reintento devuelve la misma sesión).
  formularioSesion: (institucionId: string) => pedir<FormularioSesion>('GET', `/instituciones/${institucionId}/ludoteca/sesiones/formulario`),
  guardarSesion: (institucionId: string, d: GuardarSesionInput, clave: string) =>
    pedir<{ sesion_id: string; version_actualizada: boolean; repetida: boolean }>('POST', `/instituciones/${institucionId}/ludoteca/sesiones`, d, { 'Idempotency-Key': clave }),
  // CU-25 (v2) · cuestionario del PI.
  cuestionarioPi: (institucionId: string) => pedir<CuestionarioPi>('GET', `/instituciones/${institucionId}/cuestionario-pi`),
  versionPi: (institucionId: string, plantillaId: string) =>
    pedir<VersionPi & { campos: CampoPi[] }>('GET', `/instituciones/${institucionId}/cuestionario-pi/versiones/${plantillaId}`),
  publicarVersionPi: (
    institucionId: string,
    d: { version_base: number | null; titulo: string; campos: CampoPi[]; declaracion_privacidad: boolean; solo_nucleo: boolean },
  ) => pedir<{ plantilla_id: string; version: number }>('POST', `/instituciones/${institucionId}/cuestionario-pi/versiones`, d),
  // CU-24 (v2) · devolución física.
  registrarDevolucion: (institucionId: string, prestamoId: string, d: { condicion: CondicionDevolucion; notas: string | null; recordar_sesion: boolean }) =>
    pedir<{ titulo: string; codigo: string; ejemplar_id: string; condicion: CondicionDevolucion; notas: string | null }>(
      'POST',
      `/instituciones/${institucionId}/ludoteca/prestamos/${prestamoId}/devolucion`,
      d,
    ),
  registrarPrestamo: (institucionId: string, d: { ejemplar_id: string; docente_miembro_id: string; curso: string; confirmar_incompleto?: boolean }) =>
    pedir<{ prestamo_id: string; titulo: string; codigo: string; docente: string; curso: string }>('POST', `/instituciones/${institucionId}/ludoteca/prestamos`, d),
  // CU-22 (v2) · catálogo de la ludoteca escolar.
  misMembresias: () => pedir<{ escuelas: { id: string; nombre: string; rol: 'encargado' | 'docente' }[] }>('GET', '/instituciones/mine/membresias'),
  catalogoLudoteca: (
    institucionId: string,
    f: {
      q?: string | undefined;
      nivel_id?: string | undefined;
      materia_id?: string | undefined;
      habilidad_id?: string | undefined;
      duracion_max?: number | undefined;
      jugadores?: number | undefined;
      solo_disponibles?: boolean;
    } = {},
  ) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '') qs.set(k, String(v));
    return pedir<CatalogoLudoteca>('GET', `/instituciones/${institucionId}/ludoteca/catalogo?${qs.toString()}`);
  },
  fichaLudoteca: (institucionId: string, productoId: string) =>
    pedir<FichaLudotecaVista>('GET', `/instituciones/${institucionId}/ludoteca/catalogo/${productoId}`),
  // CU-34 (v2) · suscripciones, tickets y acta de recupero.
  listarOrdenesAdmin: (f: FiltroOrdenesAdmin = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '') qs.set(k, String(v));
    return pedir<{ contadores: ContadoresOrdenes; datos: OrdenAdminFila[]; paginacion: { pagina: number; tamanio: number; total: number } }>('GET', `/admin/ordenes?${qs.toString()}`);
  },
  verOrdenAdmin: (id: string) => pedir<FichaOrdenAdmin>('GET', `/admin/ordenes/${id}`),
  comprobanteOrdenAdmin: (id: string) => pedir<{ url: string; expira_en_segundos: number }>('GET', `/admin/ordenes/${id}/comprobante`),
  avanzarOrdenAdmin: (id: string, accion: 'confirmar_pago' | 'preparar' | 'despachar' | 'entregar', tracking_code?: string) =>
    pedir<{ numero: string; estado: EstadoOrden; tracking_code: string | null }>('POST', `/admin/ordenes/${id}/transicion`, tracking_code === undefined ? { accion } : { accion, tracking_code }),
  cancelarOrdenAdmin: (id: string, motivo: string) => pedir<{ numero: string; estado: 'cancelled'; unidades_restituidas: number }>('POST', `/admin/ordenes/${id}/cancelacion`, { motivo }),
  corregirTrackingOrdenAdmin: (id: string, tracking_code: string, motivo: string) =>
    pedir<{ numero: string; tracking_code: string }>('POST', `/admin/ordenes/${id}/tracking`, { tracking_code, motivo }),
  // CU-36 (v2) · tablero comercial interno.
  verMetricasAdmin: (f: FiltroMetricas = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '') qs.set(k, String(v));
    return pedir<TableroMetricas>('GET', `/admin/metricas?${qs.toString()}`);
  },
  /** A4: la planilla llega como archivo (no JSON), así que no pasa por `pedir`. */
  exportarMetricasAdmin: async (f: FiltroMetricas, formato: 'xlsx' | 'csv'): Promise<void> => {
    const headers: Record<string, string> = {};
    const token = tokenActual();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const qs = new URLSearchParams({ formato });
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '') qs.set(k, String(v));
    const res = await fetch(`${BASE}/api/v1/admin/metricas/exportar?${qs.toString()}`, { method: 'GET', credentials: 'include', headers });
    if (!res.ok) {
      let problema: ProblemDetails = {};
      try {
        problema = (await res.json()) as ProblemDetails;
      } catch {
        /* respuesta sin cuerpo */
      }
      throw new ApiError(res.status, problema);
    }
    const nombre = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `Acalud_Metricas_Comerciales_${f.desde ?? ''}_a_${f.hasta ?? ''}.${formato}`;
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  // CU-35 (v2) · moderación de reseñas.
  listarResenasAdmin: (f: FiltroResenasAdmin = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '') qs.set(k, String(v));
    return pedir<{ contadores: ContadoresResenas; datos: ResenaAdminFila[]; paginacion: { pagina: number; tamanio: number; total: number }; atajos_motivo: string[] }>('GET', `/admin/resenas?${qs.toString()}`);
  },
  verResenaAdmin: (id: string) => pedir<FichaResenaAdmin>('GET', `/admin/resenas/${id}`),
  publicarResenaAdmin: (id: string, nota?: string) => pedir<{ numero: number; estado: 'published' }>('POST', `/admin/resenas/${id}/publicacion`, nota ? { nota } : {}),
  ocultarResenaAdmin: (id: string, motivo: string) => pedir<{ numero: number; estado: 'hidden' }>('POST', `/admin/resenas/${id}/ocultamiento`, { motivo }),
  cambiarAvalResenaAdmin: (id: string, otorgar: boolean) => pedir<{ numero: number; aval: boolean }>('POST', `/admin/resenas/${id}/aval`, { otorgar }),
  listarSuscripcionesAdmin: (f: { estado?: EstadoSuscripcion | undefined; institucion?: string | undefined; pagina?: number; tamanio?: number } = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '') qs.set(k, String(v));
    return pedir<{ datos: SuscripcionAdminFila[]; paginacion: { pagina: number; tamanio: number; total: number } }>('GET', `/admin/suscripciones?${qs.toString()}`);
  },
  verFichaSuscripcion: (id: string) => pedir<FichaSuscripcionAdmin>('GET', `/admin/suscripciones/${id}`),
  comprobanteSuscripcionAdmin: (id: string, pagoId: string) =>
    pedir<{ url: string; expira_en_segundos: number }>('GET', `/admin/suscripciones/${id}/pagos/${pagoId}/comprobante`),
  activarSuscripcion: (id: string, ejemplares: string[], inicio: string | null) =>
    pedir<{ numero_presupuesto: number; institucion: string; ejemplares: number; codigos: string[]; proximo_vencimiento: string }>(
      'POST',
      `/admin/suscripciones/${id}/activacion`,
      { ejemplares, inicio },
    ),
  rechazarPagoSuscripcion: (id: string, pagoId: string, motivo: string) => pedir<void>('POST', `/admin/suscripciones/${id}/pagos/${pagoId}/rechazo`, { motivo }),
  aprobarPagoRenovacion: (id: string, pagoId: string) =>
    pedir<{ proximo_vencimiento: string; reactivada: boolean }>('POST', `/admin/suscripciones/${id}/pagos/${pagoId}/aprobacion`, {}),
  pasarSuscripcionAMora: (id: string) => pedir<void>('POST', `/admin/suscripciones/${id}/mora`, {}),
  listarTicketsAdmin: (f: { tipo?: TipoTicket | undefined; estado?: EstadoTicket | undefined; pagina?: number; tamanio?: number } = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined) qs.set(k, String(v));
    return pedir<{ datos: TicketAdmin[]; paginacion: { pagina: number; tamanio: number; total: number } }>('GET', `/admin/tickets?${qs.toString()}`);
  },
  verTicketAdmin: (id: string) => pedir<TicketAdminDetalle>('GET', `/admin/tickets/${id}`),
  agendarTicket: (id: string, fecha: string) => pedir<void>('POST', `/admin/tickets/${id}/agenda`, { fecha }),
  iniciarTicket: (id: string) => pedir<void>('POST', `/admin/tickets/${id}/en-curso`, {}),
  resolverTicket: (id: string, estado: 'resolved' | 'closed', notas: string) => pedir<void>('POST', `/admin/tickets/${id}/resolucion`, { estado, notas }),
  retirarEjemplarTicket: (id: string) => pedir<{ codigo: string }>('POST', `/admin/tickets/${id}/retiro-ejemplar`, {}),
  reemplazarEjemplarTicket: (id: string, ejemplar_id: string) => pedir<{ codigo: string }>('POST', `/admin/tickets/${id}/reemplazo`, { ejemplar_id }),
  reingresarEjemplarTicket: (id: string) => pedir<{ codigo: string }>('POST', `/admin/tickets/${id}/reingreso`, {}),
  listarRecuperos: (f: { estado?: EstadoTicket | undefined; pagina?: number; tamanio?: number } = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined) qs.set(k, String(v));
    return pedir<{ datos: RecuperoFila[]; paginacion: { pagina: number; tamanio: number; total: number } }>('GET', `/admin/recuperos?${qs.toString()}`);
  },
  verRecupero: (id: string) => pedir<RecuperoDetalle>('GET', `/admin/recuperos/${id}`),
  coordinarRetiro: (id: string, fecha: string) => pedir<void>('POST', `/admin/recuperos/${id}/coordinacion`, { fecha }),
  verificarItemActa: (id: string, itemId: string, d: { condicion: 'intact' | 'incomplete' | 'damaged' | 'missing'; cargo: number; notas: string | null }) =>
    pedir<void>('POST', `/admin/recuperos/${id}/items/${itemId}`, d),
  cerrarSuscripcionConActa: (id: string) => pedir<{ ejemplares: number; cargo_total: number }>('POST', `/admin/recuperos/${id}/cierre`, {}),
  // CU-31 (v2) · inventario y compras a editoriales.
  listarComprasAdmin: (f: { editorial_id?: string | undefined; estado?: EstadoCompra | undefined; desde?: string | undefined; hasta?: string | undefined; pagina?: number; tamanio?: number } = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '') qs.set(k, String(v));
    return pedir<{ datos: CompraAdminFila[]; paginacion: { pagina: number; tamanio: number; total: number } }>('GET', `/admin/inventario/compras?${qs.toString()}`);
  },
  verCompraAdmin: (id: string) => pedir<CompraAdminDetalle>('GET', `/admin/inventario/compras/${id}`),
  registrarCompraAdmin: (d: CompraInput) =>
    pedir<{ compra_id: string; numero: number; recepcion: RecepcionLote | null }>('POST', '/admin/inventario/compras', d),
  recibirCompraAdmin: (id: string, distribucion?: { producto_id: string; retail: number; comodato: number }[]) =>
    pedir<RecepcionLote>('POST', `/admin/inventario/compras/${id}/recepcion`, distribucion ? { distribucion } : {}),
  cancelarCompraAdmin: (id: string, motivo: string) => pedir<{ numero: number }>('POST', `/admin/inventario/compras/${id}/cancelacion`, { motivo }),
  stockSegregado: (f: { q?: string | undefined; editorial_id?: string | undefined } = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) qs.set(k, v);
    return pedir<{ productos: StockSegregado[] }>('GET', `/admin/inventario/stock?${qs.toString()}`);
  },
  flotaAdmin: (f: { q?: string | undefined; condicion?: CondicionCopia | undefined; ubicacion?: UbicacionCopia | undefined; pagina?: number; tamanio?: number } = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '') qs.set(k, String(v));
    return pedir<{ datos: CopiaFlota[]; paginacion: { pagina: number; tamanio: number; total: number } }>('GET', `/admin/inventario/flota?${qs.toString()}`);
  },
  reasignarAComodato: (producto_id: string, cantidad: number) =>
    pedir<{ codigos: string[] }>('POST', '/admin/inventario/reasignaciones/a-comodato', { producto_id, cantidad }),
  reasignarARetail: (copiaId: string) => pedir<{ codigo: string }>('POST', `/admin/inventario/flota/${copiaId}/a-stock`, {}),
  darDeBajaEjemplar: (copiaId: string, motivo: string) => pedir<{ codigo: string }>('POST', `/admin/inventario/flota/${copiaId}/baja`, { motivo }),
  // CU-37 (v2) · suscripción, cotizaciones y pagos.
  misEscuelasEncargadas: () => pedir<{ escuelas: { id: string; nombre: string }[] }>('GET', '/instituciones/mine/encargado'),
  verLudoteca: (institucionId: string) => pedir<LudotecaInstitucional>('GET', `/instituciones/${institucionId}/ludoteca`),
  comprobantePagoSuscripcion: (institucionId: string, pagoId: string) =>
    pedir<{ url: string; expira_en_segundos: number }>('GET', `/instituciones/${institucionId}/suscripcion/pagos/${pagoId}/comprobante`),
  /** Pasos 6–9 / A5: campos y comprobante en UN envío. */
  informarPagoSuscripcion: async (
    institucionId: string,
    d: { metodo: 'transfer' | 'purchase_order'; comprobante: File; reemplaza_pago_id?: string | undefined },
  ): Promise<{ pago_id: string; periodo_inicio: string; periodo_fin: string }> => {
    const headers: Record<string, string> = {};
    const token = tokenActual();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const cuerpo = new FormData();
    cuerpo.append('metodo', d.metodo);
    if (d.reemplaza_pago_id) cuerpo.append('reemplaza_pago_id', d.reemplaza_pago_id);
    cuerpo.append('comprobante', d.comprobante);
    const res = await fetch(`${BASE}/api/v1/instituciones/${institucionId}/suscripcion/pagos`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: cuerpo,
    });
    if (!res.ok) {
      let problema: ProblemDetails = {};
      try {
        problema = (await res.json()) as ProblemDetails;
      } catch {
        /* respuesta sin cuerpo */
      }
      throw new ApiError(res.status, problema);
    }
    return (await res.json()) as { pago_id: string; periodo_inicio: string; periodo_fin: string };
  },
  // CU-18 (v2) · aprobar presupuesto y registrar pago (Encargado).
  presupuestosPorAprobar: (institucionId: string) =>
    pedir<{ presupuestos: PresupuestoPorAprobar[] }>('GET', `/instituciones/${institucionId}/cotizaciones/por-aprobar`),
  verPresupuestoEncargado: (institucionId: string, id: string) =>
    pedir<PresupuestoEncargado>('GET', `/instituciones/${institucionId}/cotizaciones/${id}`),
  rechazarPresupuestoEncargado: (institucionId: string, id: string, motivo: string | null) =>
    pedir<{ numero: number }>('POST', `/instituciones/${institucionId}/cotizaciones/${id}/rechazo`, { motivo }),
  iniciarPagoMercadoPagoB2B: (institucionId: string, id: string) =>
    pedir<{ url_pago: string }>('POST', `/instituciones/${institucionId}/cotizaciones/${id}/pago-mercado-pago`, { acepta_comodato: true }),
  /** Pasos 7–10: campos y comprobante en UN envío (atómico). Sin Content-Type a mano: lo arma el navegador. */
  aprobarPresupuesto: async (
    institucionId: string,
    id: string,
    d: { metodo: 'transfer' | 'purchase_order'; acepta_comodato: boolean; comprobante: File },
  ): Promise<{ suscripcion_id: string; numero: number }> => {
    const headers: Record<string, string> = {};
    const token = tokenActual();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const cuerpo = new FormData();
    cuerpo.append('metodo', d.metodo);
    cuerpo.append('acepta_comodato', String(d.acepta_comodato));
    cuerpo.append('comprobante', d.comprobante);
    const res = await fetch(`${BASE}/api/v1/instituciones/${institucionId}/cotizaciones/${id}/aprobacion`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: cuerpo,
    });
    if (!res.ok) {
      let problema: ProblemDetails = {};
      try {
        problema = (await res.json()) as ProblemDetails;
      } catch {
        /* respuesta sin cuerpo */
      }
      throw new ApiError(res.status, problema);
    }
    return (await res.json()) as { suscripcion_id: string; numero: number };
  },
  // CU-33 (v2) · bandeja y editor de presupuestos B2B.
  listarCotizacionesAdmin: (f: FiltroCotizacionesAdmin = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '') qs.set(k, String(v));
    const cola = qs.toString() ? `?${qs.toString()}` : '';
    return pedir<PaginaCotizacionesAdmin>('GET', `/admin/cotizaciones${cola}`);
  },
  verCotizacionAdmin: (id: string) => pedir<CotizacionAdminDetalle>('GET', `/admin/cotizaciones/${id}`),
  emitirPresupuesto: (id: string, d: PresupuestoInput) =>
    pedir<{ numero: number; institucion: string; valida_hasta: string; revision: boolean }>('POST', `/admin/cotizaciones/${id}/emision`, d),
  rechazarCotizacionAdmin: (id: string, motivo: string) =>
    pedir<{ numero: number }>('POST', `/admin/cotizaciones/${id}/rechazo`, { motivo }),
  duplicarCotizacionAdmin: (id: string) =>
    pedir<{ cotizacion_id: string; numero: number }>('POST', `/admin/cotizaciones/${id}/duplicado`),
  pdfCotizacionAdmin: (id: string) => pedir<EnlacePresupuestoPdf>('GET', `/admin/cotizaciones/${id}/pdf`),
  pdfCotizacionEncargado: (institucionId: string, id: string) =>
    pedir<EnlacePresupuestoPdf>('GET', `/instituciones/${institucionId}/cotizaciones/${id}/pdf`),
  /** Paso 6: el PDF borrador llega como archivo (no JSON), así que no pasa por `pedir`. */
  previsualizarPresupuesto: async (id: string, d: PresupuestoInput): Promise<Blob> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = tokenActual();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${BASE}/api/v1/admin/cotizaciones/${id}/previsualizacion`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(d),
    });
    if (!res.ok) {
      let problema: ProblemDetails = {};
      try {
        problema = (await res.json()) as ProblemDetails;
      } catch {
        /* respuesta sin cuerpo */
      }
      throw new ApiError(res.status, problema);
    }
    return res.blob();
  },
  // CU-19 A8 (admin): demo por producto — GET para precargar el form, PUT hace upsert.
  verDemoAdmin: (productoId: string) => pedir<DemoAdminDetalle>('GET', `/admin/products/${productoId}/demo`),
  asignarDemoAdmin: (productoId: string, d: DemoAdminInput) =>
    pedir<{ id: string; producto_id: string; configuracion_json: Record<string, unknown> }>(
      'PUT',
      `/admin/products/${productoId}/demo`,
      {
        configuracion_json: { tipo: d.tipo, formato: d.formato, contenido_ref: d.contenido_ref },
        url_unity_webgl: d.url_unity_webgl,
      },
    ),
  // CU-19 A9 (admin): ABM de recursos.
  listarRecursosAdmin: () => pedir<RecursoAdmin[]>('GET', '/admin/resources'),
  // CU-19 A9: solo para recursos tipo pdf — sube al bucket privado, el path resultante se pone
  // directo en el campo url (que ya se trataba como path interno, ver descargar-recurso.ts).
  subirPdfRecurso: (archivo: File) => subirMultipart<{ url: string }>('/admin/resources/pdf', 'archivo', archivo),
  crearRecursoAdmin: (d: RecursoAdminInput) => pedir<RecursoAdmin>('POST', '/admin/resources', d),
  actualizarRecursoAdmin: (id: string, d: RecursoAdminInput) =>
    pedir<RecursoAdmin>('PUT', `/admin/resources/${id}`, d),
  eliminarRecursoAdmin: (id: string) => pedir<void>('DELETE', `/admin/resources/${id}`),
  // CU-20 (admin): ABM de encuestas.
  listarEncuestasAdmin: () => pedir<EncuestaAdminResumen[]>('GET', '/admin/polls'),
  // CU-20 A2: detalle completo, para precargar el formulario de edición.
  verEncuestaAdmin: (id: string) => pedir<EncuestaAdminDetalle>('GET', `/admin/polls/${id}`),
  crearEncuestaAdmin: (d: EncuestaAdminInput) => pedir<EncuestaAdminDetalle>('POST', '/admin/polls', d),
  actualizarEncuestaAdmin: (id: string, d: EncuestaAdminInput) =>
    pedir<EncuestaAdminDetalle>('PUT', `/admin/polls/${id}`, d),
  // CU-20 A1: alterna draft↔active. 409 si la activa ya tiene votos (D4) o si está finalizada (D3).
  alternarEstadoEncuestaAdmin: (id: string) => pedir<EncuestaAdminDetalle>('PATCH', `/admin/polls/${id}/toggle`),
  // CU-20 A3: baja física con cascada a opciones y respuestas (RN-006).
  eliminarEncuestaAdmin: (id: string) => pedir<void>('DELETE', `/admin/polls/${id}`),
  // D2/D3: active → closed, definitivo (CU-20 A11 propuesto).
  finalizarEncuestaAdmin: (id: string) =>
    pedir<EncuestaAdminDetalle>('POST', `/admin/polls/${id}/finalizar`),
  // CU-21 (admin): revisar propuestas.
  listarPropuestasAdmin: (filtro?: FiltroPropuestasAdmin) => {
    const qs = new URLSearchParams();
    if (filtro?.status) qs.set('status', filtro.status);
    if (filtro?.search) qs.set('search', filtro.search);
    if (filtro?.order) qs.set('order', filtro.order);
    const cola = qs.toString() ? `?${qs.toString()}` : '';
    return pedir<PropuestaAdminResumen[]>('GET', `/admin/proposals${cola}`);
  },
  verPropuestaAdmin: (id: string) => pedir<PropuestaAdminDetalle>('GET', `/admin/proposals/${id}`),
  // CU-21 RN-008: no se puede volver a 'pending' desde 'approved'/'rejected' (409 si se intenta).
  revisarPropuestaAdmin: (id: string, d: { estado: EstadoPropuestaAdmin; feedback: string | null }) =>
    pedir<{ id: string; titulo: string; estado: EstadoPropuestaAdmin; feedback_admin: string | null; actualizada_en: string }>(
      'PUT',
      `/admin/proposals/${id}`,
      d,
    ),
};
