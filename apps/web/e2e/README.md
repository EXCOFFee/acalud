# Pruebas E2E (Playwright + axe)

Recorren la app **completa** con un navegador real (Chromium): la API compilada, el export estático de la web y un
PostgreSQL descartable en Docker. **Nunca tocan producción.** Además de comprobar el comportamiento, pasan
[axe](https://github.com/dequelabs/axe-core) (WCAG 2.1 A/AA) en cada pantalla visitada y fallan ante violaciones
`serious` o `critical`.

No forman parte del gate de CI: necesitan Docker y un navegador. Se corren a mano antes de una entrega.

## Uso

Requisitos: Docker en marcha y `pnpm install` hecho. La primera vez, bajar el navegador:

```bash
pnpm --filter @acalud/web exec playwright install chromium
```

Corrida completa (compila API y web, levanta la base, aplica las migraciones, siembra y corre las pruebas):

```bash
pnpm test:e2e          # desde la raíz (equivale a pnpm --filter @acalud/web e2e)
pnpm --filter @acalud/web e2e:down   # apaga y borra la base descartable
```

Para repetir solo las pruebas sin recompilar (con la base ya levantada y `out/` y `dist/` al día):

```bash
cd apps/web
pnpm exec playwright test                          # todas
pnpm exec playwright test e2e/04-backoffice.spec.ts # una
pnpm exec playwright show-report                   # reporte HTML de la última corrida
```

Build móvil de la APK (V99): arma el paquete podado con `--api-local` y lo recorre con viewport de
celular (Pixel 7). Pisa `out/`: después de correrlo, `pnpm test:e2e` vuelve a armar la web.

```bash
pnpm --filter @acalud/web e2e:movil
```

## Cómo está armado

| Pieza | Qué hace |
|---|---|
| `infra/scripts/e2e-up.sh` | Postgres 16 en Docker (`acalud-e2e-pg`, puerto 54329), migraciones y semilla (`e2e-seed.sql`: una editorial propia, una aliada y tres juegos con stock) |
| `playwright.config.ts` | Levanta la API (puerto 3100) y el servidor de la web (3101); desactiva los topes por IP; habilita transferencia con datos bancarios de mentira |
| `e2e/servidor.mjs` | Sirve `out/` y reenvía `/api/*` a la API, como el rewrite de Vercel: un solo origen, así la cookie HttpOnly funciona igual que en producción |
| `playwright.movil.config.ts` | Misma base que la anterior, pero con `e2e/movil/` y el export del build móvil |
| `e2e/ayudas/` | `db.ts` (SQL contra la base descartable, correos de la outbox), `usuarios.ts`, `compra.ts`, `a11y.ts` |

Cada prueba crea sus propios usuarios con correos únicos, así que se pueden repetir sin limpiar la base.

## Recorridos

1. `01-registro-login`: alta, salida, ingreso, contraseña errónea y la trampa anti-bot.
2. `02-perfil-correo`: perfil pedagógico (CU-05) y cambio de correo con el enlace de la outbox (CU-06).
3. `03-compra-transferencia`: catálogo, ficha, carrito y checkout por transferencia (CU-07 a CU-12).
4. `04-backoffice`: confirmar el pago de una transferencia (CU-32) y A1 (403 auditado para un comprador).
5. `05-escuela`: registrar una institución (CU-16) y ver la ludoteca aún inactiva (CU-22).

La ludoteca **activa** (suscripción con ejemplares) no se cubre acá: la prueban las suites de integración.
