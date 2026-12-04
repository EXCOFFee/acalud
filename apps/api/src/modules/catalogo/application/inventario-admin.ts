import { CompraNoEncontrada } from '../domain/errores';
import type { UnidadDeTrabajoCatalogoAdmin } from '../domain/ports/catalogo-admin.uow';
import type {
  CompraDetalle,
  CompraFila,
  CopiaFila,
  FiltroCompras,
  FiltroFlota,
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
