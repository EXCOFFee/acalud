'use client';

import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { Alerta, Boton } from '@/components/ui';
import { precioARS } from '@/components/site-nav';
import { api, type OpcionEnvio } from '@/lib/api';
import {
  borrarEnvioElegido,
  codigoPostalValido,
  guardarEnvioElegido,
  interpretarFalloEnvio,
  leerEnvioElegido,
  MENSAJE_CP_INVALIDO,
  MENSAJE_SIN_COBERTURA,
  plazoTexto,
  type FalloEnvio,
} from '@/lib/envio';

interface Props {
  /** Juegos a cotizar, con la cantidad que se va a comprar. */
  items: { product_id: string; quantity: number }[];
  /**
   * En el carrito el usuario elige una modalidad (paso 9) y se avisa a quien lo usa para mostrar el total
   * estimado; en la ficha solo se informan las opciones.
   */
  seleccionable?: boolean;
  /** Se llama con la opción elegida (o `null` si se invalida, A5). */
  onElegida?: (opcion: OpcionEnvio | null) => void;
}

/**
 * CU-11 · "Calcular Envío": código postal → opciones, costos y plazos, sin iniciar sesión. Sirve a la ficha
 * del juego y al carrito. Si cambian los ítems después de cotizar (A5), recalcula solo con el último código
 * postal para no mostrar una tarifa de un peso que ya no es el del carrito.
 */
