'use client';

import { Campo, GrupoOpciones, Selector } from '@/components/ui';
import type { FormularioSesion, ValorRespuestaPi } from '@/lib/api';

type CampoSesion = FormularioSesion['plantilla']['campos'][number];

/**
 * CU-26 paso 4, sección 2 · Cada pregunta del PI según su tipo (RN-25.1). MWG forms: hasta 5
 * opciones excluyentes como radios visibles; más, en un <select>; varias, con casillas.
 */
export function PreguntaPi({
  campo,
  valor,
  onChange,
  error,
}: {
  campo: CampoSesion;
  valor: ValorRespuestaPi;
  onChange: (v: ValorRespuestaPi) => void;
  error?: string | undefined;
}) {
  const id = `pi-${campo.id}`;
  const etiqueta = `${campo.etiqueta}${campo.obligatorio ? ' *' : ''}`;
  switch (campo.tipo) {
    case 'scale_1_5':
      return (
        <GrupoOpciones
          id={id}
          leyenda={campo.etiqueta}
          tipo="radio"
          requerido={campo.obligatorio}
          opciones={['1', '2', '3', '4', '5'].map((n) => ({ valor: n, etiqueta: n }))}
          valores={typeof valor === 'number' ? [String(valor)] : []}
          onChange={(v) => onChange(v[0] ? Number(v[0]) : null)}
          ayuda="1 = muy bajo · 5 = muy alto"
          error={error}
        />
      );
    case 'boolean':
      return (
        <GrupoOpciones
          id={id}
          leyenda={campo.etiqueta}
          tipo="radio"
          requerido={campo.obligatorio}
          opciones={[
            { valor: 'si', etiqueta: 'Sí' },
            { valor: 'no', etiqueta: 'No' },
          ]}
          valores={valor === true ? ['si'] : valor === false ? ['no'] : []}
          onChange={(v) => onChange(v[0] === 'si' ? true : v[0] === 'no' ? false : null)}
          error={error}
        />
      );
    case 'single_choice': {
      const opciones = campo.opciones ?? [];
      return opciones.length <= 5 ? (
        <GrupoOpciones
          id={id}
          leyenda={campo.etiqueta}
          tipo="radio"
          requerido={campo.obligatorio}
          opciones={opciones.map((o) => ({ valor: o, etiqueta: o }))}
          valores={typeof valor === 'string' ? [valor] : []}
          onChange={(v) => onChange(v[0] ?? null)}
          error={error}
        />
      ) : (
        <Selector id={id} etiqueta={etiqueta} value={typeof valor === 'string' ? valor : ''} onChange={(e) => onChange(e.target.value || null)} error={error}>
          <option value="">Elegí una opción</option>
          {opciones.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </Selector>
      );
    }
    case 'multi_choice':
      return (
        <GrupoOpciones
          id={id}
          leyenda={campo.etiqueta}
          tipo="checkbox"
          requerido={campo.obligatorio}
          opciones={(campo.opciones ?? []).map((o) => ({ valor: o, etiqueta: o }))}
          valores={Array.isArray(valor) ? valor : []}
          onChange={(v) => onChange(v)}
          ayuda="Podés marcar varias."
          error={error}
        />
      );
    case 'short_text':
      return (
        <Campo
          id={id}
          etiqueta={etiqueta}
          maxLength={500}
          autoComplete="off"
          ayuda="Sin nombres ni datos de alumnos."
          value={typeof valor === 'string' ? valor : ''}
          onChange={(e) => onChange(e.target.value)}
          error={error}
        />
      );
  }
}
