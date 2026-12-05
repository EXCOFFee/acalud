// Textos literales del CU-08.
export const ROTULO_PROPIA = 'Producción Propia Acalud';
export const ROTULO_ALIADA = 'Editorial Argentina Aliada';
export const NO_DISPONIBLE = 'La editorial solicitada no se encuentra disponible';
export const PROXIMAMENTE = 'Próximamente incorporaremos los juegos de esta editorial a nuestra tienda. Guardala en favoritos para enterarte primero.';

export function juegosTexto(cantidad: number): string {
  return cantidad === 1 ? '1 juego disponible' : `${cantidad} juegos disponibles`;
}
