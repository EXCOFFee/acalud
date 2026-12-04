import type { CampoPi } from '@/lib/api';
import { NUCLEO_FIJO } from './comun';

/**
 * CU-25 paso 7 · "Vista Previa Docente" (RNF-01): el formulario como lo verá un docente en el
 * celular. Solo muestra: los controles están deshabilitados y no envían nada.
 */
export function VistaPreviaDocente({ titulo, campos }: { titulo: string; campos: CampoPi[] }) {
  return (
    <figure className="vista-previa-pi" aria-label="Vista previa del formulario del docente">
      <fieldset disabled style={{ border: 0, padding: 0, margin: 0 }}>
        <p style={{ fontWeight: 700, margin: '0 0 0.6rem' }}>{titulo.trim() || 'Cuestionario sin título'}</p>
        <p className="campo__ayuda" style={{ marginTop: 0 }}>
          Núcleo fijo: {NUCLEO_FIJO.join(' · ')}
        </p>
        {campos.map((c, i) => (
          <div key={`${c.clave}-${i}`} className="campo">
            <span className="campo__label">
              {c.etiqueta || `Campo ${i + 1}`}
              {c.obligatorio ? <span aria-hidden="true"> *</span> : null}
            </span>
            {c.tipo === 'scale_1_5' ? (
              <div style={{ display: 'flex', gap: '0.8rem' }}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <label key={n}>
                    <input type="radio" name={`vp-${i}`} /> {n}
                  </label>
                ))}
              </div>
            ) : c.tipo === 'boolean' ? (
              <div style={{ display: 'flex', gap: '0.8rem' }}>
                <label>
                  <input type="radio" name={`vp-${i}`} /> Sí
                </label>
                <label>
                  <input type="radio" name={`vp-${i}`} /> No
                </label>
              </div>
            ) : c.tipo === 'short_text' ? (
              <input className="campo__input" aria-label={c.etiqueta || `Campo ${i + 1}`} />
            ) : (
              <div style={{ display: 'grid', gap: '0.3rem' }}>
                {(c.opciones ?? []).map((o) => (
                  <label key={o}>
                    <input type={c.tipo === 'single_choice' ? 'radio' : 'checkbox'} name={`vp-${i}`} /> {o}
                  </label>
                ))}
              </div>
            )}
          </div>
        ))}
      </fieldset>
    </figure>
  );
}
