import { describe, expect, it } from 'vitest';
import { accionesPermitidas, avalElegible, eventoPublicacion, MENSAJE_MOTIVO_CORTO, validarMotivoOcultar } from '../../src/modules/comunidad/domain/moderacion-resena';

const b2b = { fuente: 'b2b_ludoteca' as const, institucionId: 'i1' };
const b2c = { fuente: 'b2c_order' as const, institucionId: null };

describe('CU-35 · acciones por estado', () => {
  it('reportada: aprobar u ocultar; con aval (V7) también revocar', () => {
    expect(accionesPermitidas({ estado: 'flagged', ...b2c, aval: false })).toEqual(['aprobar', 'ocultar']);
    expect(accionesPermitidas({ estado: 'flagged', ...b2b, aval: true })).toEqual(['aprobar', 'ocultar', 'revocar_aval']);
  });
  it('publicada B2B sin aval: ocultar u otorgar; B2C: solo ocultar', () => {
    expect(accionesPermitidas({ estado: 'published', ...b2b, aval: false })).toEqual(['ocultar', 'otorgar_aval']);
    expect(accionesPermitidas({ estado: 'published', ...b2c, aval: false })).toEqual(['ocultar']);
  });
  it('oculta: solo restituir', () => {
    expect(accionesPermitidas({ estado: 'hidden', ...b2b, aval: false })).toEqual(['restituir']);
    expect(accionesPermitidas({ estado: 'hidden', ...b2b, aval: false, revisionPendiente: false })).toEqual(['restituir']);
  });
  it('V118: oculta por datos de menores sin revisar: restituir o confirmar el ocultamiento', () => {
    expect(accionesPermitidas({ estado: 'hidden', ...b2c, aval: false, revisionPendiente: true })).toEqual(['restituir', 'ocultar']);
  });
});

describe('CU-35 · reglas', () => {
  it('RN-35.1: aval solo publicada + B2B + institución', () => {
    expect(avalElegible({ estado: 'published', ...b2b })).toBe(true);
    expect(avalElegible({ estado: 'flagged', ...b2b })).toBe(false);
    expect(avalElegible({ estado: 'published', ...b2c })).toBe(false);
    expect(avalElegible({ estado: 'published', fuente: 'b2b_ludoteca', institucionId: null })).toBe(false);
  });
  it('A6: motivo de 10 caracteres o más, con el texto del CU', () => {
    expect(validarMotivoOcultar(' corto ')).toBe(MENSAJE_MOTIVO_CORTO);
    expect(MENSAJE_MOTIVO_CORTO).toBe('Ingresá un motivo claro (mínimo 10 caracteres) para dejar constancia en auditoría y notificar al autor.');
    expect(validarMotivoOcultar('Lenguaje ofensivo o discriminatorio.')).toBeNull();
    expect(validarMotivoOcultar('x'.repeat(501))).toMatch(/500/);
  });
  it('V29: auditoría según el origen', () => {
    expect(eventoPublicacion('flagged')).toBe('review_approved');
    expect(eventoPublicacion('hidden')).toBe('review_published');
  });
});
