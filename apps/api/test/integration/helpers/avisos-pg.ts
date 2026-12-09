// V108 (auditoría 09/12/2026, M-1) · Guarda contra consultas superpuestas en una misma conexión.
// pg 8 las encola y solo avisa (DeprecationWarning); pg 9 las va a rechazar. Típico: un Promise.all
// con varias `client.query()` sobre un PoolClient. Si el aviso aparece, el archivo de pruebas falla.
// (pg avisa una vez por proceso; Vitest corre cada archivo en su propio proceso.)
import { afterAll, expect } from 'vitest';

const avisos: string[] = [];

process.on('warning', (w) => {
  if (/client is already executing a query/i.test(w.message)) avisos.push(w.stack ?? w.message);
});

afterAll(() => {
  expect(avisos, 'consultas superpuestas sobre una misma conexión de pg (rompe en pg@9)').toEqual([]);
});
