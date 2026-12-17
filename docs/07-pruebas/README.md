# Casos de prueba (V121)

- `casos-de-prueba.html`: el documento para leer, imprimir o mostrar. No se edita a mano.
- `casos-de-prueba.json`: la fuente. Tiene los casos, las cuentas demo y los specs que respaldan cada caso.
- `generar.mjs`: arma el HTML a partir del JSON.
- `casos-de-prueba.docx` (V144): los mismos casos en el formato de la cátedra, una tabla por caso (ID, Título, Descripción, Precondiciones, Datos de Prueba, Pasos, Resultado Esperado, Postcondiciones, Prioridad, Resultado Real y Estado). Es el que se completa a mano al ejecutar las pruebas.
- `generar-docx.mjs`: arma el Word a partir del JSON. Las postcondiciones salen del campo `post` de cada caso.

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

## Regenerar el Word

Esta carpeta tiene su propio `package.json`, fuera del workspace, para que la librería `docx` no toque las dependencias de la app:

```bash
cd docs/07-pruebas
pnpm install --ignore-workspace
pnpm docx
```

Ojo: regenerar el Word pisa lo que se haya completado a mano en Resultado Real y Estado. Completen siempre una copia.

## Registro de bugs

`registro-de-bugs.docx` lista los bugs encontrados y corregidos durante el desarrollo (del 05/07/2026 en adelante), uno por tabla: descripción, pasos para reproducir, resultado esperado y obtenido, causa, solución, verificación y commit. La fuente es `registro-de-bugs.json`, armado a partir de los commits de corrección y de la matriz F7. Para sumar un bug nuevo, agregalo al final del JSON con el ID siguiente y regenerá:

```bash
cd docs/07-pruebas
pnpm bugs
```

El generador se niega a escribir el Word si a un bug le falta un campo, si la severidad no es Crítica, Alta, Media o Baja, o si la numeración salta.
