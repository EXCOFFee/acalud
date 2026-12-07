import { execFileSync } from 'node:child_process';

/** Ejecuta SQL contra la base descartable de las pruebas (contenedor `acalud-e2e-pg`) y devuelve las filas como texto. */
export function sql(consulta: string): string {
  return execFileSync('docker', ['exec', '-i', 'acalud-e2e-pg', 'psql', '-U', 'postgres', '-d', 'acalud', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', consulta], { encoding: 'utf8' }).trim();
}

const comillas = (s: string): string => s.replace(/'/g, "''");

/** Marca el correo como verificado (en la vida real lo hace el enlace del correo). */
export function verificarCorreo(email: string): void {
  sql(`UPDATE users SET email_verified = true WHERE email = '${comillas(email)}'`);
}

export function volverAdmin(email: string): void {
  sql(`UPDATE users SET role = 'admin', email_verified = true WHERE email = '${comillas(email)}'`);
}

/** Cuerpo HTML del último correo encolado para ese destinatario y plantilla (la outbox guarda el mensaje ya armado). */
export function ultimoCorreo(destinatario: string, plantilla: string): string {
  const cuerpo = sql(`SELECT body FROM outbox_emails WHERE recipient = '${comillas(destinatario)}' AND template = '${comillas(plantilla)}' ORDER BY created_at DESC LIMIT 1`);
  if (cuerpo === '') throw new Error(`No hay correo ${plantilla} para ${destinatario}`);
  return cuerpo;
}

/** Primer enlace del correo cuyo camino empieza con `ruta` (ej. `/confirmar-correo`). */
export function enlaceDelCorreo(html: string, ruta: string): string {
  const m = html.match(new RegExp(`href="([^"]*${ruta}[^"]*)"`));
  if (!m?.[1]) throw new Error(`El correo no tiene un enlace a ${ruta}`);
  const url = new URL(m[1].replace(/&amp;/g, '&'));
  return `${url.pathname}${url.search}`;
}
