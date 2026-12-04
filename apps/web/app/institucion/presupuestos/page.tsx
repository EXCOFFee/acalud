'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Dialogo, EstadoCarga, EstadoError, GrupoOpciones, Insignia, Tabla, type ColumnaTabla } from '@/components/ui';
import { precioARS, SiteNav } from '@/components/site-nav';
import {
  api,
  ApiError,
  type PresupuestoEncargado,
  type PresupuestoPorAprobar,
  PROBLEMA_PRESUPUESTO_VENCIDO,
  PROBLEMA_PRESUPUESTO_YA_PROCESADO,
} from '@/lib/api';
import { abrirPdf, CICLOS, ESTADOS, fechaCalendario, fechaHora } from '@/lib/cotizaciones';

const VOLVER = '/institucion/presupuestos';
const TAMANIO_MAXIMO_MB = 5;
const TIPOS_COMPROBANTE = 'application/pdf,image/jpeg,image/png';
type Metodo = 'transfer' | 'purchase_order' | 'mercado_pago';

const MEDIOS: { valor: Metodo; etiqueta: string }[] = [
  { valor: 'transfer', etiqueta: 'Transferencia bancaria' },
  { valor: 'purchase_order', etiqueta: 'Orden de compra institucional' },
  { valor: 'mercado_pago', etiqueta: 'Mercado Pago' },
];

/** CU-18 (v2) · Aprobar Presupuesto y Registrar Pago B2B (Encargado Institucional). */
export default function PresupuestosPage() {
  const router = useRouter();
  const [institucionId, setInstitucionId] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [retornoMp, setRetornoMp] = useState<string | null>(null);
  const [lista, setLista] = useState<PresupuestoPorAprobar[] | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'sin-permiso'>('cargando');
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    setAbierto(qs.get('id'));
    // A6: al volver de Mercado Pago, MP agrega `status` (approved / rejected / null) al regreso.
    if (qs.get('pago') === 'mercado_pago') setRetornoMp(qs.get('status') ?? qs.get('collection_status') ?? 'desconocido');
    api
      .miInstitucion()
      .then((m) => {
        if (m.institucion_id === null) {
          setAviso('Todavía no formás parte de ninguna institución.');
          setEstado('sin-permiso');
          return;
        }
        setInstitucionId(m.institucion_id);
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace(`/login?volver=${VOLVER}`);
        else setEstado('error');
      });
  }, [router]);

  const cargarLista = useCallback((): void => {
    if (!institucionId) return;
    api
      .presupuestosPorAprobar(institucionId)
      .then((r) => setLista(r.presupuestos))
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace(`/login?volver=${VOLVER}`);
        else if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setAviso(err.problema.detail ?? 'Solo el Encargado Institucional puede ver los presupuestos.'); // A1
          setEstado('sin-permiso');
        } else setEstado('error');
      });
  }, [institucionId, router]);

  useEffect(() => {
    if (institucionId && abierto === null) cargarLista();
  }, [institucionId, abierto, cargarLista]);

  function abrir(id: string | null): void {
    setAbierto(id);
    setRetornoMp(null);
    window.history.replaceState(null, '', id ? `${VOLVER}?id=${id}` : VOLVER);
    window.scrollTo({ top: 0 });
  }

  const columnas: ColumnaTabla<PresupuestoPorAprobar>[] = [
    { clave: 'numero', encabezado: 'N.º', alinear: 'derecha', render: (p) => `#${p.numero}` },
    { clave: 'emitido', encabezado: 'Emitido', render: (p) => fechaHora(p.emitido_en) },
    { clave: 'importe', encabezado: 'Importe', alinear: 'derecha', render: (p) => `${precioARS(p.precio)} ${p.ciclo === 'annual' ? 'por año' : 'por mes'}` },
    { clave: 'vigencia', encabezado: 'Vigente hasta', render: (p) => fechaCalendario(p.valida_hasta) },
    {
      clave: 'accion',
      encabezado: 'Acciones',
      render: (p) => (
        <Boton variante="primario" aria-label={`Revisar el presupuesto #${p.numero}`} onClick={() => abrir(p.id)}>
          Revisar
        </Boton>
      ),
    },
  ];

  return (
    <>
      <SiteNav />
      <main className="contenedor" style={{ paddingTop: '2.2rem', maxWidth: '860px' }}>
        <p className="eyebrow">Suscripción y cotizaciones</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Presupuestos de ludoteca</h1>

        {estado === 'cargando' ? <EstadoCarga>Cargando…</EstadoCarga> : null}
        {estado === 'error' ? <EstadoError titulo="No pudimos cargar tus presupuestos" /> : null}
        {estado === 'sin-permiso' ? <Alerta tipo="aviso">{aviso}</Alerta> : null}

        {estado === 'ok' && institucionId && abierto !== null ? (
          <DetallePresupuesto key={abierto} institucionId={institucionId} cotizacionId={abierto} retornoMp={retornoMp} onVolver={() => abrir(null)} />
        ) : null}

        {estado === 'ok' && abierto === null ? (
          lista === null ? (
            <EstadoCarga>Cargando presupuestos…</EstadoCarga>
          ) : lista.length === 0 ? (
            <>
              <Alerta tipo="aviso">No tenés presupuestos esperando aprobación. Cuando Acalud emita uno, te llega un correo.</Alerta>
              <Link className="boton boton--fantasma" href="/institucion/cotizaciones/nueva">
                Solicitar una cotización
              </Link>
            </>
          ) : (
            <Tabla titulo="Presupuestos por aprobar" columnas={columnas} filas={lista} claveFila={(p) => p.id} />
          )
        ) : null}
      </main>
    </>
  );
}

