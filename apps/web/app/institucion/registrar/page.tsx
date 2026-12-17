'use client';

import { type ChangeEvent, type FormEvent, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, GrupoOpciones, useToast } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError } from '@/lib/api';
import { EJEMPLO_CUIT, MENSAJES_CUIT, motivoCuitInvalido } from '@/lib/cuit';
import { NIVELES_B2B } from '@/lib/institucion';

// Mensajes literales de CU-16 (v2).
const MSJ_OBLIGATORIOS = 'Completá todos los campos obligatorios y seleccioná al menos un nivel educativo.'; // A2
const MSJ_EMAIL = 'Ingresá un correo electrónico institucional válido.'; // A4
const MSJ_EXITO =
  '¡Institución registrada con éxito! Ya podés solicitar una cotización de ludoteca y gestionar tu plantel docente.'; // paso 9

type CampoTexto =
  | 'nombre_legal'
  | 'identificador_tributario'
  | 'email_institucional'
  | 'calle'
  | 'numero'
  | 'localidad'
  | 'provincia'
  | 'codigo_postal'
  | 'telefono'
  | 'entidad_facturacion';

type Errores = Partial<Record<CampoTexto | 'tipo_gestion' | 'niveles', string>>;

// Orden del DOM = orden de foco al fallar la validación (Modern Web Guidance, forms §4).
const ORDEN_FOCO: (keyof Errores)[] = [
  'nombre_legal',
  'identificador_tributario',
  'tipo_gestion',
  'niveles',
  'calle',
  'numero',
  'localidad',
  'provincia',
  'codigo_postal',
  'email_institucional',
];

