import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { normalizarRuta, rutaPermitidaEnMovil } from '../lib/rutas-movil.mjs';
import { auditarExport, podarExport } from './podar-movil.mjs';

// ADR-006 (V99) · qué pantallas viajan en la APK y cómo se poda el export.
describe('rutas de la APK', () => {
  it('normaliza query, hash, barra final, index y .html', () => {
    expect(normalizarRuta('/institucion/ludoteca/?institucion=1#x')).toBe('/institucion/ludoteca');
    expect(normalizarRuta('/login.html')).toBe('/login');
    expect(normalizarRuta('/index')).toBe('/');
    expect(normalizarRuta('')).toBe('/');
  });

  it('deja el Módulo B y saca la tienda, el Backoffice y lo que es solo web', () => {
    for (const r of ['/', '/app', '/login', '/institucion/ludoteca', '/institucion/ludoteca/prestamos?devolver=1', '/mis-sesiones', '/invitaciones']) {
      expect(rutaPermitidaEnMovil(r), r).toBe(true);
    }
    for (const r of ['/catalogo', '/carrito', '/checkout', '/cuenta', '/admin', '/registro', '/institucion/dashboard', '/institucion/ludoteca/cuestionario', '/institucion/plantel', '/elegir-contexto', '/verificar']) {
      expect(rutaPermitidaEnMovil(r), r).toBe(false);
    }
  });
});

describe('poda del export', () => {
  let out = '';
  const crear = (rel) => {
    const ruta = join(out, rel);
    mkdirSync(dirname(ruta), { recursive: true });
    writeFileSync(ruta, 'x');
  };
  afterEach(() => rmSync(out, { recursive: true, force: true }));

  it('borra páginas y chunks de la tienda; conserva el Módulo B, los layouts que usa y lo interno', () => {
    out = mkdtempSync(join(tmpdir(), 'podar-'));
    for (const r of [
      'index.html', 'index.txt', '404.html', 'login.html', 'login.txt', 'catalogo.html', 'catalogo.txt', 'catalogo/juego.html',
      'admin.html', 'admin/inventario.html', 'institucion.html', 'institucion/ludoteca.html', 'institucion/ludoteca/prestamos.html',
      'institucion/ludoteca/cuestionario.html', 'institucion/dashboard.html',
      '_next/static/chunks/app/layout-1.js', '_next/static/chunks/app/page-1.js',
      '_next/static/chunks/app/catalogo/page-2.js', '_next/static/chunks/app/admin/layout-3.js', '_next/static/chunks/app/admin/inventario/page-4.js',
      '_next/static/chunks/app/institucion/layout-5.js', '_next/static/chunks/app/institucion/page-6.js',
      '_next/static/chunks/app/institucion/ludoteca/page-7.js', '_next/static/chunks/app/institucion/dashboard/page-8.js',
      '_next/static/chunks/app/_not-found/page-9.js', '_next/static/chunks/main-10.js',
    ]) crear(r);

    podarExport(out);

    for (const queda of [
      'index.html', '404.html', 'login.html', 'institucion/ludoteca.html', 'institucion/ludoteca/prestamos.html',
      '_next/static/chunks/app/layout-1.js', '_next/static/chunks/app/page-1.js', '_next/static/chunks/app/institucion/layout-5.js',
      '_next/static/chunks/app/institucion/ludoteca/page-7.js', '_next/static/chunks/app/_not-found/page-9.js', '_next/static/chunks/main-10.js',
    ]) expect(existsSync(join(out, queda)), queda).toBe(true);

    for (const sale of [
      'catalogo.html', 'catalogo.txt', 'catalogo', 'admin.html', 'admin', 'institucion.html', 'institucion/ludoteca/cuestionario.html', 'institucion/dashboard.html',
      '_next/static/chunks/app/catalogo', '_next/static/chunks/app/admin', '_next/static/chunks/app/institucion/page-6.js', '_next/static/chunks/app/institucion/dashboard',
    ]) expect(existsSync(join(out, sale)), sale).toBe(false);

    expect(auditarExport(out).violan).toEqual([]);
  });

  it('la auditoría detecta lo que no debería estar', () => {
    out = mkdtempSync(join(tmpdir(), 'podar-'));
    crear('index.html');
    crear('checkout.html');
    expect(auditarExport(out).violan).toEqual(['/checkout']);
  });
});
