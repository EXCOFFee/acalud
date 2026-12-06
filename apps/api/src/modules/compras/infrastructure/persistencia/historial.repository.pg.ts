import type { Pool, PoolClient } from 'pg';
import type { EstadoPedido, MedioPago, ModalidadEnvio } from '../../domain/pedido';
import type {
  DetalleOrdenHistorial,
  FiltroHistorial,
  HistorialRepository,
  LineaDetalleHistorial,
  OrdenHistorial,
  ResultadoPaginado,
} from '../../domain/ports/historial.repository';

type Ejecutor = Pool | PoolClient;

const ZONA = 'America/Argentina/Buenos_Aires';
/** RN-06: estados que habilitan la reseña verificada. */
const ESTADOS_RESENABLES = ['paid', 'preparing', 'shipped', 'delivered'];

/** Escapa `%`, `_` y `\` para que el texto buscado se tome literal dentro de un ILIKE. */
const literalLike = (texto: string): string => texto.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * CU-13 · Historial de compras. RN-13.1: toda consulta filtra por `user_id` en el servidor.
 * RN-13.2: solo órdenes B2C. RN-13.3: importes siempre desde las columnas congeladas.
 */
export class HistorialRepositoryPg implements HistorialRepository {
  constructor(private readonly db: Ejecutor) {}

  async listar(usuarioId: string, filtro: FiltroHistorial): Promise<ResultadoPaginado<OrdenHistorial>> {
    const pagina = filtro.pagina && filtro.pagina > 0 ? filtro.pagina : 1;
    const limite = filtro.limite && filtro.limite > 0 ? filtro.limite : 20;

    const valores: unknown[] = [usuarioId];
    const condiciones = [`o.user_id = $1`, `o.order_type = 'b2c'::order_type`];
    const agregar = (sql: (n: number) => string, valor: unknown): void => {
      valores.push(valor);
      condiciones.push(sql(valores.length));
    };

    if (filtro.estado) agregar((n) => `o.status = $${n}::order_status`, filtro.estado);
    // Días argentinos, ambos extremos inclusivos.
    if (filtro.desde) agregar((n) => `o.created_at >= ($${n}::date)::timestamp AT TIME ZONE '${ZONA}'`, filtro.desde);
    if (filtro.hasta) agregar((n) => `o.created_at < (($${n}::date) + 1)::timestamp AT TIME ZONE '${ZONA}'`, filtro.hasta);
    const q = filtro.q?.trim().replace(/^#/, '');
    if (q) {
      agregar(
        (n) =>
          `(o.order_number ILIKE $${n} OR EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.product_name_snapshot ILIKE $${n}))`,
        `%${literalLike(q)}%`,
      );
    }
    const donde = `WHERE ${condiciones.join(' AND ')}`;

    const columna = filtro.orden_por === 'total_amount' ? 'o.total_amount' : 'o.created_at';
    const sentido = filtro.orden_dir === 'asc' ? 'ASC' : 'DESC';

    const conteo = await this.db.query<{ total: number }>(`SELECT COUNT(*)::int AS total FROM orders o ${donde}`, valores);
    const totalItems = conteo.rows[0]?.total ?? 0;

    const filas = await this.db.query<OrdenHistorial>(
      `SELECT o.id, o.order_number AS numero, o.created_at AS fecha, o.total_amount::float8 AS total,
              o.status AS estado, o.tracking_code, o.payment_method AS medio_pago,
              (o.transfer_receipt_url IS NOT NULL) AS comprobante_cargado,
              COALESCE((SELECT sum(i.quantity) FROM order_items i WHERE i.order_id = o.id), 0)::int AS cantidad_productos
         FROM orders o
         ${donde}
        ORDER BY ${columna} ${sentido}, o.id
        LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
      [...valores, limite, (pagina - 1) * limite],
    );

    return {
      items: filas.rows,
      total_items: totalItems,
      total_paginas: Math.ceil(totalItems / limite),
      pagina_actual: pagina,
    };
  }

  async detalle(usuarioId: string, ordenId: string): Promise<DetalleOrdenHistorial | null> {
    const r = await this.db.query<{
      id: string;
      numero: string;
      fecha: Date;
      estado: EstadoPedido;
      subtotal: number;
      descuento_total: number;
      envio_costo: number;
      total: number;
      shipping_street: string | null;
      shipping_number: string | null;
      shipping_city: string | null;
      shipping_province: string | null;
      shipping_postal_code: string | null;
      tracking_code: string | null;
      medio_pago: MedioPago;
      modalidad_envio: ModalidadEnvio;
      comprobante_cargado: boolean;
    }>(
      `SELECT o.id, o.order_number AS numero, o.created_at AS fecha, o.status AS estado,
              o.subtotal::float8 AS subtotal, o.discount_total::float8 AS descuento_total,
              o.shipping_cost::float8 AS envio_costo, o.total_amount::float8 AS total,
              o.shipping_street, o.shipping_number, o.shipping_city, o.shipping_province, o.shipping_postal_code,
              o.tracking_code, o.payment_method AS medio_pago, o.shipping_method AS modalidad_envio,
              (o.transfer_receipt_url IS NOT NULL) AS comprobante_cargado
         FROM orders o
        WHERE o.id = $1 AND o.user_id = $2 AND o.order_type = 'b2c'::order_type`,
      [ordenId, usuarioId],
    );
    const o = r.rows[0];
    if (o === undefined) return null;

    const lineas = await this.db.query<LineaDetalleHistorial>(
      `SELECT i.product_id AS juego_id, i.product_name_snapshot AS nombre, p.image_url AS imagen_url,
              e.name AS editorial, i.quantity AS cantidad, i.unit_price::float8 AS precio_unitario,
              i.discount_applied::float8 AS descuento_pct, (i.quantity * i.unit_price)::float8 AS subtotal,
              p.is_active AS disponible,
              ($3::boolean AND NOT EXISTS (
                 SELECT 1 FROM reviews rv WHERE rv.user_id = $2 AND rv.product_id = i.product_id
              )) AS puede_resenar
         FROM order_items i
         JOIN products p ON p.id = i.product_id
         LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id
        WHERE i.order_id = $1
        ORDER BY i.id`,
      [ordenId, usuarioId, ESTADOS_RESENABLES.includes(o.estado)],
    );

    return {
      id: o.id,
      numero: o.numero,
      fecha: o.fecha,
      estado: o.estado,
      subtotal: o.subtotal,
      descuento_total: o.descuento_total,
      envio_costo: o.envio_costo,
      total: o.total,
      tracking_code: o.tracking_code,
      medio_pago: o.medio_pago,
      modalidad_envio: o.modalidad_envio,
      comprobante_cargado: o.comprobante_cargado,
      domicilio: {
        calle: o.shipping_street,
        numero: o.shipping_number,
        localidad: o.shipping_city,
        provincia: o.shipping_province,
        codigo_postal: o.shipping_postal_code,
      },
      lineas: lineas.rows,
    };
  }

  async rutaComprobante(usuarioId: string, ordenId: string): Promise<string | null> {
    const r = await this.db.query<{ ruta: string | null }>(
      `SELECT transfer_receipt_url AS ruta FROM orders WHERE id = $1 AND user_id = $2 AND order_type = 'b2c'::order_type`,
      [ordenId, usuarioId],
    );
    return r.rows[0]?.ruta ?? null;
  }
}
