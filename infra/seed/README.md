# Seed (datos ficticios de demostración)

Datos **100 % ficticios** (R-04) que se **diseñan como si fueran reales**: CUIT con dígito
verificador válido, domicilios argentinos plausibles y correos en un dominio reservado.

## Datos de demostración (V120)

El script vive en `apps/api/scripts/` (usa `pg` y `@node-rs/argon2`, que ya son dependencias de la API):

| Archivo | Qué hace |
|---|---|
| `scripts/demo/datos-demo.mjs` | Arma el set completo y la limpieza. Lo usan los dos comandos y el test de integración. |
| `scripts/seed-demo.mjs` | `pnpm --filter @acalud/api seed:demo`: carga todo en una transacción. |
| `scripts/limpiar-demo.mjs` | `pnpm --filter @acalud/api seed:demo:limpiar`: borra todo lo demo en una transacción. |

**Qué carga** (cada CU queda con datos para mostrar):
- 11 cuentas: un admin, encargados y docentes de 4 escuelas, y 3 compradores B2C.
- 12 juegos (uno inactivo, uno sin stock), 3 editoriales y 3 paquetes de ludoteca.
- 8 órdenes B2C, una por estado.
- Cotizaciones en cada estado. Suscripciones activa, pendiente de pago y cerrada. Pagos aprobados, en revisión y rechazado.
- La flota de la Escuela N.º 12: 14 préstamos (2 vigentes) y 12 sesiones áulicas en 8 semanas con el cuestionario PI v2. El dashboard PI y la exportación tienen curva.
- Tickets de servicio, reseñas (publicada, reportada, oculta y con aval), favoritos y un carrito con descuento por volumen.

**Marcas para poder borrarlo:**
- correos `@demo.acalud.test`, un dominio reservado por RFC 6761 (el outbox no les escribe, V119);
- SKU `DEMO-…`, slugs `demo-…` y paquetes «(Demo) …».

No escribe en las tablas append-only (`audit_log`, `stock_movements`, `outbox_emails`). Si un juego demo
recibió ventas reales, la limpieza no lo borra: lo desactiva.

## Cómo se usa

Local, contra una base descartable:

```bash
DIRECT_URL=postgresql://postgres:<clave>@localhost:<puerto>/acalud \
SEED_DEMO_PASSWORD='<contraseña de las cuentas demo, 12+ caracteres>' \
pnpm --filter @acalud/api seed:demo
```

Producción: los mismos comandos con la `DIRECT_URL` de Supabase y `--confirmar-produccion` al final. Sin
esa bandera, los scripts se niegan a tocar una base que no sea `localhost`.

```powershell
$env:DIRECT_URL = '<conexión directa de Supabase>'
$env:SEED_DEMO_PASSWORD = '<contraseña de las cuentas demo>'
pnpm --filter @acalud/api seed:demo -- --confirmar-produccion
```

Los scripts nunca imprimen la URL ni la contraseña. La lista de cuentas, con qué CU probar en cada una, queda en
`Documents\Acalud\cuentas-demo.md` (fuera del repo; otra ruta con `SEED_DEMO_SALIDA`). La contraseña no se
escribe en ese archivo.

**Limitación conocida:** los presupuestos demo ya emitidos (`sent` / `approved`) apuntan a un PDF que no
existe en Storage, así que «Descargar PDF» falla en esos casos. Para ver un PDF real, emití el presupuesto de
la cotización que el Jardín N.º 45 tiene en estado `requested` (CU-33).
