import { describe, expect, it } from 'vitest';
import { esDestinoReservado } from '../../src/platform/email/destino-reservado';

describe('V119 · destinos reservados (RFC 2606 / RFC 6761)', () => {
  it.each([
    'docente@acalud.test',
    'admin@demo.acalud.test',
    'Alguien@Escuela.TEST',
    'x@algo.example',
    'x@nada.invalid',
    'x@localhost',
    'x@example.com',
    'x@correo.example.org',
    'x@acalud.test.',
  ])('%s no se envía', (email) => {
    expect(esDestinoReservado(email)).toBe(true);
  });

  it.each(['maria@escuela.edu.ar', 'x@gmail.com', 'x@testing.com', 'x@example.com.ar', 'x@mi-example.com', 'sin-arroba', 'x@'])(
    '%s sigue el camino normal',
    (email) => {
      expect(esDestinoReservado(email)).toBe(false);
    },
  );
});
