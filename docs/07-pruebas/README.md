# Casos de prueba (V121)

- `casos-de-prueba.html`: el documento para leer, imprimir o mostrar. No se edita a mano.
- `casos-de-prueba.json`: la fuente. Tiene los casos, las cuentas demo y los specs que respaldan cada caso.
- `generar.mjs`: arma el HTML a partir del JSON.

## Regenerar

Desde la raíz del repo:

```bash
node docs/07-pruebas/generar.mjs
```

Si un test citado en `trazas` ya no existe en su spec, el generador termina con código 1 y no escribe nada.

### Con el resultado de una corrida

Para que cada caso figure como «Pasó» o «Falló», guardá los reportes JSON en una carpeta fuera del repo y pasala con `--resultados`:

```bash
# API: tests unitarios y de integración (en apps/api)
pnpm exec vitest run --reporter=json --outputFile=<dir>/api-unit.json
pnpm exec vitest run -c vitest.integration.config.ts --reporter=json --outputFile=<dir>/api-int.json

# Web: tests unitarios y E2E (en apps/web)
pnpm exec vitest run --reporter=json --outputFile=<dir>/web-unit.json
PLAYWRIGHT_JSON_OUTPUT_FILE=<dir>/e2e-web.json pnpm e2e -- --reporter=list,json
PLAYWRIGHT_JSON_OUTPUT_FILE=<dir>/e2e-movil.json pnpm e2e:movil -- --reporter=list,json

node docs/07-pruebas/generar.mjs --resultados <dir>
```

Los datos que citan los casos salen del seed demo (`pnpm --filter @acalud/api seed:demo`, ver `infra/seed/README.md`).
