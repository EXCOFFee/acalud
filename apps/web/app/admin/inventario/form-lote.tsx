'use client';

import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { Alerta, Boton, Campo, Selector } from '@/components/ui';
import { precioARS } from '@/components/site-nav';
import { api, ApiError, type EditorialAdmin, type ProductoAdminResumen, type RecepcionLote } from '@/lib/api';
import { hoyArgentina } from '@/lib/cotizaciones';

interface Linea {
  producto_id: string;
  cantidad: string;
  retail: string;
  comodato: string;
  costo: string;
}
const LINEA_VACIA: Linea = { producto_id: '', cantidad: '', retail: '', comodato: '0', costo: '' };
const n = (v: string): number => (v.trim() === '' ? NaN : Number(v));

/** "falta 1 unidad" / "sobran 3 unidades" (mismo texto que la API, A4). */
function diferencia(dif: number): string {
  const k = Math.abs(dif);
  const u = k === 1 ? 'unidad' : 'unidades';
  return dif > 0 ? `${k === 1 ? 'falta' : 'faltan'} ${k} ${u}` : `${k === 1 ? 'sobra' : 'sobran'} ${k} ${u}`;
}

/**
 * CU-31 pasos 4–8 (RNF-01) · Formulario de carga de lote con subtotales, total y unidades
 * restantes por asignar calculados en el momento. "Guardar como Pendiente" (A2) o "Confirmar
 * Recepción Física Ahora".
 */
