// Conexión de los scripts de datos demo: DIRECT_URL (o DATABASE_URL), con SSL fuera de localhost (igual que migrate.mjs).
export function conexion() {
  const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!url) {
    console.error('Falta DIRECT_URL (o DATABASE_URL) con la conexión directa a la base.');
    process.exit(1);
  }
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    console.error('DIRECT_URL no es una URL de Postgres válida.');
    process.exit(1);
  }
  const esLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  return { esLocal, config: { connectionString: url, ssl: esLocal ? false : { rejectUnauthorized: false } } };
}
