import { type CanActivate, type ExecutionContext, ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import type { Request } from 'express';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/pg.module';
import type { RequestAutenticada } from './autenticado';

/**
 * Guard de autorización por rol (RN-001, CU-19): solo `role = 'admin'` puede pasar. Se compone
 * DESPUÉS de `AuthGuard` (`@UseGuards(AuthGuard, AdminGuard)`) — depende de que `req.autenticado`
 * ya esté resuelto, así que no vuelve a tocar la sesión.
 *
 * V91 · A1 del Backoffice (CU-30 a CU-36): un intento de una cuenta no admin deja constancia en
 * `audit_log` (`admin_access_denied`, módulo `backoffice`) antes del 403. Sin sesión sigue siendo 401
 * (lo corta `AuthGuard`) y no se audita. Si la auditoría falla, igual se responde 403: registrar no
 * puede abrir la puerta.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  private readonly log = new Logger(AdminGuard.name);

  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestAutenticada & Request>();
    if (req.autenticado?.es_admin) return true;

    if (req.autenticado !== undefined) {
      try {
        const ruta = (req.originalUrl ?? req.url).split('?')[0];
        await this.pool.query(
          `INSERT INTO audit_log (action, entity_type, entity_id, actor_user_id, new_values, ip, module)
           VALUES ('admin_access_denied', 'users', $1, $1, $2::jsonb, $3, 'backoffice')`,
          [req.autenticado.id, JSON.stringify({ metodo: req.method, ruta }), req.ip ?? null],
        );
      } catch (error) {
        this.log.error(`No se pudo auditar admin_access_denied: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    throw new ForbiddenException('Requiere rol de administrador');
  }
}