export function FormularioLote({
  editoriales,
  onListo,
}: {
  editoriales: EditorialAdmin[];
  onListo: (r: { numero: number; recepcion: RecepcionLote | null }) => void;
}) {
  const [editorialId, setEditorialId] = useState('');
  const [factura, setFactura] = useState('');
  const [fecha, setFecha] = useState(hoyArgentina());
  const [notas, setNotas] = useState('');
  const [lineas, setLineas] = useState<Linea[]>([{ ...LINEA_VACIA }]);
  const [juegos, setJuegos] = useState<ProductoAdminResumen[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState<'pendiente' | 'recibir' | null>(null);

  // Paso 5: solo juegos de la editorial elegida (paso 8 lo revalida el servidor).
  useEffect(() => {
    setJuegos([]);
    if (!editorialId) return;
    void api
      .listarProductosAdmin({ editorial_id: editorialId, pagina: 1, tamanio: 100 })
      .then((r) => setJuegos(r.datos))
      .catch(() => setJuegos([]));
  }, [editorialId]);

  const total = useMemo(
    () => lineas.reduce((t, l) => (Number.isFinite(n(l.cantidad) * n(l.costo)) ? t + n(l.cantidad) * n(l.costo) : t), 0),
    [lineas],
  );

  const set = (i: number, campo: keyof Linea, valor: string): void =>
    setLineas((ls) =>
      ls.map((l, j) => {
        if (j !== i) return l;
        const nueva = { ...l, [campo]: valor };
        // Ayuda: al cargar la cantidad total, todo va a B2C hasta que se asigne comodato.
        if (campo === 'cantidad' && (l.retail === '' || n(l.retail) + n(l.comodato) === n(l.cantidad))) {
          nueva.retail = String(Math.max(0, (n(valor) || 0) - (n(l.comodato) || 0)));
        }
        return nueva;
      }),
    );

  function validar(): string | null {
    // Paso 7 / A4.
    if (!editorialId) return 'Elegí la editorial proveedora.';
    const conJuego = lineas.filter((l) => l.producto_id);
    if (conJuego.length === 0) return 'Agregá al menos un juego al lote.';
    if (new Set(conJuego.map((l) => l.producto_id)).size !== conJuego.length) return 'Un juego no puede repetirse en el mismo lote.';
    for (const [i, l] of lineas.entries()) {
      if (!l.producto_id) continue;
      const [c, r, k, u] = [n(l.cantidad), n(l.retail), n(l.comodato), n(l.costo)];
      if (!Number.isInteger(c) || c < 1) return `Línea ${i + 1}: la cantidad total debe ser un entero mayor a 0.`;
      if (!Number.isInteger(r) || r < 0 || !Number.isInteger(k) || k < 0) return `Línea ${i + 1}: las asignaciones deben ser enteros mayores o iguales a 0.`;
      if (r + k !== c) return `Línea ${i + 1}: la asignación suma ${r + k} y la cantidad total es ${c} (${diferencia(c - (r + k))}).`;
      if (!Number.isFinite(u) || u < 0) return `Línea ${i + 1}: ingresá un costo unitario mayor o igual a 0.`;
    }
    return null;
  }

  async function enviar(recibir: boolean, e?: FormEvent<HTMLFormElement>): Promise<void> {
    e?.preventDefault();
    const v = validar();
    if (v) {
      setError(v);
      return;
    }
    setError(null);
    setEnviando(recibir ? 'recibir' : 'pendiente');
    try {
      const r = await api.registrarCompraAdmin({
        editorial_id: editorialId,
        factura: factura.trim() || null,
        fecha: fecha || null,
        notas: notas.trim() || null,
        items: lineas
          .filter((l) => l.producto_id)
          .map((l) => ({ producto_id: l.producto_id, cantidad: n(l.cantidad), retail: n(l.retail), comodato: n(l.comodato), costo_unitario: n(l.costo) })),
        recibir_ahora: recibir,
      });
      onListo({ numero: r.numero, recepcion: r.recepcion });
    } catch (err) {
      setError(err instanceof ApiError ? (err.problema.detail ?? 'Revisá los datos del lote.') : 'No pudimos conectar. Intentá nuevamente.');
    } finally {
      setEnviando(null);
    }
  }

  const activas = editoriales.filter((ed) => ed.activa);

  return (
    <form noValidate onSubmit={(e) => void enviar(true, e)}>
      {error ? <Alerta tipo="error">{error}</Alerta> : null}
      <div className="grilla-campos">
        <Selector id="lote_editorial" name="editorial" etiqueta="Editorial proveedora *" value={editorialId} onChange={(e) => setEditorialId(e.target.value)}>
          <option value="">Elegí una editorial</option>
          {activas.map((ed) => (
            <option key={ed.id} value={ed.id}>
              {ed.nombre}
              {ed.marca_propia ? ' (producción propia)' : ''}
            </option>
          ))}
        </Selector>
        <Campo id="lote_factura" name="factura" etiqueta="Factura o remito" maxLength={80} autoComplete="off" spellCheck={false} value={factura} onChange={(e) => setFactura(e.target.value)} />
        <Campo id="lote_fecha" name="fecha" etiqueta="Fecha de compra" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      </div>
      <div className="campo">
        <label className="campo__label" htmlFor="lote_notas">
          Observaciones (opcional)
        </label>
        <textarea id="lote_notas" name="notas" className="campo__input" rows={2} maxLength={2000} value={notas} onChange={(e) => setNotas(e.target.value)} />
      </div>

      <fieldset className="grupo-opciones" disabled={!editorialId}>
        <legend style={{ fontSize: '1.1rem', fontWeight: 700 }}>Juegos del lote</legend>
        {!editorialId ? <p className="campo__ayuda">Elegí primero la editorial para ver sus juegos.</p> : null}
        {lineas.map((l, i) => {
          const restantes = (n(l.cantidad) || 0) - (n(l.retail) || 0) - (n(l.comodato) || 0);
          const subtotal = n(l.cantidad) * n(l.costo);
          return (
            <div key={i} className="linea-lote">
              <Selector id={`lote_juego_${i}`} etiqueta={`Juego ${i + 1}`} value={l.producto_id} onChange={(e) => set(i, 'producto_id', e.target.value)}>
                <option value="">Elegí un juego</option>
                {juegos.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.titulo}
                    {j.sku ? ` · ${j.sku}` : ''}
                  </option>
                ))}
              </Selector>
              <Campo id={`lote_cant_${i}`} etiqueta="Cantidad total" type="number" min={1} inputMode="numeric" value={l.cantidad} onChange={(e) => set(i, 'cantidad', e.target.value)} />
              <Campo id={`lote_retail_${i}`} etiqueta="Stock B2C" type="number" min={0} inputMode="numeric" value={l.retail} onChange={(e) => set(i, 'retail', e.target.value)} />
              <Campo id={`lote_comodato_${i}`} etiqueta="Comodato" type="number" min={0} inputMode="numeric" value={l.comodato} onChange={(e) => set(i, 'comodato', e.target.value)} />
              <Campo id={`lote_costo_${i}`} etiqueta="Costo unitario" type="number" min={0} step="0.01" inputMode="decimal" value={l.costo} onChange={(e) => set(i, 'costo', e.target.value)} />
              <div className="linea-lote__resumen">
                <span>Subtotal: {Number.isFinite(subtotal) ? precioARS(subtotal) : '—'}</span>
                <span className={restantes === 0 ? 'campo__ayuda' : 'campo__error'}>
                  {restantes === 0 ? 'Asignación completa' : `Por asignar: ${restantes}`}
                </span>
                <Boton variante="fantasma" aria-label={`Quitar juego ${i + 1}`} onClick={() => setLineas((ls) => (ls.length === 1 ? [{ ...LINEA_VACIA }] : ls.filter((_, j) => j !== i)))}>
                  Quitar
                </Boton>
              </div>
            </div>
          );
        })}
        <div>
          <Boton variante="fantasma" onClick={() => setLineas((ls) => [...ls, { ...LINEA_VACIA }])}>
            Agregar juego
          </Boton>
        </div>
      </fieldset>

      <p style={{ fontSize: '1.1rem', margin: '1rem 0' }}>
        Total del lote: <strong>{precioARS(total)}</strong>
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
        <Boton variante="primario" type="submit" cargando={enviando === 'recibir'} disabled={enviando !== null}>
          Confirmar Recepción Física Ahora
        </Boton>
        <Boton variante="fantasma" cargando={enviando === 'pendiente'} disabled={enviando !== null} onClick={() => void enviar(false)}>
          Guardar como Pendiente de Recepción
        </Boton>
      </div>
    </form>
  );
}