function DetallePresupuesto({
  institucionId,
  cotizacionId,
  retornoMp,
  onVolver,
}: {
  institucionId: string;
  cotizacionId: string;
  retornoMp: string | null;
  onVolver: () => void;
}) {
  const router = useRouter();
  const [p, setP] = useState<PresupuestoEncargado | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'no-existe' | 'sin-permiso'>('cargando');
  const [aviso, setAviso] = useState<string | null>(null);

  const [aprobando, setAprobando] = useState(false);
  const [acepta, setAcepta] = useState<string[]>([]);
  const [metodo, setMetodo] = useState<string[]>([]);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [exito, setExito] = useState<string | null>(null);
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState('');

  const volverAlLogin = (err: unknown): boolean => {
    if (err instanceof ApiError && err.status === 401) {
      router.replace(`/login?volver=${VOLVER}?id=${cotizacionId}`); // A7: sesión expirada → CU-02
      return true;
    }
    return false;
  };

  const cargar = useCallback(async (): Promise<void> => {
    try {
      setP(await api.verPresupuestoEncargado(institucionId, cotizacionId));
      setEstado('ok');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) router.replace(`/login?volver=${VOLVER}?id=${cotizacionId}`);
      else if (err instanceof ApiError && err.status === 403) {
        setAviso(err.problema.detail ?? 'Solo el Encargado Institucional está habilitado.'); // A1
        setEstado('sin-permiso');
      } else setEstado(err instanceof ApiError && err.status === 404 ? 'no-existe' : 'error');
    }
  }, [institucionId, cotizacionId, router]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  function validar(): string | null {
    // Paso 8 / A4, con el error específico de cada caso.
    if (acepta.length === 0) return 'Para aprobar el presupuesto tenés que aceptar las condiciones del comodato.';
    if (metodo.length === 0) return 'Elegí el medio de pago.';
    if (metodo[0] === 'mercado_pago') return null;
    if (archivo === null) return metodo[0] === 'purchase_order' ? 'Adjuntá la orden de compra.' : 'Adjuntá el comprobante de la transferencia.';
    if (!TIPOS_COMPROBANTE.split(',').includes(archivo.type)) return 'El comprobante debe ser un PDF, JPG o PNG.';
    if (archivo.size > TAMANIO_MAXIMO_MB * 1024 * 1024) return `El comprobante no puede superar los ${TAMANIO_MAXIMO_MB} MB.`;
    return null;
  }

  async function manejarErrorAccion(err: unknown, porDefecto: string): Promise<void> {
    if (volverAlLogin(err)) return;
    if (err instanceof ApiError && (err.problema.type === PROBLEMA_PRESUPUESTO_VENCIDO || err.problema.type === PROBLEMA_PRESUPUESTO_YA_PROCESADO)) {
      // A2 / A5: se recarga para mostrar el estado vigente.
      setAprobando(false);
      setExito(null);
      setError(err.problema.detail ?? porDefecto);
      await cargar();
      return;
    }
    setError(err instanceof ApiError ? (err.problema.detail ?? porDefecto) : 'No pudimos conectar. Intentá nuevamente.');
  }

  async function confirmar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    const v = validar();
    if (v) {
      setError(v);
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      if (metodo[0] === 'mercado_pago') {
        // A6: la pasarela confirma el pago por webhook; volvemos a esta pantalla al terminar.
        const r = await api.iniciarPagoMercadoPagoB2B(institucionId, cotizacionId);
        window.location.assign(r.url_pago);
        return;
      }
      await api.aprobarPresupuesto(institucionId, cotizacionId, {
        metodo: metodo[0] as 'transfer' | 'purchase_order',
        acepta_comodato: true,
        comprobante: archivo!,
      });
      // Paso 11, texto literal del CU.
      setExito('¡Presupuesto aprobado y comprobante recibido! Te avisaremos en cuanto Acalud valide el pago y coordine la entrega de tu ludoteca');
      setAprobando(false);
      await cargar();
      window.scrollTo({ top: 0 });
    } catch (err) {
      await manejarErrorAccion(err, 'No pudimos registrar la aprobación. Intentá nuevamente.');
    } finally {
      setEnviando(false);
    }
  }

  async function rechazar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    try {
      await api.rechazarPresupuestoEncargado(institucionId, cotizacionId, motivo.trim() || null);
      setRechazando(false);
      // A3, texto literal del CU.
      setExito('Presupuesto rechazado. Podés solicitar una nueva cotización cuando lo necesites');
      await cargar();
    } catch (err) {
      setRechazando(false);
      await manejarErrorAccion(err, 'No pudimos rechazar el presupuesto. Intentá nuevamente.');
    }
  }

  async function descargar(): Promise<void> {
    try {
      await abrirPdf(() => api.pdfCotizacionEncargado(institucionId, cotizacionId).then((r) => r.url));
    } catch (err) {
      if (!volverAlLogin(err)) setError('No pudimos abrir el PDF. Intentá nuevamente.');
    }
  }

  if (estado === 'cargando') return <EstadoCarga>Cargando el presupuesto…</EstadoCarga>;
  if (estado === 'error') return <EstadoError titulo="No pudimos cargar el presupuesto" />;
  if (estado === 'sin-permiso') return <Alerta tipo="aviso">{aviso}</Alerta>;
  if (estado === 'no-existe' || p === null) {
    return (
      <>
        <Alerta tipo="aviso">El presupuesto no existe.</Alerta>
        <Boton variante="fantasma" onClick={onVolver}>
          Ver mis presupuestos
        </Boton>
      </>
    );
  }

  const st = ESTADOS[p.estado];
  const aprobable = p.estado === 'sent';
  const tr = p.transferencia;
  const faltanDatosBanco = tr !== null && (tr.cbu === null || tr.alias === null);

  return (
    <section aria-labelledby="titulo-presupuesto">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem', alignItems: 'center', justifyContent: 'space-between' }}>
        <h2 id="titulo-presupuesto" style={{ fontSize: '1.4rem', margin: 0 }}>
          Presupuesto #{p.numero} <Insignia variante={st.variante}>{st.etiqueta}</Insignia>
        </h2>
        <Boton variante="fantasma" onClick={onVolver}>
          Ver mis presupuestos
        </Boton>
      </div>

      {exito ? <Alerta tipo="ok">{exito}</Alerta> : null}
      {error && !aprobando ? <Alerta tipo="error">{error}</Alerta> : null}

      {retornoMp && p.estado === 'sent' ? (
        retornoMp === 'approved' ? (
          <Alerta tipo="aviso">Estamos confirmando tu pago con Mercado Pago. En unos instantes el presupuesto pasa a aprobado.</Alerta>
        ) : (
          // A6: pago rechazado o cancelado → se ofrece reintentar o cambiar de medio.
          <Alerta tipo="aviso">El pago con Mercado Pago no se completó. Podés reintentar o elegir transferencia u orden de compra.</Alerta>
        )
      ) : null}

      {p.estado === 'expired' && p.valida_hasta ? (
        <Alerta tipo="aviso">
          Este presupuesto venció el {fechaCalendario(p.valida_hasta)}. Podés solicitar una actualización de cotización.{' '}
          <Link href="/institucion/cotizaciones/nueva">Solicitar cotización</Link>
        </Alerta>
      ) : null}
      {p.estado === 'approved' && !exito ? (
        <Alerta tipo="ok">Aprobaste este presupuesto. Acalud está validando el pago y coordinando la entrega de tu ludoteca.</Alerta>
      ) : null}
      {p.estado === 'rejected' && !exito ? <Alerta tipo="aviso">Este presupuesto fue rechazado.</Alerta> : null}

      <div className="tarjeta" style={{ margin: '1rem 0' }}>
        <dl className="datos-lista">
          <dt>Emitido</dt>
          <dd>{fechaHora(p.emitido_en)}</dd>
          <dt>Vigente hasta</dt>
          <dd>{p.valida_hasta ? fechaCalendario(p.valida_hasta) : '—'}</dd>
          <dt>Institución</dt>
          <dd>
            {p.institucion.razon_social} · CUIT {p.institucion.cuit}
          </dd>
          <dt>Entidad de facturación / Cooperadora</dt>
          <dd>{p.institucion.entidad_facturacion ?? 'No declarada'}</dd>
          <dt>Jornadas especiales</dt>
          <dd>{p.jornadas}</dd>
          <dt>Ciclo de facturación</dt>
          <dd>{CICLOS[p.ciclo]}</dd>
          <dt>Importe acordado</dt>
          <dd>
            <strong>{p.precio === null ? '—' : `${precioARS(p.precio)} ${p.ciclo === 'annual' ? 'por año' : 'por mes'}`}</strong>
          </dd>
          {p.notas ? (
            <>
              <dt>Notas de Acalud</dt>
              <dd>{p.notas}</dd>
            </>
          ) : null}
        </dl>
      </div>

      <Tabla
        titulo="Juegos en comodato"
        columnas={[
          { clave: 'titulo', encabezado: 'Juego', render: (i: { titulo: string; cantidad: number }) => i.titulo },
          { clave: 'cantidad', encabezado: 'Ejemplares', alinear: 'derecha', render: (i: { titulo: string; cantidad: number }) => i.cantidad },
        ]}
        filas={p.items}
        claveFila={(i) => i.titulo}
      />

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', margin: '1rem 0' }}>
        {p.tiene_pdf ? (
          <Boton variante="fantasma" onClick={() => void descargar()}>
            Descargar Presupuesto Formal (PDF)
          </Boton>
        ) : null}
        {aprobable && !aprobando ? (
          <>
            <Boton
              variante="primario"
              onClick={() => {
                setError(null);
                setAprobando(true);
              }}
            >
              Aprobar y Registrar Pago
            </Boton>
            <Boton variante="peligro" onClick={() => setRechazando(true)}>
              Rechazar Presupuesto
            </Boton>
          </>
        ) : null}
      </div>

      {aprobable && aprobando ? (
        <form noValidate aria-labelledby="titulo-aprobar" onSubmit={(e) => void confirmar(e)} className="tarjeta">
          <h3 id="titulo-aprobar" style={{ fontSize: '1.15rem', marginTop: 0 }}>
            Aprobar y registrar el pago
          </h3>
          {error ? <Alerta tipo="error">{error}</Alerta> : null}

          {/* Paso 5 / RN-03: cláusula resumida del comodato con aceptación obligatoria. */}
          <div className="alerta alerta--aviso" role="note">
            Los ejemplares físicos se entregan en préstamo en comodato y son propiedad de Acalud. El abono cubre el
            mantenimiento y la renovación del servicio; al cancelarlo, la institución se compromete a permitir el recupero
            físico de todos los ejemplares.
          </div>
          <GrupoOpciones
            id="acepta"
            leyenda="Condiciones del comodato"
            tipo="checkbox"
            requerido
            opciones={[{ valor: 'si', etiqueta: 'Leí y acepto las condiciones del comodato' }]}
            valores={acepta}
            onChange={setAcepta}
          />

          <GrupoOpciones id="metodo" leyenda="Medio de pago" tipo="radio" requerido opciones={MEDIOS} valores={metodo} onChange={setMetodo} />

          {metodo[0] === 'transfer' && tr ? (
            <div className="tarjeta" style={{ marginBottom: '1rem' }}>
              <h4 style={{ fontSize: '1rem', margin: '0 0 0.4rem' }}>Datos para transferir</h4>
              {faltanDatosBanco ? (
                <p style={{ margin: 0 }}>
                  Acalud todavía no publicó sus datos bancarios. Podés pagar con orden de compra o con Mercado Pago.
                </p>
              ) : (
                <dl className="datos-lista">
                  <dt>CBU</dt>
                  <dd translate="no">{tr.cbu}</dd>
                  <dt>Alias</dt>
                  <dd translate="no">{tr.alias}</dd>
                  {tr.cuit ? (
                    <>
                      <dt>CUIT</dt>
                      <dd>{tr.cuit}</dd>
                    </>
                  ) : null}
                  <dt>Referencia</dt>
                  <dd>{tr.referencia}</dd>
                </dl>
              )}
            </div>
          ) : null}

          {metodo[0] === 'transfer' || metodo[0] === 'purchase_order' ? (
            <div className="campo">
              <label className="campo__label" htmlFor="comprobante">
                {metodo[0] === 'purchase_order' ? 'Orden de compra *' : 'Comprobante de la transferencia *'}
              </label>
              <input
                id="comprobante"
                name="comprobante"
                type="file"
                className="campo__input"
                accept={TIPOS_COMPROBANTE}
                aria-describedby="comprobante_ayuda"
                onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
              />
              <span id="comprobante_ayuda" className="campo__ayuda">
                PDF, JPG o PNG, hasta {TAMANIO_MAXIMO_MB}&nbsp;MB.
              </span>
            </div>
          ) : null}

          {metodo[0] === 'mercado_pago' ? (
            <p className="campo__ayuda">Te llevamos a Mercado Pago para pagar {p.precio !== null ? precioARS(p.precio) : ''}. Acalud no guarda datos de tu tarjeta.</p>
          ) : null}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
            <Boton variante="primario" type="submit" cargando={enviando}>
              {metodo[0] === 'mercado_pago' ? 'Pagar con Mercado Pago' : 'Confirmar Aprobación y Enviar Comprobante'}
            </Boton>
            <Boton
              variante="fantasma"
              type="button"
              onClick={() => {
                setAprobando(false);
                setError(null);
              }}
            >
              Cancelar
            </Boton>
          </div>
        </form>
      ) : null}

      {/* A3: confirmación en un diálogo, motivo opcional. */}
      <Dialogo abierto={rechazando} onCerrar={() => setRechazando(false)} titulo={`Rechazar el presupuesto #${p.numero}`}>
        <form noValidate onSubmit={(e) => void rechazar(e)}>
          <p style={{ marginTop: 0 }}>Acalud no va a reservar la ludoteca. Si más adelante la necesitás, podés pedir una nueva cotización.</p>
          <div className="campo">
            <label className="campo__label" htmlFor="motivo">
              Motivo (opcional)
            </label>
            <textarea id="motivo" name="motivo" className="campo__input" rows={3} maxLength={2000} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </div>
          <div className="dialogo__acciones">
            <Boton variante="fantasma" type="button" autoFocus onClick={() => setRechazando(false)}>
              Cancelar
            </Boton>
            <Boton variante="peligro" type="submit">
              Rechazar Presupuesto
            </Boton>
          </div>
        </form>
      </Dialogo>
    </section>
  );
}
