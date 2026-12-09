import { type CanActivate, type ExecutionContext, HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';

/**
 * Límite de intentos por origen (RNF-02: contención de abuso en el alta). Ventana fija en memoria:
 * alcanza para una sola instancia de la API (Render); si se escala a varias, se mueve a la base o
 * a un caché compartido. El tope se lee en cada pedido para poder ajustarlo sin redeploy de código.
 */
export function limiteDeTasa(opciones: {
  nombre: string;
  variableMax: string;
  maxPorDefecto: number;
  ventanaMs: number;
  /** Qué se cuenta: por defecto la IP. Si devuelve `null` el pedido no se limita (p. ej. correo ausente). */
  clave?: (req: Request) => string | null;
  /** Texto del 429; por defecto uno genérico. */
  detalle?: string;
}): CanActivate {
  const contadores = new Map<string, { desde: number; cuenta: number }>();

  return {
    canActivate(contexto: ExecutionContext): boolean {
      const req = contexto.switchToHttp().getRequest<Request>();
      const max = Number(process.env[opciones.variableMax] ?? opciones.maxPorDefecto);
      const ahora = Date.now();
      const origen = opciones.clave ? opciones.clave(req) : (req.ip ?? 'desconocida');
      if (origen === null) return true;
      const clave = `${opciones.nombre}:${origen}`;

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
        // RFC 9110 §10.2.3: segundos hasta que se abre la ventana siguiente, para que el cliente no reintente a ciegas.
        const segundos = Math.max(1, Math.ceil((actual.desde + opciones.ventanaMs - ahora) / 1000));
        contexto.switchToHttp().getResponse<Response>().setHeader('Retry-After', String(segundos));
        throw new HttpException(
          { title: 'Demasiados intentos', detail: opciones.detalle ?? 'Hiciste demasiados intentos seguidos. Probá de nuevo en un rato.' },
          429,
        );
      }
      return true;
    },
  };
}
