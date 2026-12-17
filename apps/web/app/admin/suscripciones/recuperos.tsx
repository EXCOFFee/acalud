'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alerta, Boton, Campo, Dialogo, EstadoCarga, EstadoError, Insignia, Paginacion, Selector, Tabla, type ColumnaTabla } from '@/components/ui';
import { precioARS } from '@/components/site-nav';
import { api, ApiError, type RecuperoDetalle, type RecuperoFila } from '@/lib/api';
import { ESTADOS_SUSCRIPCION, ESTADOS_TICKET, fechaCalendario } from '@/lib/cotizaciones';

const TAMANIO = 20;
type Item = RecuperoDetalle['items'][number];
type Condicion = 'intact' | 'incomplete' | 'damaged' | 'missing';
const CONDICIONES: Record<Condicion, string> = { intact: 'Intacto', incomplete: 'Incompleto', damaged: 'Dañado', missing: 'Faltante' };

/** CU-34 · Pestaña "Recuperos y Cierres" con el avance de conciliación (paso 3, A5). */
export function PestanaRecuperos() {
  const [pagina, setPagina] = useState(1);
  const [res, setRes] = useState<{ datos: RecuperoFila[]; total: number } | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [abierto, setAbierto] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);

  const cargar = useCallback((): void => {
    setEstado('cargando');
    api
      .listarRecuperos({ pagina, tamanio: TAMANIO })
      .then((r) => {
        setRes({ datos: r.datos, total: r.paginacion.total });
        setEstado('ok');
      })
      .catch(() => setEstado('error'));
  }, [pagina]);

  useEffect(() => cargar(), [cargar]);

  const columnas: ColumnaTabla<RecuperoFila>[] = [
    { clave: 'institucion', encabezado: 'Institución', ajustar: true, render: (r) => r.institucion },
    { clave: 'suscripcion', encabezado: 'Suscripción', render: (r) => ESTADOS_SUSCRIPCION[r.estado_suscripcion]?.etiqueta ?? r.estado_suscripcion },
    { clave: 'ticket', encabezado: 'Acta', render: (r) => <Insignia variante={ESTADOS_TICKET[r.estado_ticket]!.variante}>{ESTADOS_TICKET[r.estado_ticket]!.etiqueta}</Insignia> },
    { clave: 'retiro', encabezado: 'Retiro', render: (r) => (r.fecha_retiro ? fechaCalendario(r.fecha_retiro) : 'Sin coordinar') },
    {
      clave: 'avance',
      encabezado: 'Conciliación',
      render: (r) => (
        <span style={{ display: 'inline-flex', gap: '0.5rem', alignItems: 'center' }}>
          <progress max={Math.max(r.total, 1)} value={r.verificados} aria-label={`Conciliación de ${r.institucion}`} />
          {r.verificados} / {r.total}
        </span>
      ),
    },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (r) => (
        <Boton variante={r.estado_ticket === 'closed' ? 'fantasma' : 'primario'} aria-label={`Abrir el acta de ${r.institucion}`} onClick={() => setAbierto(r.ticket_id)}>
          {r.estado_ticket === 'closed' ? 'Ver acta' : 'Conciliar'}
        </Boton>
      ),
    },
  ];

  return (
    <>
      {exito ? <Alerta tipo="ok">{exito}</Alerta> : null}
      {estado === 'cargando' ? <EstadoCarga>Cargando recuperos…</EstadoCarga> : null}
      {estado === 'error' ? <EstadoError titulo="No pudimos cargar los recuperos" /> : null}
      {estado === 'ok' && res ? (
        res.datos.length === 0 ? (
          <Alerta tipo="aviso">No hay recuperos pendientes. Aparecen cuando una escuela solicita la baja.</Alerta>
        ) : (
          <>
            <Tabla titulo="Actas de recupero" columnas={columnas} filas={res.datos} claveFila={(r) => r.ticket_id} />
            <Paginacion pagina={pagina} tamanio={TAMANIO} total={res.total} onCambiar={setPagina} />
          </>
        )
      ) : null}
      {abierto ? (
        <Acta
          key={abierto}
          id={abierto}
          onCerrar={() => setAbierto(null)}
          onCambio={(m) => {
            if (m) setExito(m);
            cargar();
          }}
        />
      ) : null}
    </>
  );
}

