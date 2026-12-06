import type { Pool, PoolClient } from 'pg';
import type {
  TipoTokenDeUso,
  TokenDeUsoNuevo,
  TokenPendiente,
  TokenRepository,
  TokenVigente,
} from '../../domain/ports/unidad-de-trabajo';

type Ejecutor = Pool | PoolClient;

/** El dominio todavía nombra los propósitos en español; el esquema usa `token_purpose`. */
const PROPOSITO: Record<TipoTokenDeUso, string> = {
  verificacion_email: 'email_verification',
  recuperacion_password: 'password_reset',
  cambio_email: 'email_change',
};

/**
 * Tokens de un solo uso (`auth_tokens`, CU-04 v2): verificación de correo,
 * recuperación de contraseña y cambio de correo comparten mecánica y se distinguen por
 * `token_type`. El testigo se persiste hasheado, nunca en claro.
 */
export class TokenRepositoryPg implements TokenRepository {
  constructor(private readonly db: Ejecutor) {}

  async crear(token: TokenDeUsoNuevo): Promise<void> {
    await this.db.query(
      `INSERT INTO auth_tokens (user_id, token_type, token_hash, target_email, expires_at)
       VALUES ($1, $2::token_purpose, $3, $4, $5)`,
      [
        token.cuentaId,
        PROPOSITO[token.tipo],
        token.tokenHash,
        token.emailNuevo ?? null,
        token.expiraEn,
      ],
    );
  }

  async buscarVigentePorHash(
    tokenHash: string,
    tipo: TipoTokenDeUso,
    ahora: Date,
    bloquear = false,
  ): Promise<TokenVigente | null> {
    // `FOR UPDATE` (CU-04 RNF-03): dos pedidos con el mismo enlace se serializan y el segundo ya lo ve usado.
    const r = await this.db.query<{ id: string; user_id: string; target_email: string | null }>(
      `SELECT id, user_id, target_email FROM auth_tokens
        WHERE token_hash = $1 AND token_type = $2::token_purpose
          AND used_at IS NULL AND expires_at > $3${bloquear ? ' FOR UPDATE' : ''}`,
      [tokenHash, PROPOSITO[tipo], ahora],
    );
    const fila = r.rows[0];
    return fila ? { id: fila.id, cuentaId: fila.user_id, emailNuevo: fila.target_email } : null;
  }

  async pendienteDeCuenta(cuentaId: string, tipo: TipoTokenDeUso, ahora: Date): Promise<TokenPendiente | null> {
    const r = await this.db.query<{ id: string; target_email: string | null; expires_at: Date }>(
      `SELECT id, target_email, expires_at FROM auth_tokens
        WHERE user_id = $1 AND token_type = $2::token_purpose AND used_at IS NULL AND expires_at > $3
        ORDER BY created_at DESC LIMIT 1`,
      [cuentaId, PROPOSITO[tipo], ahora],
    );
    const f = r.rows[0];
    return f ? { id: f.id, emailNuevo: f.target_email, expiraEn: f.expires_at } : null;
  }

  async marcarUsado(id: string): Promise<void> {
    await this.db.query(`UPDATE auth_tokens SET used_at = now() WHERE id = $1`, [id]);
  }

  /**
   * Al emitir un testigo nuevo, el anterior del mismo propósito queda invalidado: el índice
   * único parcial `uq_auth_tokens_active` admite a lo sumo uno vigente por usuario y propósito.
   */
  async invalidarVigentesPorCuenta(cuentaId: string, tipo: TipoTokenDeUso): Promise<void> {
    await this.db.query(
      `UPDATE auth_tokens SET used_at = now()
        WHERE user_id = $1 AND token_type = $2::token_purpose AND used_at IS NULL`,
      [cuentaId, PROPOSITO[tipo]],
    );
  }
}
