import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// Auditoría del 09/12/2026: cabeceras de seguridad (B-4) y tope global de pedidos por IP (M-4).
let ctx: CtxApp;

beforeAll(async () => {
  ctx = await levantarApp();
});

afterAll(async () => {
  await ctx?.detener();
});

/** Corre `fn` con el tope global fijado en `max` (se lee en cada pedido) y lo restaura al salir. */
async function conTopeGlobal(max: number, fn: () => Promise<void>): Promise<void> {
  const previo = process.env['ACALUD_LIMITE_GLOBAL_POR_MINUTO'];
  process.env['ACALUD_LIMITE_GLOBAL_POR_MINUTO'] = String(max);
  try {
    await fn();
  } finally {
    if (previo === undefined) delete process.env['ACALUD_LIMITE_GLOBAL_POR_MINUTO'];
    else process.env['ACALUD_LIMITE_GLOBAL_POR_MINUTO'] = previo;
  }
}

describe('B-4 · cabeceras de seguridad', () => {
  it('no delata el framework y manda nosniff, CSP cerrada y sin embebido', async () => {
    const res = await ctx.request.get('/api/v1/editoriales');
    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBe("default-src 'none';frame-ancestors 'none'");
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['strict-transport-security']).toMatch(/max-age=\d+/);
  });

  it('las cabeceras también salen en los errores (Problem Details)', async () => {
    const res = await ctx.request.get('/api/v1/editoriales/no-existe-para-nada');
    expect(res.status).toBe(404);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('M-4 · tope global de pedidos por IP', () => {
  it('pasado el tope responde 429 en Problem Details con Retry-After', async () => {
    await conTopeGlobal(2, async () => {
      // El contador es de la ventana en curso: se consume lo que haga falta hasta ver el 429.
      let res = await ctx.request.get('/api/v1/editoriales');
      for (let i = 0; i < 4 && res.status !== 429; i++) res = await ctx.request.get('/api/v1/editoriales');
      expect(res.status).toBe(429);
      expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
      expect(res.body.title).toBe('Demasiados intentos');
      const espera = Number(res.headers['retry-after']);
      expect(espera).toBeGreaterThanOrEqual(1);
      expect(espera).toBeLessThanOrEqual(60);
    });
  });

  it('con el tope agotado, /health, /ready y los webhooks siguen respondiendo', async () => {
    await conTopeGlobal(1, async () => {
      await ctx.request.get('/api/v1/editoriales');
      expect((await ctx.request.get('/api/v1/editoriales')).status).toBe(429);
      expect((await ctx.request.get('/api/v1/health')).status).toBe(200);
      expect((await ctx.request.get('/api/v1/ready')).status).toBe(200);
      // Sin firma el webhook responde 401 (no 429): el tope no lo alcanzó.
      const webhook = await ctx.request.post('/api/v1/webhooks/mercadopago').query({ 'data.id': '1' }).send({ type: 'payment' });
      expect(webhook.status).not.toBe(429);
    });
  });
});