function Acta({ id, onCerrar, onCambio }: { id: string; onCerrar: () => void; onCambio: (m: string | null) => void }) {
  const [d, setD] = useState<RecuperoDetalle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fecha, setFecha] = useState('');
  const [verificando, setVerificando] = useState<Item | null>(null);
  const [condicion, setCondicion] = useState<Condicion | ''>('');
  const [cargo, setCargo] = useState('0');
  const [notas, setNotas] = useState('');

  const cargar = useCallback(async (): Promise<void> => {
    try {
      const r = await api.verRecupero(id);
      setD(r);
      setFecha(r.fecha_retiro ?? '');
    } catch {
      setError('No pudimos abrir el acta.');
    }
  }, [id]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const msg = (err: unknown, porDefecto: string): string => (err instanceof ApiError ? (err.problema.detail ?? porDefecto) : 'No pudimos conectar.');

  async function coordinar(): Promise<void> {
    setError(null);
    try {
      await api.coordinarRetiro(id, fecha);
      onCambio(null);
      await cargar();
    } catch (err) {
      setError(msg(err, 'No pudimos coordinar el retiro.'));
    }
  }

  async function verificar(): Promise<void> {
    if (!verificando) return;
    if (!condicion) {
      setError('Elegí el estado en que llegó el ejemplar.');
      return;
    }
    const monto = Number(cargo || '0');
    if (!(monto >= 0)) {
      setError('El cargo no puede ser negativo.');
      return;
    }
    setError(null);
    try {
      await api.verificarItemActa(id, verificando.id, { condicion, cargo: monto, notas: notas.trim() || null });
      setVerificando(null);
      onCambio(null);
      await cargar();
    } catch (err) {
      setError(msg(err, 'No pudimos verificar el ejemplar.'));
    }
  }

  async function cerrar(): Promise<void> {
    setError(null);
    try {
      const r = await api.cerrarSuscripcionConActa(id);
      onCambio(`Suscripción cerrada: se conciliaron ${r.ejemplares} ejemplares y se envió el Acta de Recupero a la escuela (cargos: ${precioARS(r.cargo_total)}).`);
      onCerrar();
    } catch (err) {
      setError(msg(err, 'No pudimos cerrar la suscripción.')); // RN-11: informa cuántos restan
    }
  }

  const enCurso = d?.estado_ticket === 'in_progress';
  const completo = d !== null && d.verificados === d.total && d.ejemplares_vinculados === 0;

  const columnas: ColumnaTabla<Item>[] = [
    { clave: 'codigo', encabezado: 'Código', render: (i) => <span translate="no">{i.codigo}</span> },
    { clave: 'titulo', encabezado: 'Juego', ajustar: true, render: (i) => i.titulo },
    {
      clave: 'estado',
      encabezado: 'Recibido',
      render: (i) => (i.condicion_recibida ? <Insignia variante={i.condicion_recibida === 'intact' ? 'ok' : 'off'}>{CONDICIONES[i.condicion_recibida]}</Insignia> : 'Pendiente'),
    },
    { clave: 'cargo', encabezado: 'Cargo', alinear: 'derecha', render: (i) => (i.verificado_en ? precioARS(i.cargo) : '—') },
    { clave: 'notas', encabezado: 'Notas', ajustar: true, render: (i) => i.notas ?? '—' },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (i) =>
        !i.verificado_en && enCurso ? (
          <Boton
            variante="fantasma"
            aria-label={`Verificar ${i.codigo}`}
            onClick={() => {
              setCondicion('');
              setCargo('0');
              setNotas('');
              setVerificando(i);
            }}
          >
            Verificar
          </Boton>
        ) : null,
    },
  ];

  return (
    <Dialogo abierto onCerrar={onCerrar} titulo={d ? `Acta de Recupero · ${d.institucion}` : 'Acta de Recupero'} ancho="ancho">
      {d === null && !error ? <EstadoCarga>Cargando…</EstadoCarga> : null}
      {error ? <Alerta tipo="error">{error}</Alerta> : null}
      {d ? (
        <>
          <p style={{ marginTop: 0 }}>
            Presupuesto #{d.numero_presupuesto} · conciliación <strong>{d.verificados} de {d.total}</strong>
            {d.ejemplares_vinculados > 0 ? ` · ${d.ejemplares_vinculados} ejemplares todavía vinculados` : ''}
          </p>
          {d.estado_ticket !== 'closed' && !enCurso ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'flex-end' }}>
              <div style={{ maxWidth: '12rem' }}>
                <Campo id="ret_fecha" etiqueta="Fecha del retiro" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
              </div>
              <div style={{ marginBottom: '1rem' }}>
                <Boton variante="primario" disabled={!fecha} onClick={() => void coordinar()}>
                  Coordinar retiro
                </Boton>
              </div>
            </div>
          ) : null}
          <Tabla titulo="Ejemplares del acta" columnas={columnas} filas={d.items} claveFila={(i) => i.id} />
          {d.estado_ticket !== 'closed' ? (
            <div className="dialogo__acciones">
              <Boton variante="primario" disabled={!enCurso || !completo} onClick={() => void cerrar()}>
                Emitir Acta y Cerrar Suscripción
              </Boton>
            </div>
          ) : null}
          {d.estado_ticket !== 'closed' && enCurso && !completo ? (
            <p className="campo__ayuda" style={{ textAlign: 'right' }}>
              Se habilita con todos los ejemplares verificados.
            </p>
          ) : null}
        </>
      ) : null}

      <Dialogo
        abierto={verificando !== null}
        onCerrar={() => setVerificando(null)}
        titulo={`Verificar ${verificando?.codigo ?? ''}`}
        acciones={
          <>
            <Boton variante="fantasma" onClick={() => setVerificando(null)}>
              Cancelar
            </Boton>
            <Boton variante="primario" onClick={() => void verificar()}>
              Guardar verificación
            </Boton>
          </>
        }
      >
        <Selector id="ver_condicion" etiqueta="Estado en que llegó *" value={condicion} onChange={(e) => setCondicion(e.target.value as Condicion)} autoFocus>
          <option value="">Elegí un estado</option>
          {(Object.keys(CONDICIONES) as Condicion[]).map((k) => (
            <option key={k} value={k}>
              {CONDICIONES[k]}
            </option>
          ))}
        </Selector>
        <p className="campo__ayuda" style={{ marginTop: '-0.4rem' }}>
          Intacto vuelve al depósito; incompleto o dañado va a mantenimiento; faltante es baja definitiva.
        </p>
        <Campo id="ver_cargo" etiqueta="Cargo por reposición (ARS)" type="number" min={0} step="0.01" inputMode="decimal" value={cargo} onChange={(e) => setCargo(e.target.value)} />
        <div className="campo">
          <label className="campo__label" htmlFor="ver_notas">
            Notas
          </label>
          <textarea id="ver_notas" className="campo__input" rows={2} maxLength={2000} value={notas} onChange={(e) => setNotas(e.target.value)} />
        </div>
      </Dialogo>
    </Dialogo>
  );
}
