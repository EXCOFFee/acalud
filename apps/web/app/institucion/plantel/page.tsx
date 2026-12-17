'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Alerta,
  Boton,
  Campo,
  Dialogo,
  EstadoCarga,
  EstadoError,
  GrupoOpciones,
  Insignia,
  Selector,
  Tabla,
  useToast,
} from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import {
  api,
  ApiError,
  type EstadoMiembro,
  type MiembroPlantel,
  PROBLEMA,
  type RolMiembro,
} from '@/lib/api';

const ETIQUETA_ESTADO: Record<EstadoMiembro, string> = { invited: 'Invitado', active: 'Activo', revoked: 'Revocado' };
const ETIQUETA_ROL: Record<RolMiembro, string> = { encargado: 'Encargado', docente: 'Docente' };
const OPCIONES_ROL = [
  { valor: 'docente', etiqueta: 'Docente' },
  { valor: 'encargado', etiqueta: 'Encargado' },
];

const fecha = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';

function mensajeDe(err: unknown): string {
  if (err instanceof ApiError) return err.problema.detail ?? 'No pudimos completar la acción. Intentá nuevamente.';
  return 'No pudimos conectar. Revisá tu conexión e intentá nuevamente.'; // A8
}

/** CU-21 (v2) · Gestionar Plantel Docente Institucional — vista del Encargado. */
export default function PlantelPage() {
  const router = useRouter();
  const { notificar } = useToast();
  const [institucionId, setInstitucionId] = useState<string | null>(null);
  const [miembros, setMiembros] = useState<MiembroPlantel[]>([]);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'sin-permiso'>('cargando');
  const [error, setError] = useState<string | null>(null);
  const [texto, setTexto] = useState('');
  const [filtroEstado, setFiltroEstado] = useState<'' | EstadoMiembro>('');

  // Diálogos
  const [invitando, setInvitando] = useState(false);
  const [aRevocar, setARevocar] = useState<MiembroPlantel | null>(null);
  const [aRehabilitar, setARehabilitar] = useState<MiembroPlantel | null>(null);

  const cargar = useCallback(
    async (id: string, filtro: { estado?: EstadoMiembro; q?: string } = {}): Promise<void> => {
      try {
        const r = await api.verPlantel(id, filtro);
        setMiembros(r.miembros);
        setEstado('ok');
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/institucion/plantel');
        else if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setError(mensajeDe(err)); // A1: "Solo el Encargado Institucional está habilitado…"
          setEstado('sin-permiso');
        } else setEstado('error');
      }
    },
    [router],
  );

  useEffect(() => {
    api
      .miInstitucion()
      .then((r) => {
        if (r.institucion_id === null) {
          setError('Todavía no formás parte de ninguna institución.');
          setEstado('sin-permiso');
          return;
        }
        setInstitucionId(r.institucion_id);
        void cargar(r.institucion_id);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/institucion/plantel');
        else setEstado('error');
      });
  }, [cargar, router]);

  function buscar(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    if (!institucionId) return;
    void cargar(institucionId, { ...(filtroEstado ? { estado: filtroEstado } : {}), ...(texto.trim() ? { q: texto.trim() } : {}) });
  }

  /** Ejecuta una acción de fila y refresca la grilla. */
  async function actuar(accion: () => Promise<unknown>, exito: string): Promise<boolean> {
    if (!institucionId) return false;
    try {
      await accion();
      notificar(exito, 'ok');
      await cargar(institucionId);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/institucion/plantel');
      else notificar(mensajeDe(err), 'error');
      return false;
    }
  }

  const columnas = [
    {
      clave: 'nombre',
      encabezado: 'Nombre', ajustar: true,
      render: (m: MiembroPlantel) => m.nombre ?? <span style={{ color: 'var(--tinta-suave)' }}>Sin cuenta todavía</span>,
    },
    { clave: 'email', encabezado: 'Correo', render: (m: MiembroPlantel) => m.email },
    { clave: 'rol', encabezado: 'Rol', render: (m: MiembroPlantel) => ETIQUETA_ROL[m.rol] },
    {
      clave: 'estado',
      encabezado: 'Estado',
      render: (m: MiembroPlantel) => (
        <Insignia variante={m.estado === 'active' ? 'ok' : m.estado === 'revoked' ? 'off' : 'neutra'}>
          {ETIQUETA_ESTADO[m.estado]}
        </Insignia>
      ),
    },
    { clave: 'ingreso', encabezado: 'Ingreso', render: (m: MiembroPlantel) => fecha(m.ingreso_en) },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (m: MiembroPlantel) => (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
          {m.estado === 'invited' ? (
            <Boton
              variante="fantasma"
              onClick={() =>
                void actuar(() => api.reenviarInvitacion(institucionId!, m.miembro_id), `Invitación reenviada a ${m.email}.`)
              }
            >
              Reenviar invitación
            </Boton>
          ) : null}
          {m.estado === 'active' ? (
            <Boton
              variante="fantasma"
              onClick={() => {
                const rol: RolMiembro = m.rol === 'encargado' ? 'docente' : 'encargado';
                void actuar(
                  () => api.cambiarRolMiembro(institucionId!, m.miembro_id, rol),
                  `${m.nombre ?? m.email} ahora es ${ETIQUETA_ROL[rol]}.`,
                );
              }}
            >
              {m.rol === 'encargado' ? 'Pasar a Docente' : 'Hacer Encargado'}
            </Boton>
          ) : null}
          {m.estado !== 'revoked' ? (
            <Boton variante="peligro" onClick={() => setARevocar(m)}>
              Revocar acceso
            </Boton>
          ) : (
            <Boton variante="fantasma" onClick={() => setARehabilitar(m)}>
              Rehabilitar
            </Boton>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Ludoteca institucional</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Plantel docente</h1>

        {estado === 'cargando' ? <EstadoCarga>Cargando el plantel…</EstadoCarga> : null}
        {estado === 'error' ? <EstadoError titulo="No pudimos cargar el plantel" /> : null}
        {estado === 'sin-permiso' ? <Alerta tipo="aviso">{error}</Alerta> : null}

        {estado === 'ok' ? (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem', alignItems: 'flex-end', marginBottom: '1rem' }}>
              <search style={{ flex: '1 1 22rem' }}>
                <form onSubmit={buscar} style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem', alignItems: 'flex-end' }}>
                  <div style={{ flex: '1 1 14rem' }}>
                    <Campo
                      id="buscar"
                      etiqueta="Buscar por nombre o correo"
                      type="search"
                      autoComplete="off"
                      value={texto}
                      onChange={(e) => setTexto(e.target.value)}
                    />
                  </div>
                  <div style={{ flex: '0 1 11rem' }}>
                    <Selector
                      id="filtro_estado"
                      etiqueta="Estado"
                      value={filtroEstado}
                      onChange={(e) => setFiltroEstado(e.target.value as '' | EstadoMiembro)}
                    >
                      <option value="">Todos</option>
                      <option value="active">Activo</option>
                      <option value="invited">Invitado</option>
                      <option value="revoked">Revocado</option>
                    </Selector>
                  </div>
                  <div style={{ marginBottom: '1rem' }}>
                    <Boton variante="fantasma" type="submit">
                      Aplicar
                    </Boton>
                  </div>
                </form>
              </search>
              <div style={{ marginBottom: '1rem' }}>
                <Boton variante="primario" onClick={() => setInvitando(true)}>
                  Invitar Docente
                </Boton>
              </div>
            </div>

            {miembros.length === 0 ? (
              <Alerta tipo="aviso">No hay miembros que coincidan con la búsqueda.</Alerta>
            ) : (
              <Tabla titulo="Plantel docente de la institución" columnas={columnas} filas={miembros} claveFila={(m) => m.miembro_id} />
            )}
          </>
        ) : null}

        {institucionId ? (
          <>
            <DialogoInvitar
              abierto={invitando}
              institucionId={institucionId}
              onCerrar={() => setInvitando(false)}
              onInvitado={(email) => {
                setInvitando(false);
                // Paso 11, texto literal del CU.
                notificar(`Invitación enviada a ${email}. El docente quedará habilitado en la ludoteca en cuanto la acepte.`, 'ok');
                void cargar(institucionId);
              }}
            />
            <Dialogo
              abierto={aRevocar !== null}
              onCerrar={() => setARevocar(null)}
              titulo="Revocar acceso"
              acciones={
                <>
                  {/* Confirmación destructiva: el foco inicial va a la acción segura (MWG, dialog). */}
                  <Boton variante="fantasma" autoFocus onClick={() => setARevocar(null)}>
                    Cancelar
                  </Boton>
                  <Boton
                    variante="peligro"
                    onClick={() => {
                      const m = aRevocar;
                      setARevocar(null);
                      if (m) void actuar(() => api.revocarMiembro(institucionId, m.miembro_id), `Se revocó el acceso de ${m.nombre ?? m.email}.`);
                    }}
                  >
                    Revocar acceso
                  </Boton>
                </>
              }
            >
              <p>
                {aRevocar?.nombre ?? aRevocar?.email} dejará de operar en la ludoteca de esta institución. Su historial de
                préstamos y sesiones se conserva. Su participación en otras escuelas no cambia.
              </p>
            </Dialogo>
            <DialogoRehabilitar
              miembro={aRehabilitar}
              onCerrar={() => setARehabilitar(null)}
              onConfirmar={(m, rol) => {
                setARehabilitar(null);
                void actuar(
                  () => api.rehabilitarMiembro(institucionId, m.miembro_id, rol),
                  `Le enviamos una nueva invitación a ${m.email}.`,
                );
              }}
            />
          </>
        ) : null}
      </main>
    </>
  );
}

/** Pasos 4–7 + A2 (confirmar invitar sin cuenta) + A4 (ya en el plantel). */
function DialogoInvitar({
  abierto,
  institucionId,
  onCerrar,
  onInvitado,
}: {
  abierto: boolean;
  institucionId: string;
  onCerrar: () => void;
  onInvitado: (email: string) => void;
}) {
  const [email, setEmail] = useState('');
  const [rol, setRol] = useState<string[]>(['docente']); // paso 5: Docente por defecto
  const [errorEmail, setErrorEmail] = useState<string | undefined>();
  const [aviso, setAviso] = useState<string | null>(null);
  const [pedirConfirmacion, setPedirConfirmacion] = useState(false);
  const [enviando, setEnviando] = useState(false);

  function cerrar(): void {
    setEmail('');
    setRol(['docente']);
    setErrorEmail(undefined);
    setAviso(null);
    setPedirConfirmacion(false);
    onCerrar();
  }

  async function enviar(invitarSinCuenta: boolean): Promise<void> {
    // Paso 7: validación en pantalla del formato del correo (A8).
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorEmail('Ingresá un correo electrónico válido.');
      document.getElementById('email_invitado')?.focus();
      return;
    }
    setEnviando(true);
    setAviso(null);
    try {
      await api.invitarMiembro(institucionId, {
        email: email.trim(),
        rol: (rol[0] ?? 'docente') as RolMiembro,
        invitar_sin_cuenta: invitarSinCuenta,
      });
      const enviado = email.trim();
      cerrar();
      onInvitado(enviado);
    } catch (err) {
      if (err instanceof ApiError && err.problema.type === PROBLEMA.correoSinCuenta) {
        setPedirConfirmacion(true); // A2
      } else if (err instanceof ApiError && err.problema.type === PROBLEMA.miembroRevocado) {
        setAviso(`${err.problema.detail ?? ''} Podés rehabilitarlo desde la grilla.`); // A4 → A7
      } else {
        setAviso(mensajeDe(err)); // A4 (invitado / activo), A8
      }
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialogo abierto={abierto} onCerrar={cerrar} titulo="Invitar Docente">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void enviar(false);
        }}
      >
        {aviso ? <Alerta tipo="aviso">{aviso}</Alerta> : null}
        <Campo
          id="email_invitado"
          etiqueta="Correo electrónico del docente *"
          type="email"
          required
          autoFocus
          autoComplete="off"
          spellCheck={false}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setErrorEmail(undefined);
            setPedirConfirmacion(false);
          }}
          error={errorEmail}
        />
        <GrupoOpciones id="rol_invitado" leyenda="Rol institucional" tipo="radio" requerido opciones={OPCIONES_ROL} valores={rol} onChange={setRol} />

        {pedirConfirmacion ? (
          <div style={{ marginBottom: '1rem' }}>
            <Alerta tipo="aviso">
              No encontramos una cuenta registrada con ese correo. ¿Deseás enviarle una invitación para que cree su cuenta en
              Acalud?
            </Alerta>
            <div style={{ display: 'flex', gap: '0.6rem' }}>
              <Boton variante="primario" cargando={enviando} onClick={() => void enviar(true)}>
                Sí, enviar invitación
              </Boton>
              <Boton variante="fantasma" onClick={() => setPedirConfirmacion(false)}>
                No, cambiar el correo
              </Boton>
            </div>
          </div>
        ) : (
          <Boton variante="primario" bloque cargando={enviando} type="submit">
            Enviar Invitación
          </Boton>
        )}
      </form>
    </Dialogo>
  );
}

