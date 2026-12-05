'use client';

import { type FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, EstadoCarga, EstadoError, GrupoOpciones, Selector, useToast } from '@/components/ui';
import { precioARS, SiteNav } from '@/components/site-nav';
import { api, ApiError, type OpcionesCotizacion, PROBLEMA_COTIZACION_EN_CURSO } from '@/lib/api';

interface Linea {
  producto_id: string;
  cantidad: string;
}

const A_MEDIDA = 'a-medida';

/** CU-17 (v2) · Solicitar Cotización de Suscripción B2B (Encargado Institucional). */
export default function NuevaCotizacionPage() {
  const router = useRouter();
  const { notificar } = useToast();
  const [institucionId, setInstitucionId] = useState<string | null>(null);
  const [opciones, setOpciones] = useState<OpcionesCotizacion | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'sin-permiso'>('cargando');
  const [aviso, setAviso] = useState<string | null>(null);

  // null = todavía no eligió punto de partida (paso 4 / A2)
  const [partida, setPartida] = useState<string | null>(null);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [ciclo, setCiclo] = useState<string[]>([]);
  const [jornadas, setJornadas] = useState('0');
  const [error, setError] = useState<string | null>(null);
  const [confirmarEnCurso, setConfirmarEnCurso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    api
      .miInstitucion()
      .then(async (m) => {
        if (m.institucion_id === null) {
          setAviso('Todavía no formás parte de ninguna institución.');
          setEstado('sin-permiso');
          return;
        }
        setInstitucionId(m.institucion_id);
        setOpciones(await api.opcionesCotizacion(m.institucion_id));
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/institucion/cotizaciones/nueva');
        else if (err instanceof ApiError && [403, 404, 409].includes(err.status)) {
          setAviso(err.problema.detail ?? 'No podés solicitar cotizaciones.'); // A1 / sin niveles
          setEstado('sin-permiso');
        } else setEstado('error');
      });
  }, [router]);

  function elegirPartida(id: string): void {
    setPartida(id);
    setError(null);
    if (id === A_MEDIDA) {
      // A2: listado inicial vacío.
      setLineas([{ producto_id: '', cantidad: '1' }]);
      setJornadas('0');
      return;
    }
    // Paso 5: precarga desde el paquete.
    const p = opciones?.paquetes.find((x) => x.id === id);
    if (!p) return;
    setLineas(p.items.map((i) => ({ producto_id: i.producto_id, cantidad: String(i.cantidad) })));
    setJornadas(String(p.jornadas_incluidas));
  }

  function validar(): string | null {
    // Paso 7 / A3.
    const conJuego = lineas.filter((l) => l.producto_id);
    if (conJuego.length === 0) return 'Agregá al menos un juego a la solicitud.';
    if (conJuego.some((l) => !(Number(l.cantidad) > 0) || !Number.isInteger(Number(l.cantidad)))) return 'Cada juego debe tener una cantidad mayor a 0.';
    if (new Set(conJuego.map((l) => l.producto_id)).size !== conJuego.length) return 'Un juego no puede repetirse en la solicitud.';
    if (ciclo.length === 0) return 'Elegí el ciclo de facturación (mensual o anual).';
    if (!Number.isInteger(Number(jornadas)) || Number(jornadas) < 0) return 'Las jornadas deben ser un número entero mayor o igual a 0.';
    return null;
  }

  async function enviar(confirmar: boolean): Promise<void> {
    if (!institucionId) return;
    const e = validar();
    if (e) {
      setError(e);
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const r = await api.solicitarCotizacion(institucionId, {
        paquete_id: partida === A_MEDIDA ? null : partida,
        ciclo: ciclo[0] as 'monthly' | 'annual',
        jornadas: Number(jornadas),
        items: lineas.filter((l) => l.producto_id).map((l) => ({ producto_id: l.producto_id, cantidad: Number(l.cantidad) })),
        confirmar_aunque_haya_en_curso: confirmar,
      });
      // Paso 11, texto literal del CU.
      notificar(`¡Solicitud de cotización #${r.numero} enviada! El equipo de Acalud preparará tu presupuesto formal personalizado en PDF`, 'ok');
      router.push('/institucion/suscripcion'); // CU-37: listado de cotizaciones con su estado
    } catch (err) {
      if (err instanceof ApiError && err.problema.type === PROBLEMA_COTIZACION_EN_CURSO) {
        setConfirmarEnCurso(err.problema.detail ?? 'Tu institución ya tiene una solicitud en curso.'); // A5
      } else if (err instanceof ApiError && err.status === 401) {
        router.replace('/login?volver=/institucion/cotizaciones/nueva'); // A6
      } else {
        // A4 (juegos discontinuados) o A6: se conserva la selección para reintentar.
        setError(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos registrar tu solicitud. Intentá nuevamente') : 'No pudimos registrar tu solicitud. Intentá nuevamente');
      }
    } finally {
      setEnviando(false);
    }
  }

  const datos = opciones?.datos_administrativos;

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '2.2rem', maxWidth: '820px' }}>
        <p className="eyebrow">Suscripción y cotizaciones</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Solicitar cotización de ludoteca</h1>

        {estado === 'cargando' ? <EstadoCarga>Cargando opciones…</EstadoCarga> : null}
        {estado === 'error' ? <EstadoError titulo="No pudimos cargar las opciones" /> : null}
        {estado === 'sin-permiso' ? <Alerta tipo="aviso">{aviso}</Alerta> : null}

        {estado === 'ok' && opciones ? (
          <>
            {opciones.en_curso ? (
              <Alerta tipo="aviso">
                {opciones.en_curso.numero !== null
                  ? `Tu institución ya tiene una solicitud en curso #${opciones.en_curso.numero}.`
                  : 'Tu institución ya tiene una suscripción activa.'}{' '}
                Podés generar una nueva igual (por ejemplo, para cotizar un anexo o una renovación).
              </Alerta>
            ) : null}

            <h2 style={{ fontSize: '1.2rem', marginTop: '1.2rem' }}>1. Punto de partida</h2>
            <p className="campo__ayuda">Las tarifas de los paquetes son orientativas: el importe definitivo lo define Acalud en el presupuesto formal.</p>
            <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: '0.8rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 16rem), 1fr))' }}>
              {opciones.paquetes.map((p) => (
                <li key={p.id} className="tarjeta" style={{ borderColor: partida === p.id ? 'var(--marca)' : undefined }}>
                  <h3 style={{ fontSize: '1.05rem', margin: '0 0 0.3rem' }}>{p.nombre}</h3>
                  <p style={{ margin: '0 0 0.4rem', color: 'var(--tinta-suave)' }}>
                    {p.nivel} · {p.jornadas_incluidas} jornada(s) incluida(s)
                  </p>
                  <p style={{ margin: '0 0 0.4rem' }}>{p.descripcion}</p>
                  <p style={{ margin: '0 0 0.6rem', fontSize: '0.9rem' }}>
                    Desde {precioARS(p.precio_mensual_orientativo)}/mes o {precioARS(p.precio_anual_orientativo)}/año (orientativo)
                  </p>
                  <p style={{ margin: '0 0 0.8rem', fontSize: '0.85rem', color: 'var(--tinta-suave)' }}>
                    {p.items.map((i) => `${i.titulo} ×${i.cantidad}`).join(', ')}
                  </p>
                  <Boton variante={partida === p.id ? 'primario' : 'fantasma'} aria-pressed={partida === p.id} onClick={() => elegirPartida(p.id)}>
                    {partida === p.id ? 'Paquete elegido' : 'Usar este paquete'}
                  </Boton>
                </li>
              ))}
              <li className="tarjeta" style={{ borderColor: partida === A_MEDIDA ? 'var(--marca)' : undefined }}>
                <h3 style={{ fontSize: '1.05rem', margin: '0 0 0.3rem' }}>Armar composición a medida</h3>
                <p style={{ margin: '0 0 0.8rem', color: 'var(--tinta-suave)' }}>Elegí vos los juegos y las cantidades del catálogo de tu nivel.</p>
                <Boton variante={partida === A_MEDIDA ? 'primario' : 'fantasma'} aria-pressed={partida === A_MEDIDA} onClick={() => elegirPartida(A_MEDIDA)}>
                  {partida === A_MEDIDA ? 'Opción elegida' : 'Armar a medida'}
                </Boton>
              </li>
            </ul>
            {opciones.paquetes.length === 0 ? (
              <p className="campo__ayuda">Todavía no hay paquetes base para los niveles de tu escuela: podés armar la composición a medida.</p>
            ) : null}

            {partida ? (
              <form
                noValidate
                onSubmit={(e: FormEvent<HTMLFormElement>) => {
                  e.preventDefault();
                  void enviar(false);
                }}
              >
                <h2 style={{ fontSize: '1.2rem', marginTop: '1.6rem' }}>2. Juegos y cantidades</h2>
                {error ? <Alerta tipo="error">{error}</Alerta> : null}
                <fieldset className="grupo-opciones">
                  <legend className="visually-hidden">Juegos y cantidades de la solicitud</legend>
                  {lineas.map((l, i) => (
                    <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 7rem auto', gap: '0.6rem', alignItems: 'end' }}>
                      <Selector id={`juego_${i}`} etiqueta={`Juego ${i + 1}`} value={l.producto_id} onChange={(e) => setLineas((ls) => ls.map((x, j) => (j === i ? { ...x, producto_id: e.target.value } : x)))}>
                        <option value="">Elegí un juego</option>
                        {opciones.catalogo.map((j) => (
                          <option key={j.producto_id} value={j.producto_id}>
                            {j.titulo}
                            {j.editorial ? ` · ${j.editorial}` : ''}
                          </option>
                        ))}
                      </Selector>
                      <Campo id={`cantidad_${i}`} etiqueta="Cantidad" type="number" min={1} inputMode="numeric" value={l.cantidad} onChange={(e) => setLineas((ls) => ls.map((x, j) => (j === i ? { ...x, cantidad: e.target.value } : x)))} />
                      <div style={{ marginBottom: '1rem' }}>
                        <Boton variante="fantasma" aria-label={`Quitar juego ${i + 1}`} onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))}>
                          Quitar
                        </Boton>
                      </div>
                    </div>
                  ))}
                  <div>
                    <Boton variante="fantasma" onClick={() => setLineas((ls) => [...ls, { producto_id: '', cantidad: '1' }])}>
                      Agregar juego
                    </Boton>
                  </div>
                </fieldset>

                <h2 style={{ fontSize: '1.2rem', marginTop: '1.2rem' }}>3. Condiciones</h2>
                <GrupoOpciones
                  id="ciclo"
                  leyenda="Ciclo de facturación"
                  tipo="radio"
                  requerido
                  opciones={[
                    { valor: 'monthly', etiqueta: 'Mensual' },
                    { valor: 'annual', etiqueta: 'Anual' },
                  ]}
                  valores={ciclo}
                  onChange={setCiclo}
                />
                <Campo id="jornadas" etiqueta="Jornadas especiales solicitadas *" type="number" min={0} inputMode="numeric" ayuda="Jornadas lúdicas contempladas en tu Proyecto Institucional." value={jornadas} onChange={(e) => setJornadas(e.target.value)} />

                {datos ? (
                  <div className="tarjeta" style={{ marginBottom: '1rem' }}>
                    <h3 style={{ fontSize: '1rem', margin: '0 0 0.4rem' }}>Datos administrativos</h3>
                    <p style={{ margin: 0 }}>Razón social: {datos.razon_social}</p>
                    <p style={{ margin: 0 }}>CUIT: {datos.cuit}</p>
                    <p style={{ margin: 0 }}>Entidad de facturación / Cooperadora: {datos.entidad_facturacion ?? 'No declarada'}</p>
                  </div>
                ) : null}

                {/* RN-03: aviso de modalidad comodato. */}
                <Alerta tipo="aviso">
                  Modalidad comodato: las copias físicas son propiedad de Acalud, el abono cubre el préstamo y el mantenimiento, y
                  la cancelación implica el recupero físico de los ejemplares.
                </Alerta>

                {confirmarEnCurso ? (
                  <div style={{ marginTop: '1rem' }}>
                    <Alerta tipo="aviso">{confirmarEnCurso}</Alerta>
                    <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                      <Boton variante="primario" cargando={enviando} onClick={() => void enviar(true)}>
                        Sí, generar una nueva
                      </Boton>
                      <Boton variante="fantasma" onClick={() => setConfirmarEnCurso(null)}>
                        Cancelar
                      </Boton>
                    </div>
                  </div>
                ) : (
                  <div style={{ marginTop: '1rem' }}>
                    <Boton variante="primario" bloque cargando={enviando} type="submit">
                      Enviar Solicitud de Cotización
                    </Boton>
                  </div>
                )}
              </form>
            ) : null}
          </>
        ) : null}
      </main>
    </>
  );
}
