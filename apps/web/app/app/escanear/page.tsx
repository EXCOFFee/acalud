"use client";

import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { IrA } from "@/components/guarda-movil";
import { SiteNav } from "@/components/site-nav";
import {
  Alerta,
  Boton,
  Campo,
  EstadoCarga,
  IconoEscanear,
  Insignia,
} from "@/components/ui";
import { CONDICION, UBICACION } from "@/app/institucion/ludoteca/ficha";
import {
  api,
  ApiError,
  type EjemplarPorCodigo,
  PROBLEMA_EJEMPLAR_NO_CORRESPONDE,
} from "@/lib/api";
import {
  destinoDeAccion,
  escanear,
  hayEscaner,
  normalizarCodigo,
} from "@/lib/escaner";
import {
  elegirEscuela,
  escuelaRecordada,
  recordarEscuela,
} from "@/lib/escuela-activa";
import { ES_MOVIL } from "@/lib/plataforma";

/**
 * RFM-04 / RNFM-04 / CU-22 A7 (V102) · Escanear la etiqueta de una caja (QR o Code 128, V98) o,
 * si no hay cámara, permiso o la etiqueta está dañada, escribir su código. El código lo valida el
 * servidor (V97) contra la ludoteca activa y devuelve qué se puede hacer con esa caja.
 */
export default function PantallaEscaner() {
  if (!ES_MOVIL) return <IrA destino="/" />;
  return <Escaner />;
}

const DIA = new Intl.DateTimeFormat("es-AR", {
  day: "numeric",
  month: "long",
  timeZone: "America/Argentina/Buenos_Aires",
});

type Aviso = { tipo: "error" | "aviso"; texto: string } | null;

