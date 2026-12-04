import {
  CompraNoEncontrada,
  CompraNoPendiente,
  diferenciaUnidades,
  DistribucionInvalida,
  EditorialNoDisponibleParaCompra,
  ProductoSinSkuParaComodato,
  ProductosFueraDeEditorial,
} from '../domain/errores';
import type { ReposCatalogoAdmin, UnidadDeTrabajoCatalogoAdmin } from '../domain/ports/catalogo-admin.uow';
import type {
  CompraDetalle,
  CompraFila,
  CopiaFila,
  FiltroCompras,
  FiltroFlota,
  ItemCompra,
  StockSegregado,
} from '../domain/ports/inventario-admin.repository';

/**
 * CU-31 pasos 1–3 · Tablero de inventario segregado (solo admin, paso 2 / A1 en el guard):
 * compras a editoriales, stock B2C vs. flota en comodato y búsqueda de ejemplares serializados.
 */
export class VerComprasAdmin {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}
  async ejecutar(f: FiltroCompras): Promise<{ filas: CompraFila[]; total: number }> {
    return this.uow.transaccion((repos) => repos.inventario.listarCompras(f));
  }
}

export class VerCompraAdmin {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}
  async ejecutar(id: string): Promise<CompraDetalle> {
    const c = await this.uow.transaccion((repos) => repos.inventario.detalleCompra(id));
    if (c === null) throw new CompraNoEncontrada();
    return c;
  }
}

export class VerStockSegregado {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}
  async ejecutar(f: { q: string | null; editorialId: string | null }): Promise<StockSegregado[]> {
    return this.uow.transaccion((repos) => repos.inventario.stockSegregado(f));
  }
}

export class VerFlota {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}
  async ejecutar(f: FiltroFlota): Promise<{ filas: CopiaFila[]; total: number }> {
    return this.uow.transaccion((repos) => repos.inventario.flota(f));
  }
}

export interface ResultadoRecepcion {
  numero: number;
  /** Paso 10: unidades sumadas al stock B2C y ejemplares generados para comodato. */
  unidadesB2C: number;
  ejemplares: number;
  codigos: string[];
}

/**
 * Paso 9 (y A2 al confirmar) · Recepción física, dentro de la transacción del llamador y con la
 * compra ya bloqueada: bloquea los juegos (RNF-03), suma qty_allocated_retail al stock B2C con su
 * movimiento de kardex, genera qty_allocated_comodato ejemplares serializados, marca la compra
 * received con el total recalculado y audita supplier_purchase_received con los códigos.
 */
async function recibir(repos: ReposCatalogoAdmin, compraId: string, numero: number, adminId: string): Promise<ResultadoRecepcion> {
  const items = await repos.inventario.itemsParaRecibir(compraId);
  const sinSku = items.filter((i) => i.comodato > 0 && !i.sku).map((i) => i.titulo);
  if (sinSku.length > 0) throw new ProductoSinSkuParaComodato(sinSku);

  await repos.inventario.bloquearProductos(items.map((i) => i.productoId));
  const codigos: string[] = [];
  for (const i of items) {
    if (i.retail > 0) await repos.inventario.sumarStock(i.productoId, i.retail, 'restock', `supplier_purchase:${compraId}`);
    if (i.comodato > 0) {
      codigos.push(...(await repos.inventario.generarCopias({ productoId: i.productoId, sku: i.sku!, itemId: i.itemId, cantidad: i.comodato })));
    }
  }
  await repos.inventario.marcarRecibida(compraId);
  const unidadesB2C = items.reduce((t, i) => t + i.retail, 0);
  await repos.auditoria.registrar({
    tipo: 'supplier_purchase_received',
    modulo: 'backoffice',
    sujetoTipo: 'supplier_purchases',
    sujetoId: compraId,
    actorId: adminId,
    datos: {
      numero,
      unidades_b2c: unidadesB2C,
      ejemplares: codigos.length,
      codigos_desde: codigos[0] ?? null,
      codigos_hasta: codigos[codigos.length - 1] ?? null,
    },
  });
  return { numero, unidadesB2C, ejemplares: codigos.length, codigos };
}

/**
 * CU-31 pasos 4–10 (+ A2 "Guardar como Pendiente", A4) · Alta de un lote de una editorial aliada
 * o de producción propia (RN-31.1). RN-10 y los juegos sin repetir los valida el esquema HTTP y
 * la base (CHECK/UNIQUE); acá: editorial activa y juegos de esa editorial. Con `recibirAhora`,
 * la recepción física ocurre en la misma transacción.
 */
