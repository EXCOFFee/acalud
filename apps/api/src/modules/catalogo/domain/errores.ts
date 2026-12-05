import { ErrorDeDominio } from '../../../shared/errors/problem-details';

/** El juego no existe, no está publicado o fue eliminado (CU-006). → 404 (recurso ajeno = 404). */
export class JuegoNoEncontrado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Juego no encontrado');
  }
}

/** La demo solicitada (pública o completa) no existe para el juego (CU-006, CU-007). → 404. */
export class DemoNoEncontrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Demo no encontrada para el juego solicitado');
  }
}

/** El recurso solicitado no existe (CU-08, CU-09). → 404. */
export class RecursoNoEncontrado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Recurso no encontrado');
  }
}

/** El usuario no tiene permisos sobre el recurso licenciado (CU-09). → 403. */
export class RecursoNoAutorizado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No tiene permisos para descargar este recurso');
  }
}

/** CU-19 A1/A2: el producto administrado no existe. → 404. */
export class ProductoAdminNoEncontrado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Producto no encontrado');
  }
}

/** CU-19 p6: la categoría elegida no existe en `categories`. → 422. */
export class CategoriaInvalida extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('La categoría seleccionada no existe');
  }
}

/** CU-19 A7: la categoría administrada no existe. → 404. */
export class CategoriaAdminNoEncontrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Categoría no encontrada');
  }
}

/** CU-19 A7.5: ya existe una categoría con ese nombre. → 409. */
export class NombreCategoriaDuplicado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Ya existe una categoría con ese nombre');
  }
}

/** CU-19 A9: el recurso administrado no existe. → 404. */
export class RecursoAdminNoEncontrado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Recurso no encontrado');
  }
}

/** CU-19 A9.4: el producto relacionado (si se indica) no existe. → 422. */
export class ProductoRelacionadoInvalido extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('El producto relacionado seleccionado no existe');
  }
}

/** CU-19 A8/A9: el archivo subido no cumple el tipo o tamaño permitido. → 422. */
export class ArchivoInvalido extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(motivo: string) {
    super(motivo);
  }
}

/** CU-17 A3: la editorial no existe o no está activa (recurso ajeno = 404). → 404. */
export class EditorialNoEncontrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La editorial que buscás no está disponible');
  }
}

/** CU-18 A4: el producto/recurso/editorial a guardar no existe. → 404. */
export class ElementoFavoritoNoEncontrado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El elemento que intentás guardar no existe');
  }
}

/** CU-18 A2 / RN-001: el usuario ya tiene este elemento en favoritos. → 409. */
export class FavoritoDuplicado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Ya tenés este elemento en tus favoritos');
  }
}

/** CU-18 A7: el favorito no existe o no pertenece al usuario (recurso ajeno = 404). → 404. */
export class FavoritoNoEncontrado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Favorito no encontrado');
  }
}

/** CU-30 A2 / RN unicidad: ya existe una editorial con ese nombre. → 409. */
export class NombreEditorialDuplicado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Ya existe una editorial con ese nombre.');
  }
}

/** CU-30 A2: ya existe una editorial con ese slug (ruta pública /editoriales/[slug]). → 409. */
export class SlugEditorialDuplicado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Ya existe una editorial con ese slug web.');
  }
}

/**
 * CU-30 A2 "desactivación segura": la editorial todavía tiene títulos publicados. Se informa
 * cuántos y se pide confirmación (o desactivar antes sus productos). → 409.
 */
export class EditorialConProductosActivos extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly cantidad: number) {
    super(
      `La editorial tiene ${cantidad} juego(s) publicado(s). Confirmá la desactivación o desactivá primero sus productos.`,
    );
  }
}

/** CU-30 A3: ya existe una materia / habilidad blanda con ese nombre. → 409. */
export class NombreTaxonomiaDuplicado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Ya existe un término con ese nombre.');
  }
}

/** CU-30 A3: la materia / habilidad no existe. → 404. */
export class TerminoTaxonomiaNoEncontrado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No encontramos ese término de la taxonomía.');
  }
}

/** CU-30 A3: referenciada por juegos o perfiles docentes (ON DELETE RESTRICT); se informa cuáles. → 409. */
export class TerminoTaxonomiaEnUso extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(
    readonly juegos: string[],
    readonly perfiles: number,
  ) {
    const partes: string[] = [];
    if (juegos.length) partes.push(`juegos: ${juegos.join(', ')}`);
    if (perfiles) partes.push(`${perfiles} perfil(es) docente(s)`);
    super(`No se puede eliminar porque está en uso (${partes.join('; ')}).`);
  }
}

