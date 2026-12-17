'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Alerta, Boton, Campo, Dialogo, EstadoCarga, EstadoError, Insignia, Paginacion, Selector, Tabla, type ColumnaTabla } from '@/components/ui';
import { api, ApiError, type CondicionCopia, type CopiaFlota, type StockSegregado, type UbicacionCopia } from '@/lib/api';
import { fechaCalendario } from '@/lib/cotizaciones';
import { ListadoEtiquetas } from './etiquetas';

const TAMANIO = 50;

const CONDICION: Record<CondicionCopia, { etiqueta: string; variante: 'ok' | 'marca' | 'off' | 'neutra' }> = {
  intact: { etiqueta: 'Intacto', variante: 'ok' },
  incomplete: { etiqueta: 'Incompleto', variante: 'marca' },
  damaged: { etiqueta: 'Dañado', variante: 'off' },
  retired: { etiqueta: 'De baja', variante: 'neutra' },
};
const UBICACION: Record<UbicacionCopia, string> = {
  warehouse: 'En depósito',
  assigned_to_school: 'Asignado a escuela',
  on_loan: 'Prestado en escuela',
  in_maintenance: 'En mantenimiento',
  pending_retrieval: 'Retiro pendiente',
  lost: 'Perdido',
  transferred_to_retail: 'Pasado al stock B2C',
};

/** CU-31 · Pestaña "Resumen de Stock Segregado" (paso 3) + A5 stock B2C → comodato. */
export function PestanaStock({ version }: { version: number }) {
  const [q, setQ] = useState('');
  const [aplicado, setAplicado] = useState('');
  const [filas, setFilas] = useState<StockSegregado[] | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [mover, setMover] = useState<StockSegregado | null>(null);
  const [cantidad, setCantidad] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<{ mensaje: string; codigos: string[] } | null>(null);

  const cargar = useCallback((): void => {
    setEstado('cargando');
    api
      .stockSegregado({ q: aplicado || undefined })
      .then((r) => {
        setFilas(r.productos);
        setEstado('ok');
      })
      .catch(() => setEstado('error'));
  }, [aplicado]);

  useEffect(() => cargar(), [cargar, version]);

  async function confirmar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!mover) return;
    const n = Number(cantidad);
    if (!Number.isInteger(n) || n < 1) {
      setError('Indicá cuántas unidades trasladar.');
      return;
    }
    if (n > mover.stock_b2c) {
      setError(`No alcanza el stock B2C: hay ${mover.stock_b2c} ${mover.stock_b2c === 1 ? 'unidad disponible' : 'unidades disponibles'}.`); // RN-31.4
      return;
    }
    try {
      const r = await api.reasignarAComodato(mover.producto_id, n);
      setHecho({ mensaje: `Se trasladaron ${n} unidades de ${mover.titulo} del stock B2C a la flota en comodato.`, codigos: r.codigos });
      setMover(null);
      cargar();
    } catch (err) {
      setError(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos trasladar las unidades.') : 'No pudimos conectar.');
    }
  }

  const columnas: ColumnaTabla<StockSegregado>[] = [
    { clave: 'titulo', encabezado: 'Juego', ajustar: true, render: (f) => `${f.titulo}${f.sku ? ` · ${f.sku}` : ''}` },
    { clave: 'editorial', encabezado: 'Editorial', ajustar: true, render: (f) => f.editorial ?? '—' },
    { clave: 'b2c', encabezado: 'Stock B2C', alinear: 'derecha', render: (f) => f.stock_b2c },
    { clave: 'deposito', encabezado: 'Comodato en depósito', alinear: 'derecha', render: (f) => f.en_deposito },
    { clave: 'escuelas', encabezado: 'En escuelas', alinear: 'derecha', render: (f) => f.en_escuelas },
    { clave: 'mant', encabezado: 'En mantenimiento', alinear: 'derecha', render: (f) => f.en_mantenimiento },
    { clave: 'retiro', encabezado: 'Retiro pendiente', alinear: 'derecha', render: (f) => f.retiro_pendiente },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (f) =>
        f.stock_b2c > 0 ? (
          <Boton
            variante="fantasma"
            aria-label={`Pasar unidades de ${f.titulo} a comodato`}
            onClick={() => {
              setError(null);
              setCantidad('1');
              setMover(f);
            }}
          >
            Pasar a comodato
          </Boton>
        ) : null,
    },
  ];

  return (
    <>
      {hecho ? (
        <Alerta tipo="ok">
          {hecho.mensaje}
          <ListadoEtiquetas codigos={hecho.codigos} />
        </Alerta>
      ) : null}
      <search>
        <form
          aria-label="Buscar juegos"
          onSubmit={(e) => {
            e.preventDefault();
            setAplicado(q.trim());
          }}
          style={{ display: 'flex', gap: '0.8rem', alignItems: 'flex-end', flexWrap: 'wrap' }}
        >
          <div style={{ flex: '1 1 16rem' }}>
            <Campo id="st_q" name="q" etiqueta="Buscar por título o SKU" type="search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div style={{ marginBottom: '1rem' }}>
            <Boton variante="fantasma" type="submit">
              Buscar
            </Boton>
          </div>
        </form>
      </search>
      {estado === 'cargando' ? <EstadoCarga>Cargando stock…</EstadoCarga> : null}
      {estado === 'error' ? <EstadoError titulo="No pudimos cargar el stock" /> : null}
      {estado === 'ok' && filas ? (
        filas.length === 0 ? (
          <Alerta tipo="aviso">No hay juegos activos que coincidan.</Alerta>
        ) : (
          <Tabla titulo="Stock comercial B2C y flota en comodato por juego" columnas={columnas} filas={filas} claveFila={(f) => f.producto_id} />
        )
      ) : null}

      <Dialogo abierto={mover !== null} onCerrar={() => setMover(null)} titulo="Pasar unidades a comodato">
        <form noValidate onSubmit={(e) => void confirmar(e)}>
          {error ? <Alerta tipo="error">{error}</Alerta> : null}
          <p style={{ marginTop: 0 }}>
            {mover?.titulo}: hay <strong>{mover?.stock_b2c}</strong> unidades en el stock B2C. Se descuentan de la venta y se suman a la flota como
            ejemplares numerados en depósito.
          </p>
          <Campo id="mover_cantidad" etiqueta="Unidades a trasladar" type="number" min={1} max={mover?.stock_b2c} inputMode="numeric" autoFocus value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
          <div className="dialogo__acciones">
            <Boton variante="fantasma" type="button" onClick={() => setMover(null)}>
              Cancelar
            </Boton>
            <Boton variante="primario" type="submit">
              Trasladar
            </Boton>
          </div>
        </form>
      </Dialogo>
    </>
  );
}