export function CotizadorEnvio({ items, seleccionable = false, onElegida }: Props) {
  const uid = useId();
  const [cp, setCp] = useState('');
  const [errorCp, setErrorCp] = useState<string | null>(null);
  const [opciones, setOpciones] = useState<OpcionEnvio[] | null>(null);
  const [elegida, setElegida] = useState<OpcionEnvio['modalidad'] | null>(null);
  const [fallo, setFallo] = useState<FalloEnvio | null>(null);
  const [calculando, setCalculando] = useState(false);
  const cpCotizado = useRef<string | null>(null);
  const clave = items.map((i) => `${i.product_id}:${i.quantity}`).join(',');
  const claveCotizada = useRef<string | null>(null);

  async function cotizar(codigoPostal: string, preferida?: OpcionEnvio['modalidad']): Promise<void> {
    setFallo(null);
    setCalculando(true);
    try {
      const r = await api.calcularEnvio(codigoPostal, items);
      cpCotizado.current = codigoPostal;
      claveCotizada.current = clave;
      setOpciones(r.opciones);
      if (seleccionable) {
        // Mantiene la elección anterior si sigue disponible; si no, la más económica (ya viene primera).
        const sigue = r.opciones.find((o) => o.modalidad === preferida) ?? r.opciones[0] ?? null;
        setElegida(sigue?.modalidad ?? null);
        if (sigue) guardarEnvioElegido(codigoPostal, sigue);
        onElegida?.(sigue);
      }
    } catch (err) {
      setFallo(interpretarFalloEnvio(err));
      setOpciones(null);
      cpCotizado.current = null;
      if (seleccionable) {
        setElegida(null);
        borrarEnvioElegido();
        onElegida?.(null);
      }
    } finally {
      setCalculando(false);
    }
  }

  // Si ya había una elección guardada en esta sesión (volvió del checkout, por ejemplo), se retoma.
  useEffect(() => {
    if (!seleccionable || items.length === 0) return;
    const guardada = leerEnvioElegido();
    if (guardada) {
      setCp(guardada.codigo_postal);
      void cotizar(guardada.codigo_postal, guardada.modalidad);
    }
  }, []);

  // A5: el carrito cambió después de cotizar → se recalcula solo con el último código postal.
  useEffect(() => {
    if (cpCotizado.current === null || claveCotizada.current === clave) return;
    if (items.length === 0) {
      setOpciones(null);
      setElegida(null);
      cpCotizado.current = null;
      borrarEnvioElegido();
      onElegida?.(null);
      return;
    }
    void cotizar(cpCotizado.current, elegida ?? undefined);
  }, [clave]);

  function enviar(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    setOpciones(null);
    if (!codigoPostalValido(cp)) {
      setErrorCp(MENSAJE_CP_INVALIDO); // A1: no se llama al servidor
      return;
    }
    setErrorCp(null);
    void cotizar(cp.trim().toUpperCase(), elegida ?? undefined);
  }

  function elegir(modalidad: OpcionEnvio['modalidad']): void {
    setElegida(modalidad);
    const opcion = opciones?.find((o) => o.modalidad === modalidad) ?? null;
    if (opcion && cpCotizado.current) guardarEnvioElegido(cpCotizado.current, opcion);
    onElegida?.(opcion);
  }

  const idCp = `${uid}-cp`;
  return (
    <details className="ficha__envio" open={seleccionable || undefined}>
      <summary>Calcular envío</summary>
      <form onSubmit={enviar} noValidate>
        <label htmlFor={idCp}>Código postal</label>
        <div className="ficha__envio-fila">
          <input
            id={idCp}
            autoComplete="postal-code"
            placeholder="1856"
            maxLength={8}
            value={cp}
            aria-invalid={errorCp ? true : undefined}
            aria-describedby={errorCp ? `${idCp}-error` : undefined}
            onChange={(e) => {
              setCp(e.target.value);
              setErrorCp(null);
            }}
          />
          <Boton type="submit" variante="fantasma" cargando={calculando}>
            Calcular
          </Boton>
        </div>
        {errorCp ? (
          <p id={`${idCp}-error`} className="campo__error" role="alert">
            {errorCp}
          </p>
        ) : null}
      </form>

      {fallo ? (
        <div className="cotizador__fallo">
          <Alerta tipo={fallo.tipo === 'correo' ? 'aviso' : 'error'}>{fallo.mensaje}</Alerta>
          {fallo.reintentable && cp ? (
            <Boton variante="fantasma" onClick={() => void cotizar(cp.trim().toUpperCase(), elegida ?? undefined)} cargando={calculando}>
              Reintentar
            </Boton>
          ) : null}
        </div>
      ) : null}

      {opciones && opciones.length === 0 ? <Alerta tipo="aviso">{MENSAJE_SIN_COBERTURA}</Alerta> : null}

      {opciones && opciones.length > 0 ? (
        seleccionable ? (
          <fieldset className="cotizador__opciones" aria-busy={calculando}>
            <legend className="visually-hidden">Modalidad de envío</legend>
            {opciones.map((o) => (
              <label key={o.modalidad} className="cotizador__opcion">
                <input type="radio" name={`${uid}-modalidad`} checked={elegida === o.modalidad} onChange={() => elegir(o.modalidad)} />
                <span>
                  <strong>{o.nombre_servicio}</strong> · {o.costo === 0 ? 'Sin costo' : precioARS(o.costo)}
                  <span className="juego__meta">
                    {' '}
                    · {plazoTexto(o.plazo_estimado_dias)}
                    {o.bultos > 1 ? ` · ${o.bultos} bultos` : ''}
                  </span>
                  {o.direccion_retiro ? <span className="juego__meta checkout__retiro">{o.direccion_retiro}</span> : null}
                </span>
              </label>
            ))}
          </fieldset>
        ) : (
          <ul className="ficha__opciones-envio" aria-busy={calculando}>
            {opciones.map((o) => (
              <li key={o.modalidad}>
                <span>
                  {o.nombre_servicio} · {plazoTexto(o.plazo_estimado_dias)}
                  {o.bultos > 1 ? ` · ${o.bultos} bultos` : ''}
                  {o.direccion_retiro ? ` · ${o.direccion_retiro}` : ''}
                </span>
                <strong>{o.costo === 0 ? 'Sin costo' : precioARS(o.costo)}</strong>
              </li>
            ))}
          </ul>
        )
      ) : null}

      {opciones && opciones.length > 0 ? (
        <p className="juego__meta">Valor estimado: se confirma al finalizar la compra.</p>
      ) : null}
    </details>
  );
}