export default function RegistrarInstitucionPage() {
  const router = useRouter();
  const { notificar } = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const [datos, setDatos] = useState<Record<CampoTexto, string>>({
    nombre_legal: '',
    identificador_tributario: '',
    email_institucional: '',
    calle: '',
    numero: '',
    localidad: '',
    provincia: '',
    codigo_postal: '',
    telefono: '',
    entidad_facturacion: '',
  });
  const [tipoGestion, setTipoGestion] = useState<string[]>([]);
  const [niveles, setNiveles] = useState<string[]>([]);
  const [errores, setErrores] = useState<Errores>({});
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Quita el error de un campo (con exactOptionalPropertyTypes no se asigna `undefined`).
  const limpiarError = (campo: keyof Errores): void =>
    setErrores((er) => {
      if (!er[campo]) return er;
      const resto = { ...er };
      delete resto[campo];
      return resto;
    });

  // Al escribir se limpia el error de ese campo; no se valida mientras se tipea (forms §4).
  const set =
    (campo: CampoTexto) =>
    (e: ChangeEvent<HTMLInputElement>): void => {
      setDatos((d) => ({ ...d, [campo]: e.target.value }));
      limpiarError(campo);
    };

  function validar(): Errores {
    const er: Errores = {};
    const obligatorios: CampoTexto[] = [
      'nombre_legal',
      'calle',
      'numero',
      'localidad',
      'provincia',
      'codigo_postal',
      'email_institucional',
    ];
    for (const c of obligatorios) if (datos[c].trim() === '') er[c] = MSJ_OBLIGATORIOS;
    // A3 · V148: el mensaje dice si falla la cantidad de dígitos o el dígito verificador.
    const motivoCuit = motivoCuitInvalido(datos.identificador_tributario);
    if (motivoCuit) er.identificador_tributario = MENSAJES_CUIT[motivoCuit];
    if (tipoGestion.length === 0) er.tipo_gestion = MSJ_OBLIGATORIOS;
    if (niveles.length === 0) er.niveles = MSJ_OBLIGATORIOS;
    if (datos.email_institucional.trim() !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.email_institucional.trim())) {
      er.email_institucional = MSJ_EMAIL;
    }
    return er;
  }

  function enfocarPrimerError(er: Errores): void {
    const primero = ORDEN_FOCO.find((c) => er[c]);
    if (!primero) return;
    // Los grupos (fieldset) tienen tabIndex -1; los campos de texto usan su propio id.
    const id = primero === 'identificador_tributario' ? 'cuit' : primero;
    formRef.current?.querySelector<HTMLElement>(`#${id}`)?.focus();
  }

  async function enviar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);
    const er = validar();
    setErrores(er);
    if (Object.values(er).some(Boolean)) {
      enfocarPrimerError(er);
      return;
    }
    setEnviando(true);
    try {
      await api.registrarInstitucion({
        nombre_legal: datos.nombre_legal.trim(),
        identificador_tributario: datos.identificador_tributario.trim(),
        tipo_gestion: tipoGestion[0] as 'estatal' | 'privada',
        niveles,
        email_institucional: datos.email_institucional.trim(),
        domicilio: {
          calle: datos.calle.trim(),
          numero: datos.numero.trim(),
          localidad: datos.localidad.trim(),
          provincia: datos.provincia.trim(),
          codigo_postal: datos.codigo_postal.trim(),
        },
        telefono: datos.telefono.trim() || null,
        entidad_facturacion: datos.entidad_facturacion.trim() || null,
      });
      notificar(MSJ_EXITO, 'ok');
      router.push('/institucion');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          // A1 / A8: sin sesión o vencida → login recordando la ruta de retorno.
          router.push('/login?volver=/institucion/registrar');
          return;
        }
        // 403 (cuenta sin verificar), 409 (A5/A6) y 422 (A7): el servidor manda el texto del CU.
        setError(err.problema.detail ?? 'No pudimos completar el registro en este momento. Intentá nuevamente.');
      } else {
        // A8: falla de conectividad. Los datos cargados se conservan.
        setError('No pudimos completar el registro en este momento. Intentá nuevamente.');
      }
      setEnviando(false);
    }
  }

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '2.2rem', maxWidth: '640px' }}>
        <p className="eyebrow">Ludotecas institucionales</p>
        <h1 id="titulo-registro" style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 0.3rem' }}>
          Registrá tu institución
        </h1>
        <p style={{ color: 'var(--tinta-suave)', marginBottom: '1.3rem' }}>
          Quedás como encargado de la institución: vas a poder solicitar una cotización de ludoteca y
          gestionar tu plantel docente. Los campos con * son obligatorios.
        </p>

        <form ref={formRef} onSubmit={enviar} noValidate aria-labelledby="titulo-registro">
          {error ? <Alerta tipo="error">{error}</Alerta> : null}

          <Campo
            id="nombre_legal"
            etiqueta="Nombre legal / Denominación del establecimiento *"
            required
            autoComplete="organization"
            value={datos.nombre_legal}
            onChange={set('nombre_legal')}
            error={errores.nombre_legal}
          />
          <Campo
            id="cuit"
            etiqueta="CUIT *"
            required
            autoComplete="off"
            spellCheck={false}
            inputMode="numeric"
            maxLength={13}
            placeholder={EJEMPLO_CUIT}
            ayuda="11 dígitos, con o sin guiones (XX-XXXXXXXX-X)."
            value={datos.identificador_tributario}
            onChange={set('identificador_tributario')}
            error={errores.identificador_tributario}
          />

          <GrupoOpciones
            id="tipo_gestion"
            leyenda="Tipo de gestión"
            tipo="radio"
            requerido
            opciones={[
              { valor: 'estatal', etiqueta: 'Estatal' },
              { valor: 'privada', etiqueta: 'Privada' },
            ]}
            valores={tipoGestion}
            onChange={(v) => {
              setTipoGestion(v);
              limpiarError('tipo_gestion');
            }}
            error={errores.tipo_gestion}
          />

          <GrupoOpciones
            id="niveles"
            leyenda="Niveles educativos que ofrece"
            tipo="checkbox"
            requerido
            ayuda="Elegí uno o más. Las ludotecas están disponibles para Inicial, Primaria y Secundaria."
            opciones={NIVELES_B2B.map((n) => ({ valor: n, etiqueta: n }))}
            valores={niveles}
            onChange={(v) => {
              setNiveles(v);
              limpiarError('niveles');
            }}
            error={errores.niveles}
          />

          <Campo
            id="calle"
            etiqueta="Calle *"
            required
            autoComplete="address-line1"
            value={datos.calle}
            onChange={set('calle')}
            error={errores.calle}
          />
          <Campo id="numero" etiqueta="Número *" required value={datos.numero} onChange={set('numero')} error={errores.numero} />
          <Campo
            id="localidad"
            etiqueta="Localidad *"
            required
            autoComplete="address-level2"
            value={datos.localidad}
            onChange={set('localidad')}
            error={errores.localidad}
          />
          <Campo
            id="provincia"
            etiqueta="Provincia *"
            required
            autoComplete="address-level1"
            value={datos.provincia}
            onChange={set('provincia')}
            error={errores.provincia}
          />
          <Campo
            id="codigo_postal"
            etiqueta="Código postal *"
            required
            autoComplete="postal-code"
            value={datos.codigo_postal}
            onChange={set('codigo_postal')}
            error={errores.codigo_postal}
          />

          <Campo
            id="email_institucional"
            etiqueta="Correo electrónico institucional *"
            type="email"
            required
            autoComplete="email"
            spellCheck={false}
            value={datos.email_institucional}
            onChange={set('email_institucional')}
            error={errores.email_institucional}
          />
          <Campo
            id="telefono"
            etiqueta="Teléfono de contacto (opcional)"
            type="tel"
            autoComplete="tel"
            value={datos.telefono}
            onChange={set('telefono')}
          />
          <Campo
            id="entidad_facturacion"
            etiqueta="Entidad de facturación / Cooperadora Escolar (opcional)"
            autoComplete="off"
            ayuda={
              tipoGestion[0] === 'estatal'
                ? 'Sugerido para escuelas de gestión estatal: a esta entidad se emite el presupuesto.'
                : 'A esta entidad se emite el presupuesto formal.'
            }
            value={datos.entidad_facturacion}
            onChange={set('entidad_facturacion')}
          />

          <Boton variante="primario" bloque cargando={enviando} type="submit">
            Registrar Institución
          </Boton>
        </form>
      </main>
    </>
  );
}
