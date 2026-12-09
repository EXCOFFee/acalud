import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { aplicarCsp, conCsp, hashDe, politica, scriptsEnLinea } from './csp.mjs';

// V107 · CSP del export estático (auditoría 09/12/2026, A-2 y M-5).
const PAGINA =
  '<!DOCTYPE html><html lang="es-AR"><head><meta charSet="utf-8"/><script>var t=1;</script>' +
  '<script src="/_next/static/chunks/a.js" async=""></script></head>' +
  '<body><script>self.__next_f.push([1,"ñandú"])</script></body></html>';

const metaDe = (html) => /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] ?? '';

describe('CSP del export', () => {
  it('toma solo los scripts en línea, no los que tienen src', () => {
    expect(scriptsEnLinea(PAGINA)).toEqual(['var t=1;', 'self.__next_f.push([1,"ñandú"])']);
  });

  it('hashea en UTF-8 y en base64, como el navegador', () => {
    const esperado = createHash('sha256').update('self.__next_f.push([1,"ñandú"])', 'utf8').digest('base64');
    expect(hashDe('self.__next_f.push([1,"ñandú"])')).toBe(`'sha256-${esperado}'`);
  });

  it('web: un hash por script en línea, sin unsafe-inline en script-src, y la meta antes del primer script', () => {
    const html = conCsp(PAGINA);
    const csp = metaDe(html);
    const scriptSrc = csp.split('; ').find((d) => d.startsWith('script-src')) ?? '';
    expect(scriptSrc).toBe(`script-src 'self' ${hashDe('var t=1;')} ${hashDe('self.__next_f.push([1,"ñandú"])')}`);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script'));
  });

  it('es idempotente: aplicarla dos veces deja una sola meta con los mismos hashes', () => {
    const una = conCsp(PAGINA);
    const dos = conCsp(una);
    expect(dos).toBe(una);
    expect(dos.match(/Content-Security-Policy/g)).toHaveLength(1);
  });

  it('APK: scripts con unsafe-inline (el puente de Capacitor puede ir en línea) y conexiones solo a la API', () => {
    const csp = politica(['x'], { movil: true, api: 'https://acalud-api.onrender.com' });
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).not.toContain('sha256');
    expect(csp).toContain("connect-src 'self' https://acalud-api.onrender.com");
  });

  it('una página sin <head> hace fallar el build', () => {
    expect(() => conCsp('<html><body></body></html>')).toThrow(/sin <head>/);
  });
});

describe('aplicarCsp sobre una carpeta', () => {
  let out = '';
  afterEach(() => rmSync(out, { recursive: true, force: true }));

  it('recorre las subcarpetas y deja intactos los archivos que no son HTML', () => {
    out = mkdtempSync(join(tmpdir(), 'csp-'));
    mkdirSync(join(out, 'institucion'), { recursive: true });
    writeFileSync(join(out, 'index.html'), PAGINA);
    writeFileSync(join(out, 'institucion', 'ludoteca.html'), PAGINA);
    writeFileSync(join(out, 'index.txt'), '<script>no</script>');
    expect(aplicarCsp(out)).toBe(2);
    expect(metaDe(readFileSync(join(out, 'institucion', 'ludoteca.html'), 'utf8'))).toContain('sha256-');
    expect(readFileSync(join(out, 'index.txt'), 'utf8')).toBe('<script>no</script>');
  });
});
