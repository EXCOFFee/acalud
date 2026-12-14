import { describe, expect, it } from 'vitest';
import { estiloTapa } from './tapa-juego';

describe('estiloTapa (V127)', () => {
  it('usa la primera materia que tiene dibujo', () => {
    expect(estiloTapa(['Música', 'Matemática']).motivo).toBe('notas');
    expect(estiloTapa(['Materia inventada', 'Lengua']).motivo).toBe('letras');
  });

  it('sin materias conocidas cae en la tapa genérica (el dado)', () => {
    expect(estiloTapa(undefined).motivo).toBe('dado');
    expect(estiloTapa([]).motivo).toBe('dado');
    expect(estiloTapa(['Otra']).motivo).toBe('dado');
  });

  it('todos los fondos dejan el dibujo blanco con contraste 4,5:1 o más', () => {
    const luminancia = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      }) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const materias = ['Matemática', 'Lengua', 'Ciencias Naturales', 'Ciencias Sociales', 'Programación', 'Arte', 'Música', 'Inglés', 'Educación Física', 'x'];
    for (const m of materias) {
      const contraste = 1.05 / (luminancia(estiloTapa([m]).fondo) + 0.05);
      expect(contraste, m).toBeGreaterThanOrEqual(4.5);
    }
  });
});