/** CU-31 · Pestaña "Flota Serializada" (paso 3) + A5 ejemplar → stock B2C y baja definitiva. */
export function PestanaFlota({ version, onCambioStock }: { version: number; onCambioStock: () => void }) {
  const [filtro, setFiltro] = useState({ q: '', condicion: '', ubicacion: '' });
  const [aplicado, setAplicado] = useState(filtro);
  const [pagina, setPagina] = useState(1);
  const [resultado, setResultado] = useState<{ datos: CopiaFlota[]; total: number } | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [accion, setAccion] = useState<{ tipo: 'a-stock' | 'baja'; copia: CopiaFlota } | null>(null);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);

  const cargar = useCallback((): void => {
    setEstado('cargando');
    api
      .flotaAdmin({
        q: aplicado.q.trim() || undefined,
        condicion: (aplicado.condicion || undefined) as CondicionCopia | undefined,
        ubicacion: (aplicado.ubicacion || undefined) as UbicacionCopia | undefined,
        pagina,
        tamanio: TAMANIO,
      })
      .then((r) => {
        setResultado({ datos: r.datos, total: r.paginacion.total });
        setEstado('ok');
      })
      .catch(() => setEstado('error'));
  }, [aplicado, pagina]);

  useEffect(() => cargar(), [cargar, version]);

  async function confirmar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!accion) return;
    if (accion.tipo === 'baja' && motivo.trim() === '') {
      setError('Ingresá el motivo de la baja.');
      return;
    }
    try {
      if (accion.tipo === 'a-stock') {
        await api.reasignarARetail(accion.copia.id);
        setHecho(`${accion.copia.codigo} volvió al stock B2C de ${accion.copia.titulo}.`);
        onCambioStock();
      } else {
        await api.darDeBajaEjemplar(accion.copia.id, motivo.trim());
        setHecho(`${accion.copia.codigo} quedó dado de baja.`);
      }
      setAccion(null);
      cargar();
    } catch (err) {
      setError(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos completar la operación.') : 'No pudimos conectar.');
    }
  }

  const abrir = (tipo: 'a-stock' | 'baja', copia: CopiaFlota): void => {
    setError(null);
    setMotivo('');
    setAccion({ tipo, copia });
  };

  const columnas: ColumnaTabla<CopiaFlota>[] = [
    { clave: 'codigo', encabezado: 'Código', render: (c) => <span translate="no">{c.codigo}</span> },
    { clave: 'titulo', encabezado: 'Juego', ajustar: true, render: (c) => c.titulo },
    { clave: 'condicion', encabezado: 'Conservación', render: (c) => <Insignia variante={CONDICION[c.condicion].variante}>{CONDICION[c.condicion].etiqueta}</Insignia> },
    { clave: 'ubicacion', encabezado: 'Ubicación', ajustar: true, render: (c) => (c.escuela ? `${UBICACION[c.ubicacion]} · ${c.escuela}` : UBICACION[c.ubicacion]) },
    { clave: 'alta', encabezado: 'Alta', render: (c) => fechaCalendario(c.adquirida_en) },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (c) => {
        // RN-31.3: lo asignado a una escuela no se toca desde acá.
        const enDeposito = c.escuela === null && (c.ubicacion === 'warehouse' || c.ubicacion === 'in_maintenance') && c.condicion !== 'retired';
        return (
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            {c.ubicacion === 'warehouse' && c.condicion === 'intact' && c.sin_prestamos && c.escuela === null ? (
              <Boton variante="fantasma" aria-label={`Pasar ${c.codigo} al stock B2C`} onClick={() => abrir('a-stock', c)}>
                Pasar a stock B2C
              </Boton>
            ) : null}
            {enDeposito ? (
              <Boton variante="peligro" aria-label={`Dar de baja ${c.codigo}`} onClick={() => abrir('baja', c)}>
                Dar de baja
              </Boton>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <>
      {hecho ? <Alerta tipo="ok">{hecho}</Alerta> : null}
      <search>
        <form
          aria-label="Buscar ejemplares"
          onSubmit={(e) => {
            e.preventDefault();
            setPagina(1);
            setAplicado({ ...filtro });
          }}
          style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem', alignItems: 'flex-end' }}
        >
          <div style={{ flex: '1 1 14rem' }}>
            <Campo id="fl_q" name="q" etiqueta="Código o título" type="search" autoComplete="off" spellCheck={false} value={filtro.q} onChange={(e) => setFiltro((f) => ({ ...f, q: e.target.value }))} />
          </div>
          <div style={{ flex: '0 1 11rem' }}>
            <Selector id="fl_cond" name="condicion" etiqueta="Conservación" value={filtro.condicion} onChange={(e) => setFiltro((f) => ({ ...f, condicion: e.target.value }))}>
              <option value="">Todas</option>
              {(Object.keys(CONDICION) as CondicionCopia[]).map((k) => (
                <option key={k} value={k}>
                  {CONDICION[k].etiqueta}
                </option>
              ))}
            </Selector>
          </div>
          <div style={{ flex: '0 1 13rem' }}>
            <Selector id="fl_ubic" name="ubicacion" etiqueta="Ubicación" value={filtro.ubicacion} onChange={(e) => setFiltro((f) => ({ ...f, ubicacion: e.target.value }))}>
              <option value="">Todas</option>
              {(Object.keys(UBICACION) as UbicacionCopia[]).map((k) => (
                <option key={k} value={k}>
                  {UBICACION[k]}
                </option>
              ))}
            </Selector>
          </div>
          <div style={{ marginBottom: '1rem' }}>
            <Boton variante="fantasma" type="submit">
              Buscar
            </Boton>
          </div>
        </form>
      </search>
      {estado === 'cargando' ? <EstadoCarga>Cargando ejemplares…</EstadoCarga> : null}
      {estado === 'error' ? <EstadoError titulo="No pudimos cargar la flota" /> : null}
      {estado === 'ok' && resultado ? (
        resultado.datos.length === 0 ? (
          <Alerta tipo="aviso">No hay ejemplares que coincidan.</Alerta>
        ) : (
          <>
            <Tabla titulo="Ejemplares serializados" columnas={columnas} filas={resultado.datos} claveFila={(c) => c.id} />
            <Paginacion pagina={pagina} tamanio={TAMANIO} total={resultado.total} onCambiar={setPagina} />
          </>
        )
      ) : null}

      <Dialogo
        abierto={accion !== null}
        onCerrar={() => setAccion(null)}
        titulo={accion?.tipo === 'baja' ? `Dar de baja ${accion.copia.codigo}` : `Pasar ${accion?.copia.codigo ?? ''} al stock B2C`}
      >
        <form noValidate onSubmit={(e) => void confirmar(e)}>
          {error ? <Alerta tipo="error">{error}</Alerta> : null}
          {accion?.tipo === 'baja' ? (
            <div className="campo">
              <label className="campo__label" htmlFor="baja_motivo">
                Motivo de la baja *
              </label>
              <textarea id="baja_motivo" className="campo__input" rows={2} maxLength={2000} autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} />
              <span className="campo__ayuda">Por ejemplo: daño irreparable. La baja es definitiva.</span>
            </div>
          ) : (
            <p style={{ marginTop: 0 }}>El ejemplar sale de la flota en comodato y suma una unidad al stock B2C de {accion?.copia.titulo}.</p>
          )}
          <div className="dialogo__acciones">
            <Boton variante="fantasma" type="button" autoFocus={accion?.tipo !== 'baja'} onClick={() => setAccion(null)}>
              Cancelar
            </Boton>
            <Boton variante={accion?.tipo === 'baja' ? 'peligro' : 'primario'} type="submit">
              {accion?.tipo === 'baja' ? 'Dar de baja' : 'Pasar a stock B2C'}
            </Boton>
          </div>
        </form>
      </Dialogo>
    </>
  );
}
