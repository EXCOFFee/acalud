'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, Dialogo, EstadoCarga, EstadoError, GrupoOpciones, Insignia, Selector, Tabla, useToast, type ColumnaTabla } from '@/components/ui';
import { precioARS, SiteNav } from '@/components/site-nav';
import { api, ApiError, type NivelTaxonomia, type PaqueteBase, type ProductoAdminResumen } from '@/lib/api';

interface Linea {
  producto_id: string;
  cantidad: string;
}

const FORM_VACIO = {
  nombre: '',
  descripcion: '',
  nivel_id: '',
  precio_mensual: '',
  precio_anual: '',
  jornadas_incluidas: '0',
  activo: true,
  items: [{ producto_id: '', cantidad: '1' }] as Linea[],
};
type FormState = typeof FORM_VACIO;

/** CU-30 (v2) A4 · Paquetes Base de Ludoteca B2B (tarifas orientativas, RN-17.1). */
export default function AdminPaquetesPage() {
  const router = useRouter();
  const { notificar } = useToast();
  const [esAdmin, setEsAdmin] = useState<boolean | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [paquetes, setPaquetes] = useState<PaqueteBase[]>([]);
  const [nivelesB2b, setNivelesB2b] = useState<NivelTaxonomia[]>([]);
  const [juegos, setJuegos] = useState<ProductoAdminResumen[]>([]);
  const [editando, setEditando] = useState<PaqueteBase | 'nuevo' | null>(null);
  const [form, setForm] = useState<FormState>(FORM_VACIO);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(() => {
    api
      .listarPaquetesAdmin()
      .then((r) => {
        setPaquetes(r.paquetes);
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/admin/paquetes');
        else setEstado('error');
      });
  }, [router]);

  useEffect(() => {
    api
      .me()
      .then((p) => {
        setEsAdmin(p.es_admin);
        if (!p.es_admin) return;
        cargar();
        // RN-08: los paquetes solo admiten niveles habilitados para B2B.
        void api.verTaxonomiaAdmin().then((t) => setNivelesB2b(t.niveles.filter((n) => n.habilitado_b2b)));
        void api.listarProductosAdmin({ estado: 'activo', tamanio: 100 }).then((r) => setJuegos(r.datos));
      })
      .catch(() => setEsAdmin(false));
  }, [cargar]);

  function abrir(p: PaqueteBase | 'nuevo'): void {
    setError(null);
    setEditando(p);
    setForm(
      p === 'nuevo'
        ? FORM_VACIO
        : {
            nombre: p.nombre,
            descripcion: p.descripcion,
            nivel_id: p.nivel_id,
            precio_mensual: String(p.precio_mensual),
            precio_anual: String(p.precio_anual),
            jornadas_incluidas: String(p.jornadas_incluidas),
            activo: p.activo,
            items: p.items.map((i) => ({ producto_id: i.producto_id, cantidad: String(i.cantidad) })),
          },
    );
  }

  function cambiarLinea(i: number, cambio: Partial<Linea>): void {
    setForm((f) => ({ ...f, items: f.items.map((l, j) => (j === i ? { ...l, ...cambio } : l)) }));
  }

  async function guardar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    const items = form.items.filter((l) => l.producto_id);
    if (!form.nombre.trim() || !form.descripcion.trim() || !form.nivel_id || form.precio_mensual === '' || form.precio_anual === '') {
      setError('Completá nombre, descripción, nivel y las dos tarifas orientativas.');
      return;
    }
    if (items.length === 0) {
      setError('Agregá al menos un juego a la composición del paquete.');
      return;
    }
    if (new Set(items.map((l) => l.producto_id)).size !== items.length) {
      setError('Un juego no puede repetirse en el paquete.');
      return;
    }
    const datos = {
      nombre: form.nombre.trim(),
      descripcion: form.descripcion.trim(),
      nivel_id: form.nivel_id,
      precio_mensual: Number(form.precio_mensual),
      precio_anual: Number(form.precio_anual),
      jornadas_incluidas: Number(form.jornadas_incluidas || 0),
      activo: form.activo,
      items: items.map((l) => ({ producto_id: l.producto_id, cantidad: Number(l.cantidad) })),
    };
    setGuardando(true);
    setError(null);
    try {
      if (editando === 'nuevo') await api.crearPaqueteAdmin(datos);
      else if (editando) await api.actualizarPaqueteAdmin(editando.id, datos);
      notificar(`Paquete '${datos.nombre}' guardado.`, 'ok');
      setEditando(null);
      cargar();
    } catch (err) {
      setError(err instanceof ApiError ? (err.problema.detail ?? 'Revisá los datos.') : 'No pudimos conectar.');
    } finally {
      setGuardando(false);
    }
  }

  const columnas: ColumnaTabla<PaqueteBase>[] = [
    { clave: 'nombre', encabezado: 'Paquete', ajustar: true, render: (p) => p.nombre },
    { clave: 'nivel', encabezado: 'Nivel', render: (p) => p.nivel_nombre },
    { clave: 'mensual', encabezado: 'Mensual (orient.)', alinear: 'derecha', render: (p) => precioARS(p.precio_mensual) },
    { clave: 'anual', encabezado: 'Anual (orient.)', alinear: 'derecha', render: (p) => precioARS(p.precio_anual) },
    { clave: 'jornadas', encabezado: 'Jornadas', alinear: 'derecha', render: (p) => p.jornadas_incluidas },
    { clave: 'juegos', encabezado: 'Juegos', ajustar: true, render: (p) => p.items.map((i) => `${i.producto_nombre} ×${i.cantidad}`).join(', ') },
    { clave: 'estado', encabezado: 'Estado', render: (p) => <Insignia variante={p.activo ? 'ok' : 'off'}>{p.activo ? 'Activo' : 'Inactivo'}</Insignia> },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (p) => (
        <Boton variante="fantasma" onClick={() => abrir(p)}>
          Editar
        </Boton>
      ),
    },
  ];

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Gestión de catálogo</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Paquetes base de ludoteca</h1>
        {esAdmin === false ? <Alerta tipo="aviso">No tenés permisos de administrador para acceder a esta sección.</Alerta> : null}
        {esAdmin ? (
          <>
            <p className="campo__ayuda" style={{ marginBottom: '1rem' }}>
              Las tarifas son orientativas: el importe definitivo se fija en cada presupuesto formal.
            </p>
            <div style={{ marginBottom: '1rem' }}>
              <Boton variante="primario" onClick={() => abrir('nuevo')}>
                Nuevo Paquete
              </Boton>
            </div>
            {estado === 'cargando' ? <EstadoCarga>Cargando paquetes…</EstadoCarga> : null}
            {estado === 'error' ? <EstadoError titulo="No pudimos cargar los paquetes" /> : null}
            {estado === 'ok' ? (
              paquetes.length === 0 ? (
                <Alerta tipo="aviso">Todavía no hay paquetes base.</Alerta>
              ) : (
                <Tabla titulo="Paquetes base de ludoteca" columnas={columnas} filas={paquetes} claveFila={(p) => p.id} />
              )
            ) : null}
          </>
        ) : null}

        <Dialogo abierto={editando !== null} onCerrar={() => setEditando(null)} titulo={editando === 'nuevo' ? 'Nuevo Paquete' : 'Editar Paquete'} ancho="ancho">
          <form noValidate onSubmit={(e) => void guardar(e)}>
            {error ? <Alerta tipo="error">{error}</Alerta> : null}
            <Campo id="nombre_paquete" etiqueta="Nombre *" required value={form.nombre} onChange={(e) => setForm((f) => ({ ...f, nombre: e.target.value }))} />
            <Campo id="descripcion_paquete" etiqueta="Descripción *" required value={form.descripcion} onChange={(e) => setForm((f) => ({ ...f, descripcion: e.target.value }))} />
            <Selector id="nivel_paquete" etiqueta="Nivel objetivo *" required value={form.nivel_id} onChange={(e) => setForm((f) => ({ ...f, nivel_id: e.target.value }))}>
              <option value="">Elegí un nivel</option>
              {nivelesB2b.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.nombre}
                </option>
              ))}
            </Selector>
            <div className="grilla-campos">
              <Campo id="mensual" etiqueta="Tarifa mensual orientativa *" type="number" min={0} step="0.01" inputMode="decimal" value={form.precio_mensual} onChange={(e) => setForm((f) => ({ ...f, precio_mensual: e.target.value }))} />
              <Campo id="anual" etiqueta="Tarifa anual orientativa *" type="number" min={0} step="0.01" inputMode="decimal" value={form.precio_anual} onChange={(e) => setForm((f) => ({ ...f, precio_anual: e.target.value }))} />
              <Campo id="jornadas" etiqueta="Jornadas especiales incluidas" type="number" min={0} inputMode="numeric" value={form.jornadas_incluidas} onChange={(e) => setForm((f) => ({ ...f, jornadas_incluidas: e.target.value }))} />
            </div>

            <fieldset className="grupo-opciones">
              <legend className="grupo-opciones__leyenda">Composición de juegos *</legend>
              {form.items.map((l, i) => (
                <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 7rem auto', gap: '0.6rem', alignItems: 'end' }}>
                  <Selector id={`juego_${i}`} etiqueta={`Juego ${i + 1}`} value={l.producto_id} onChange={(e) => cambiarLinea(i, { producto_id: e.target.value })}>
                    <option value="">Elegí un juego</option>
                    {juegos.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.titulo}
                        {j.sku ? ` (${j.sku})` : ''}
                      </option>
                    ))}
                  </Selector>
                  <Campo id={`cantidad_${i}`} etiqueta="Cantidad" type="number" min={1} inputMode="numeric" value={l.cantidad} onChange={(e) => cambiarLinea(i, { cantidad: e.target.value })} />
                  <div style={{ marginBottom: '1rem' }}>
                    <Boton
                      variante="fantasma"
                      aria-label={`Quitar juego ${i + 1}`}
                      onClick={() => setForm((f) => ({ ...f, items: f.items.filter((_, j) => j !== i) }))}
                    >
                      Quitar
                    </Boton>
                  </div>
                </div>
              ))}
              <div>
                <Boton variante="fantasma" onClick={() => setForm((f) => ({ ...f, items: [...f.items, { producto_id: '', cantidad: '1' }] }))}>
                  Agregar juego
                </Boton>
              </div>
            </fieldset>

            <GrupoOpciones
              id="activo_paquete"
              leyenda="Estado"
              tipo="radio"
              opciones={[
                { valor: 'si', etiqueta: 'Activo' },
                { valor: 'no', etiqueta: 'Inactivo' },
              ]}
              valores={[form.activo ? 'si' : 'no']}
              onChange={(v) => setForm((f) => ({ ...f, activo: v[0] === 'si' }))}
            />
            <Boton variante="primario" bloque cargando={guardando} type="submit">
              Guardar Paquete
            </Boton>
          </form>
        </Dialogo>
      </main>
    </>
  );
}