/** CU-30 paso 8: el SKU ya pertenece a otro producto (A6). → 409. */
export class SkuDuplicado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Ya existe otro juego con ese SKU.');
  }
}

/** CU-30 paso 8: la editorial no existe o no está activa ("vigencia de editorial_partner_id"). → 422. */
export class EditorialNoVigente extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('La editorial seleccionada no existe o no está activa.');
  }
}

/** CU-30 paso 8: algún nivel, materia o habilidad blanda no existe. → 422. */
export class TaxonomiaInexistente extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(que: string) {
    super(`Alguno de los ${que} seleccionados no existe.`);
  }
}

/** CU-30 A4: ya existe un paquete base con ese nombre. → 409. */
export class NombrePaqueteDuplicado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Ya existe un paquete base con ese nombre.');
  }
}

/** CU-30 A7 / RN-08: el nivel objetivo no está habilitado para B2B. → 422. */
export class NivelNoB2bParaPaquete extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('Los paquetes de ludoteca solo admiten niveles Inicial, Primaria o Secundaria.');
  }
}

/** CU-30 A4: algún juego de la composición no existe o no está activo. → 422. */
export class ProductoNoDisponibleEnPaquete extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('La composición incluye juegos inexistentes o inactivos.');
  }
}

/** CU-30 A4: el paquete no existe. → 404. */
export class PaqueteNoEncontrado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No encontramos ese paquete base.');
  }
}

/** CU-31: la compra no existe. → 404. */
export class CompraNoEncontrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La compra no existe.');
  }
}

/** CU-31 paso 8: editorial inexistente o inactiva. → 422. */
export class EditorialNoDisponibleParaCompra extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('Elegí una editorial activa.');
  }
}

/** CU-31 A4: juegos inexistentes o de otra editorial. → 422. */
export class ProductosFueraDeEditorial extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly titulos: string[]) {
    super(
      titulos.length
        ? `Estos juegos no son de la editorial elegida: ${titulos.join(', ')}.`
        : 'Algunos juegos del lote no existen. Revisá la carga.',
    );
  }
}

/**
 * CU-31 paso 9: el código patrimonial es ACA-[SKU]-[NNNN], así que un juego sin SKU no puede
 * recibir ejemplares en comodato. → 422.
 */
export class ProductoSinSkuParaComodato extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly titulos: string[]) {
    super(`Para generar los códigos de los ejemplares en comodato, cargá el SKU de: ${titulos.join(', ')}.`);
  }
}

/** CU-31 A2 / A3 / RN-31.2: la compra ya no está pendiente (recibida o cancelada). → 409. */
export class CompraNoPendiente extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly estado: string) {
    super(
      estado === 'received'
        ? 'La compra ya fue recibida: sus cantidades y costos no se pueden modificar ni cancelar.'
        : 'La compra está cancelada.',
    );
  }
}

/** CU-31 A2 / A4 (RN-10): la distribución ajustada no coincide con los juegos o cantidades del lote. → 422. */
export class DistribucionInvalida extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(mensaje: string) {
    super(mensaje);
  }
}

/** A4: "falta 1 unidad" / "sobran 3 unidades". */
export const diferenciaUnidades = (dif: number): string => {
  const n = Math.abs(dif);
  const unidades = n === 1 ? 'unidad' : 'unidades';
  return dif > 0 ? `${n === 1 ? 'falta' : 'faltan'} ${n} ${unidades}` : `${n === 1 ? 'sobra' : 'sobran'} ${n} ${unidades}`;
};

/** CU-31 A5: el juego o el ejemplar no existe. → 404. */
export class ElementoDeInventarioNoEncontrado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(que: 'juego' | 'ejemplar') {
    super(que === 'juego' ? 'El juego no existe.' : 'El ejemplar no existe.');
  }
}

/** CU-31 A5 / RN-31.4: la reasignación dejaría el stock B2C negativo. → 409. */
export class StockB2CInsuficiente extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly disponible: number) {
    super(`No alcanza el stock B2C: hay ${disponible} ${disponible === 1 ? 'unidad disponible' : 'unidades disponibles'}.`);
  }
}

/** CU-31 A5 / RN-31.3: el ejemplar no está en condiciones de moverse o darse de baja desde el depósito. → 409. */
export class EjemplarNoMovible extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(mensaje: string) {
    super(mensaje);
  }
}

/** CU-07 A6: rangos numéricos incoherentes en los filtros del catálogo. → 422 con `errores`. */
export class FiltroCatalogoInvalido extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly errores: { campo: string; mensaje: string }[]) {
    super(errores[0]?.mensaje ?? 'Filtros inválidos.');
  }
}
