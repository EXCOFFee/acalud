import { type CanActivate, type ExecutionContext, HttpException } from '@nestjs/common';
import type { Request } from 'express';

/**
 * Límite de intentos por origen (RNF-02: contención de abuso en el alta). Ventana fija en memoria:
 * alcanza para una sola instancia de la API (Render); si se escala a varias, se mueve a la base o
 * a un caché compartido. El tope se lee en cada pedido para poder ajustarlo sin redeploy de código.
 */
export function limiteDeTasa(opciones: { nombre: string; variableMax: string; maxPorDefecto: number; ventanaMs: number }): CanActivate {
  const contadores = new Map<string, { desde: number; cuenta: number }>();

  return {
    canActivate(contexto: ExecutionContext): boolean {
      const req = contexto.switchToHttp().getRequest<Request>();
      const max = Number(process.env[opciones.variableMax] ?? opciones.maxPorDefecto);
      const ahora = Date.now();
      const clave = `${opciones.nombre}:${req.ip ?? 'desconocida'}`;

      // Poda de ventanas vencidas para que el mapa no crezca sin límite.
      if (contadores.size > 5000) {
        for (const [k, v] of contadores) if (ahora - v.desde >= opciones.ventanaMs) contadores.delete(k);
      }

      const actual = contadores.get(clave);
      if (actual === undefined || ahora - actual.desde >= opciones.ventanaMs) {
        contadores.set(clave, { desde: ahora, cuenta: 1 });
        return true;
      }
      actual.cuenta += 1;
      if (actual.cuenta > max) {
        throw new HttpException(
          { title: 'Demasiados intentos', detail: 'Hiciste demasiados intentos seguidos. Probá de nuevo en un rato.' },
          429,
        );
      }
      return true;
    },
  };
}