export class RegistrarCompra {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}

  async ejecutar(input: {
    adminId: string;
    editorialId: string;
    factura: string | null;
    /** AAAA-MM-DD; null = hoy (paso 5). */
    fecha: string | null;
    notas: string | null;
    items: ItemCompra[];
    recibirAhora: boolean;
  }): Promise<{ compraId: string; numero: number; recepcion: ResultadoRecepcion | null }> {
    return this.uow.transaccion(async (repos) => {
      const ed = await repos.inventario.editorial(input.editorialId);
      if (ed === null || !ed.activa) throw new EditorialNoDisponibleParaCompra();
      const productos = await repos.inventario.productos(input.items.map((i) => i.productoId));
      const ajenos = productos.filter((p) => p.editorialId !== input.editorialId).map((p) => p.titulo);
      if (ajenos.length > 0 || productos.length !== input.items.length) throw new ProductosFueraDeEditorial(ajenos);

      const { id, numero } = await repos.inventario.crearCompra(input);
      await repos.inventario.guardarItems(id, input.items);
      if (input.recibirAhora) return { compraId: id, numero, recepcion: await recibir(repos, id, numero, input.adminId) };

      await repos.auditoria.registrar({
        tipo: 'supplier_purchase_ordered',
        modulo: 'backoffice',
        sujetoTipo: 'supplier_purchases',
        sujetoId: id,
        actorId: input.adminId,
        datos: { numero, editorial: ed.nombre, juegos: input.items.length, unidades: input.items.reduce((t, i) => t + i.cantidad, 0) },
      });
      return { compraId: id, numero, recepcion: null };
    });
  }
}

/**
 * CU-31 A2 · "Confirmar Recepción Física" de una compra pendiente, pudiendo ajustar antes la
 * distribución B2C/comodato de cada juego (misma cantidad total, RN-10).
 */
export class RecibirCompra {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}

  async ejecutar(input: {
    compraId: string;
    adminId: string;
    distribucion: { productoId: string; retail: number; comodato: number }[] | null;
  }): Promise<ResultadoRecepcion> {
    return this.uow.transaccion(async (repos) => {
      const c = await repos.inventario.bloquearCompra(input.compraId);
      if (c === null) throw new CompraNoEncontrada();
      if (c.estado !== 'ordered') throw new CompraNoPendiente(c.estado);

      if (input.distribucion !== null) {
        const actuales = new Map((await repos.inventario.itemsParaRecibir(input.compraId)).map((i) => [i.productoId, i]));
        if (input.distribucion.length !== actuales.size || input.distribucion.some((d) => !actuales.has(d.productoId))) {
          throw new DistribucionInvalida('La distribución tiene que incluir exactamente los juegos del lote.');
        }
        for (const d of input.distribucion) {
          const a = actuales.get(d.productoId)!;
          const total = a.retail + a.comodato;
          if (d.retail + d.comodato !== total) {
            const dif = total - (d.retail + d.comodato);
            throw new DistribucionInvalida(
              `${a.titulo}: la asignación suma ${d.retail + d.comodato} y la cantidad total es ${total} (${diferenciaUnidades(dif)}).`,
            );
          }
          await repos.inventario.ajustarDistribucion(input.compraId, d.productoId, d.retail, d.comodato);
        }
      }
      return recibir(repos, input.compraId, c.numero, input.adminId);
    });
  }
}

/** CU-31 A3 · ordered → cancelled con motivo (en la auditoría). Una recibida nunca se cancela (RN-31.2). */
export class CancelarCompra {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}

  async ejecutar(input: { compraId: string; adminId: string; motivo: string }): Promise<{ numero: number }> {
    return this.uow.transaccion(async (repos) => {
      const c = await repos.inventario.bloquearCompra(input.compraId);
      if (c === null) throw new CompraNoEncontrada();
      if (c.estado !== 'ordered') throw new CompraNoPendiente(c.estado);
      await repos.inventario.cancelar(input.compraId);
      await repos.auditoria.registrar({
        tipo: 'supplier_purchase_cancelled',
        modulo: 'backoffice',
        sujetoTipo: 'supplier_purchases',
        sujetoId: input.compraId,
        actorId: input.adminId,
        datos: { numero: c.numero, motivo: input.motivo },
      });
      return { numero: c.numero };
    });
  }
}
