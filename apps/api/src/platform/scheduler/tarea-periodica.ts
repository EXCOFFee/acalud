import { Logger } from '@nestjs/common';
import type { Pool } from 'pg';

/**
 * Tarea periódica en el propio proceso (ADR-005: un solo servicio, igual que el worker del outbox).
 * Un bloqueo asesor de PostgreSQL (`pg_try_advisory_lock`) garantiza que, aunque haya dos instancias
 * de la API, solo una ejecute la tarea a la vez; la otra salta esa vuelta. Si `ejecutar` falla, se
 * registra y la tarea sigue viva para la próxima vuelta.
 */
export function programarTarea(opciones: {
  nombre: string;
  pool: Pool;
  /** Identificador único del bloqueo asesor (entero). */
  claveBloqueo: number;
  intervaloMs: number;
  /** Espera antes de la primera vuelta tras el arranque. */
  primeraEnMs: number;
  ejecutar: () => Promise<void>;
}): () => void {
  const log = new Logger(`Tarea:${opciones.nombre}`);
  let corriendo = false;

  const vuelta = async (): Promise<void> => {
    if (corriendo) return;
    corriendo = true;
    const client = await opciones.pool.connect().catch(() => null);
    if (client === null) {
      corriendo = false;
      return;
    }
    try {
      const r = await client.query<{ ok: boolean }>('SELECT pg_try_advisory_lock($1) AS ok', [opciones.claveBloqueo]);
      if (r.rows[0]?.ok !== true) return;
      try {
        await opciones.ejecutar();
      } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [opciones.claveBloqueo]);
      }
    } catch (error) {
      log.error(error instanceof Error ? error.message : String(error));
    } finally {
      client.release();
      corriendo = false;
    }
  };

  const inicio = setTimeout(() => {
    void vuelta();
  }, opciones.primeraEnMs);
  const timer = setInterval(() => {
    void vuelta();
  }, opciones.intervaloMs);
  // No mantener vivo el proceso solo por estas tareas.
  inicio.unref();
  timer.unref();
  return () => {
    clearTimeout(inicio);
    clearInterval(timer);
  };
}