/** A7: el Encargado confirma el rol; el miembro vuelve a "Invitado" para consentir (decisión V8). */
function DialogoRehabilitar({
  miembro,
  onCerrar,
  onConfirmar,
}: {
  miembro: MiembroPlantel | null;
  onCerrar: () => void;
  onConfirmar: (m: MiembroPlantel, rol: RolMiembro) => void;
}) {
  const [rol, setRol] = useState<string[]>(['docente']);
  useEffect(() => {
    if (miembro) setRol([miembro.rol]);
  }, [miembro]);

  return (
    <Dialogo
      abierto={miembro !== null}
      onCerrar={onCerrar}
      titulo="Rehabilitar acceso"
      acciones={
        <>
          <Boton variante="fantasma" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton variante="primario" onClick={() => miembro && onConfirmar(miembro, (rol[0] ?? 'docente') as RolMiembro)}>
            Enviar nueva invitación
          </Boton>
        </>
      }
    >
      <p>
        {miembro?.nombre ?? miembro?.email} va a recibir una nueva invitación y quedará habilitado cuando la acepte.
      </p>
      <GrupoOpciones id="rol_rehabilitar" leyenda="Rol institucional" tipo="radio" requerido opciones={OPCIONES_ROL} valores={rol} onChange={setRol} />
    </Dialogo>
  );
}