function Escaner() {
  const router = useRouter();
  const [escuela, setEscuela] = useState<string | null>(null);
  const [conCamara] = useState(hayEscaner);
  const [escaneando, setEscaneando] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [manual, setManual] = useState("");
  const [errorManual, setErrorManual] = useState<string | undefined>(undefined);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [resultado, setResultado] = useState<EjemplarPorCodigo | null>(null);
  const campo = useRef<HTMLInputElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const abierto = useRef(false);

  useEffect(() => {
    api
      .contexto()
      .then((c) => {
        const pedida = new URLSearchParams(window.location.search).get(
          "institucion",
        );
        const elegida = elegirEscuela(
          c.escuelas.map((e) => e.id),
          pedida,
          escuelaRecordada(),
        );
        if (elegida === null) {
          router.replace("/app"); // sin escuela no hay ludoteca que consultar
          return;
        }
        recordarEscuela(elegida);
        setEscuela(elegida);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401)
          router.replace("/login");
        else
          setAviso({
            tipo: "error",
            texto:
              "No pudimos cargar tu escuela. Revisá la conexión e intentá de nuevo.",
          });
      });
  }, [router]);

  const consultar = useCallback(
    async (codigo: string): Promise<void> => {
      if (!escuela) return;
      setBuscando(true);
      setAviso(null);
      setResultado(null);
      try {
        setResultado(await api.ejemplarPorCodigo(escuela, codigo));
        requestAnimationFrame(() => titulo.current?.focus());
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        const ajeno =
          err instanceof ApiError &&
          err.problema.type === PROBLEMA_EJEMPLAR_NO_CORRESPONDE;
        setAviso({
          tipo: "error",
          // CU-22 A7: texto literal del caso de uso.
          texto: ajeno
            ? "Este ejemplar no corresponde a la ludoteca activa"
            : "No pudimos consultar la caja. Revisá la conexión e intentá de nuevo.",
        });
      } finally {
        setBuscando(false);
      }
    },
    [escuela, router],
  );

  const abrirCamara = useCallback(async (): Promise<void> => {
    setEscaneando(true);
    setAviso(null);
    const r = await escanear();
    setEscaneando(false);
    if (r.tipo === "codigo") {
      setManual(r.codigo);
      await consultar(r.codigo);
      return;
    }
    if (r.tipo === "ajeno") {
      setAviso({
        tipo: "aviso",
        texto:
          "Esa etiqueta no es de una caja de Acalud. Probá con la etiqueta de la tapa o escribí el código.",
      });
    } else if (r.fallo === "sin-permiso") {
      setAviso({
        tipo: "aviso",
        texto:
          "Para escanear, permití el uso de la cámara en los ajustes del teléfono (Aplicaciones › Acalud › Permisos). Mientras tanto, podés escribir el código de la caja.",
      });
    } else if (r.fallo === "fallo") {
      setAviso({
        tipo: "aviso",
        texto:
          "No pudimos leer la etiqueta. Probá de nuevo con más luz o escribí el código de la caja.",
      });
    }
    // Cancelado: no es un error; el foco vuelve al ingreso manual.
    campo.current?.focus();
  }, [consultar]);

  // «Escanear caja» abre la cámara directamente, una sola vez por visita a la pantalla.
  useEffect(() => {
    if (escuela && conCamara && !abierto.current) {
      abierto.current = true;
      void abrirCamara();
    }
  }, [escuela, conCamara, abrirCamara]);

  const enviarManual = (e: FormEvent): void => {
    e.preventDefault();
    const codigo = normalizarCodigo(manual);
    if (!codigo) {
      setErrorManual(
        "Escribí el código tal como figura en la etiqueta, por ejemplo ACL-0042.",
      );
      campo.current?.focus();
      return;
    }
    setErrorManual(undefined);
    void consultar(codigo);
  };

  const otraCaja = (): void => {
    setResultado(null);
    setManual("");
    if (conCamara) void abrirCamara();
    else requestAnimationFrame(() => campo.current?.focus()); // el formulario vuelve a aparecer en este render
  };

  return (
    <>
      <SiteNav />
      <main
        id="contenido"
        tabIndex={-1}
        className="contenedor inicio-movil escaner"
      >
        <h1>Escanear caja</h1>
        {resultado ? null : (
          <p className="escaner__ayuda">
            {conCamara
              ? "Apuntá la cámara a la etiqueta de la caja: sirve el código QR o el código de barras."
              : "Escribí el código que figura en la etiqueta de la caja."}
          </p>
        )}

        {escuela === null && aviso === null ? (
          <EstadoCarga>Preparando…</EstadoCarga>
        ) : null}

        <div aria-live="polite">
          {aviso ? <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta> : null}
        </div>

        {resultado && escuela ? (
          <section
            className="escaner__resultado tarjeta"
            aria-labelledby="t-caja"
          >
            <h2 id="t-caja" ref={titulo} tabIndex={-1}>
              {resultado.producto.titulo}
            </h2>
            {resultado.ejemplar ? (
              <>
                <p className="dato-num">Caja {resultado.ejemplar.codigo}</p>
                <p className="escaner__estado">
                  <Insignia
                    variante={
                      CONDICION[resultado.ejemplar.condicion]?.variante ?? "off"
                    }
                  >
                    {CONDICION[resultado.ejemplar.condicion]?.etiqueta ??
                      resultado.ejemplar.condicion}
                  </Insignia>
                  <span>
                    {UBICACION[resultado.ejemplar.ubicacion] ??
                      resultado.ejemplar.ubicacion}
                  </span>
                </p>
                {resultado.ejemplar.prestamo ? (
                  <p>
                    Prestada a{" "}
                    {resultado.ejemplar.prestamo.docente ?? "un docente"}, curso{" "}
                    {resultado.ejemplar.prestamo.curso}, desde el{" "}
                    {DIA.format(new Date(resultado.ejemplar.prestamo.desde))}.
                  </p>
                ) : null}
                {resultado.ejemplar.tickets_abiertos.length > 0 ? (
                  <p>
                    Tiene{" "}
                    {resultado.ejemplar.tickets_abiertos.length === 1
                      ? "una solicitud de servicio abierta"
                      : `${resultado.ejemplar.tickets_abiertos.length} solicitudes de servicio abiertas`}
                    .
                  </p>
                ) : null}
              </>
            ) : (
              <p>
                {resultado.mi_prestamo_id
                  ? "Tenés esta caja en préstamo."
                  : "Esta caja es de la ludoteca de tu escuela."}
              </p>
            )}
            <ul className="escaner__acciones">
              {resultado.acciones.map((a, i) => {
                const d = destinoDeAccion(a, escuela, resultado);
                return (
                  <li key={a}>
                    <Boton
                      variante={i === 0 ? "primario" : "fantasma"}
                      bloque
                      href={d.href}
                    >
                      {d.texto}
                    </Boton>
                  </li>
                );
              })}
            </ul>
            <Boton variante="fantasma" bloque onClick={otraCaja}>
              {conCamara ? "Escanear otra caja" : "Buscar otra caja"}
            </Boton>
          </section>
        ) : null}

        {conCamara && !resultado ? (
          <Boton
            bloque
            onClick={() => void abrirCamara()}
            cargando={escaneando}
            disabled={!escuela || escaneando || buscando}
          >
            <IconoEscanear size={28} />
            {escaneando ? "Escaneando…" : "Abrir la cámara"}
          </Boton>
        ) : null}

        {resultado ? null : (
          <form className="escaner__manual" onSubmit={enviarManual} noValidate>
            {conCamara ? (
              <h2 className="inicio-movil__subtitulo">
                ¿La etiqueta no se lee?
              </h2>
            ) : null}
            <Campo
              ref={campo}
              id="codigo-caja"
              etiqueta="Código de la caja"
              ayuda="Está impreso debajo del código de barras, por ejemplo ACL-0042."
              error={errorManual}
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              maxLength={60}
            />
            <Boton
              type="submit"
              variante={conCamara ? "fantasma" : "primario"}
              bloque
              cargando={buscando}
              disabled={!escuela || buscando}
            >
              Buscar la caja
            </Boton>
          </form>
        )}
      </main>
    </>
  );
}
