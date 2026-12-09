// Servidor de las pruebas E2E: sirve el export estático (`out/`) y reenvía `/api/*` a la API, como
// hace el rewrite de Vercel en producción. Así el navegador ve UN solo origen y la cookie HttpOnly
// de sesión funciona igual que en producción. Sin dependencias: solo Node.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)), 'out');
const PUERTO = Number(process.env.E2E_WEB_PORT ?? 3101);
const API = { host: '127.0.0.1', port: Number(process.env.E2E_API_PORT ?? 3100) };
// V107: las cabeceras globales de vercel.json (frame-ancestors, nosniff, …), para probar como en producción.
const CABECERAS = Object.fromEntries(
  (JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).headers.find((h) => h.source === '/(.*)')?.headers ?? []).map((h) => [h.key, h.value]),
);
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain', '.woff2': 'font/woff2' };

function archivoPara(ruta) {
  const limpia = normalize(decodeURIComponent(ruta.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
  for (const c of [limpia, `${limpia}.html`, join(limpia, 'index.html')]) {
    const p = join(RAIZ, c);
    if (p.startsWith(RAIZ) && existsSync(p) && statSync(p).isFile()) return p;
  }
  return null;
}

createServer((req, res) => {
  if (req.url?.startsWith('/api/')) {
    const proxy = request({ ...API, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    });
    proxy.on('error', () => {
      res.writeHead(502).end();
    });
    req.pipe(proxy);
    return;
  }
  const archivo = archivoPara(req.url ?? '/');
  if (archivo === null) {
    const p404 = join(RAIZ, '404.html');
    res.writeHead(404, { ...CABECERAS, 'content-type': TIPOS['.html'] });
    if (existsSync(p404)) createReadStream(p404).pipe(res);
    else res.end('No encontrado');
    return;
  }
  res.writeHead(200, { ...CABECERAS, 'content-type': TIPOS[extname(archivo)] ?? 'application/octet-stream' });
  createReadStream(archivo).pipe(res);
}).listen(PUERTO, '127.0.0.1');
