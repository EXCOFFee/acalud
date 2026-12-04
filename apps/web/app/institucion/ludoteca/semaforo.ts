import type { JuegoLudoteca } from '@/lib/api';

/** Paso 4: semáforo de disponibilidad (texto + color, nunca solo color). */
export function semaforo(j: Pick<JuegoLudoteca, 'disponibles' | 'prestados' | 'total'>): { texto: string; clase: string } {
  if (j.disponibles > 0) return { texto: `${j.disponibles} ${j.disponibles === 1 ? 'disponible' : 'disponibles'} para pedir`, clase: 'semaforo semaforo--verde' };
  if (j.prestados > 0) return { texto: 'Todos prestados — 0 disponibles', clase: 'semaforo semaforo--ambar' };
  return { texto: 'En revisión/mantenimiento', clase: 'semaforo semaforo--gris' };
}
