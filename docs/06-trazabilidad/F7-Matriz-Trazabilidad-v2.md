# F7 — Matriz de trazabilidad v2 (CU v2 ↔ implementación)

**Proyecto:** Sistema Acalud.

**Alcance:**
- Los 36 CU de `docs_2.0/Acalud_Web/CUv2/`.
- El borrador del CU-37, en `docs_2.0/borradores/`.

**Reemplaza a:** la F6 (`F6-Matriz-Trazabilidad-CU-Implementacion.md`). La F6 queda como historia de v1 y no se borra.

**Regla que gobierna:** los CU v2 son la fuente de verdad.
- Todo lo que se construya tiene que estar respaldado por un CU v2 o por una decisión escrita (V1–V13).
- Todo lo que un CU v2 exige tiene que terminar existiendo.

**Última actualización:** 2026-12-09. Los 37 CU web están en producción y se sumó la APK (sección 7, decisiones V95–V104).

---

## En criollo

Esta matriz es el "mapa" de la versión 2. Para cada caso de uso dice:
- de dónde sale (el requerimiento de la Biblia);
- qué tablas usa;
- qué partes de lo que ya existe en v1 se aprovechan o se reemplazan;
- en qué orden se construye.

A medida que se termina cada CU, se completa la columna **Avance** con el archivo de test que lo prueba. Así, en cualquier momento, se puede contestar "¿esto está hecho y probado?" sin adivinar.

---

## 0. Método y fuentes

| Fuente | Qué aporta |
|---|---|
| `docs_2.0/Acalud_Web/CUv2/*.docx` | Texto de los 36 CU, extraído del XML real de cada `.docx`. |
| `docs_2.0/Acalud_Web/acalud_schema_v2 (1).sql` | Las 39 tablas del modelo v2. |
| `docs/06-contratos/openapi.yaml` | Las 85 operaciones HTTP actuales: 84 rutas de negocio más `/health` y `/ready`, que con el chequeo de drift suman la cuenta. |
| `apps/web/app/**/page.tsx` | Las 33 páginas actuales del frontend. |
| `Documents/Acalud/Acalud-v2-Decisiones.pdf` | Las decisiones V1–V13, todas aceptadas el 2026-12-02. |

**Orden de construcción (Biblia v2):**
1. Bloque 3 — B2B.
2. Bloque 4 — Backoffice.
3. Bloque 2 — B2C.
4. Bloque 1 — Identidad.

**Valores de la columna "Estado vs v1":**
- **Existe con cambios:** hay código que se adapta.
- **Reescritura:** el concepto cambia; por ejemplo, las licencias pasan a ser ejemplares físicos.
- **Nuevo:** no hay nada en v1.

**Avance** empieza en `Pendiente` y se completa con `Hecho · <archivo de test>` cuando el gate da verde.

---

## 1. Matriz CU v2 → implementación

### Bloque 3 — B2B (Módulo B, Ludotecas)

| Orden | CU | Nombre | RF | Estado vs v1 | Tablas v2 | Rutas v1 que se reutilizan o reemplazan | Pantalla v1 | Decisiones | Avance |
|---|---|---|---|---|---|---|---|---|---|
| 3.1 | CU-16 | Registrar Institución Educativa | RF-14 | Existe con cambios | `institutions`, `institution_levels`, `institution_members`, `pi_form_templates` | `POST /instituciones`, `GET /instituciones/mine` (pasa a devolver varias) | `/institucion/registrar`, `/institucion` | V9, V12 | Hecho (rama `v2/cu-16-registrar-institucion`) · `instituciones.integration.spec.ts` + `cuit.spec.ts`. Pendiente: panel `/institucion` aún con textos v1; accesos a CU-17/21 cuando existan |
| 3.2 | CU-21 | Gestionar Plantel Docente | RF-20 | Nuevo | `institution_members` (0034) + invitaciones a correo (V8) | `/instituciones/{id}/plantel*`, `/docentes/me/invitaciones*` (nuevas) | `/institucion/plantel`, `/invitaciones` (nuevas) | V8, V11 | Hecho (rama `v2/cu-21-plantel-docente`) · `plantel.integration.spec.ts` |
| 3.3 | CU-17 | Solicitar Cotización B2B | RF-15 | Nuevo | `b2b_quotes` (+`quote_number`, 0037), `b2b_quote_items`, `ludoteca_packages` | `GET /instituciones/{id}/cotizaciones/opciones`, `POST /instituciones/{id}/cotizaciones` (nuevas) | `/institucion/cotizaciones/nueva` (nueva) | — | Hecho (rama `v2/cu-17-cotizacion`) · `cotizaciones.integration.spec.ts`. Tras enviar redirige al listado `/institucion/suscripcion` (CU-37) |
| 3.4 | CU-18 | Aprobar Presupuesto y Registrar Pago | RF-17 | Nuevo | `b2b_quotes`, `subscriptions`, `subscription_payments`, `b2b_mp_payments` (0039), bucket privado `comprobantes` | `GET /instituciones/{id}/cotizaciones/por-aprobar`, `GET …/{id}`, `POST …/{id}/aprobacion` (multipart), `POST …/{id}/rechazo`, `POST …/{id}/pago-mercado-pago`, `POST /webhooks/mercadopago/b2b` (nuevas). La pasarela pasó a `platform/pagos` | `/institucion/presupuestos` (nueva) | V1 | Hecho (rama `v2/cu-18-aprobacion`) · `aprobacion-presupuesto.integration.spec.ts` (19) + `tipo-real.spec.ts`. CBU/alias por `ACALUD_CBU`/`ACALUD_ALIAS`. Tras aprobar redirige a la vista de la suscripción (CU-37). Hallazgo B2C: el webhook de CU-12 consume el `payment_id` aun en `pending` |
| 3.5 | CU-37 | Ver Cotizaciones, Suscripción y Pagos *(borrador aprobado con N1–N4)* | RF-15, RF-17 | Nuevo | `subscriptions`, `b2b_quotes`, `subscription_payments` (`rejection_reason`, N2), bucket `comprobantes` | `GET /instituciones/mine/encargado`, `GET /instituciones/{id}/ludoteca`, `GET …/suscripcion/pagos/{id}/comprobante`, `POST …/suscripcion/pagos` (multipart; renovación o reemplazo A5) (nuevas) | `/institucion/suscripcion` (nueva) | V2 | Hecho (rama `v2/cu-37-suscripcion`) · `suscripcion-ludoteca.integration.spec.ts` (15). Renovaciones sin Mercado Pago (N1); auditoría `renewal_payment_submitted` (N3) |
| 3.6 | CU-19 | Solicitar Mantenimiento, Reposición o Jornada | RF-18 | Nuevo | `service_tickets` (0043: `ticket_number` IDENTITY + índice único de ticket físico activo, RN-19.3), `physical_copies`, `subscription_payments` (período), `b2b_quotes.custom_workshops_qty` | `GET /instituciones/{id}/ludoteca/servicios/formulario`, `GET/POST /instituciones/{id}/ludoteca/servicios` (nuevas) | `/institucion/ludoteca/servicios` y `/servicios/nueva` (nuevas) + acceso desde la ludoteca y desde la devolución con daño (CU-24 A2) | V5, V22 | Hecho (rama `v2/cu-19`) · `solicitudes-servicio.integration.spec.ts` (8) + `solicitud-servicio.spec.ts` (9) |
| 3.7 | CU-20 | Solicitar Cancelación de Suscripción | RF-19 | Nuevo | `subscriptions` (`cancellation_requested` / `cancelled`), `service_tickets` (retrieval), `retrieval_items` (acta al 100 %, RN-11), `physical_copies` (`pending_retrieval`, RN-04), `audit_log` | `GET/POST /instituciones/{id}/suscripcion/cancelacion`, `POST …/suscripcion/cancelacion-alta` (A2 pending_payment) (nuevas) | `/institucion/suscripcion/cancelacion` (confirmación con inventario, doble modal, A3 con préstamos pendientes y enlace a CU-24, vista de estado de baja y recupero) + acceso desde `/institucion/suscripcion` (CU-37) | V3, V23 | Hecho (rama `v2/cu-20`) · `cancelacion.integration.spec.ts` (8, incluye el encadenado con CU-34 hasta el cierre) + `cancelacion.spec.ts` (6). Correo `baja_solicitada` con el inventario |
| 3.8 | CU-22 | Consultar Catálogo y Disponibilidad de Ludoteca | RF-21 | Reescritura | `physical_copies`, `physical_loans`, `service_tickets`, `products` (sin campos comerciales), `subscriptions`, `institution_members` | `GET /instituciones/mine/membresias`, `GET /instituciones/{id}/ludoteca/catalogo`, `GET …/catalogo/{producto}` (nuevas) | `/institucion/ludoteca` (nueva; reemplaza el inventario de licencias v1 en el panel) | — | Hecho (rama `v2/cu-22-catalogo-ludoteca`) · `ludoteca-catalogo.integration.spec.ts` (8). Interruptor nativo `switch` con `input-switch-polyfill` condicional (MWG). Accesos directos a CU-23 y CU-24 hechos; CU-19 se agrega con ese CU |
| 3.9 | CU-23 | Registrar Préstamo Físico | RF-22 | Reescritura | `physical_loans` (trigger `fn_validate_copy_before_loan`, índice de préstamo abierto), `physical_copies`, `institution_members` | `GET /instituciones/{id}/ludoteca/prestamos/formulario`, `GET/POST /instituciones/{id}/ludoteca/prestamos` (nuevas) | `/institucion/ludoteca/prestamos` (nueva) + acceso desde la ficha (CU-22) | V13 | Hecho (rama `v2/cu-23-prestamo`) · `ludoteca-prestamos.integration.spec.ts` (7). Última nota del A2 = `return_notes` del último préstamo (CU-24) |
| 3.10 | CU-24 | Registrar Devolución Física | RF-22 | Reescritura | `physical_loans` (`returned_at`, `return_condition`, `return_notes`), `physical_copies`, `game_sessions` (conteo), `audit_log` | `GET /instituciones/{id}/ludoteca/prestamos?estado&docente_miembro_id&q` (ampliada), `POST …/ludoteca/prestamos/{prestamo}/devolucion` (nueva) | `/institucion/ludoteca/prestamos` (pestañas activos / historial, filtros, diálogo de devolución) + "Registrar devolución" en la ficha (CU-22) | — | Hecho (rama `v2/cu-24-devolucion`) · `ludoteca-prestamos.integration.spec.ts` (+7). Botón "Solicitar Mantenimiento / Reposición a Acalud" del A2 → CU-19 hecho; el enlace del recordatorio lleva al formulario de CU-26 con el préstamo elegido |
| 3.11 | CU-25 | Parametrizar Cuestionario del PI | RF-23 | Nuevo | `pi_form_templates`, `pi_form_fields`, `game_sessions` (conteo), `audit_log` | `GET /instituciones/{id}/cuestionario-pi`, `GET …/cuestionario-pi/versiones/{plantilla}`, `POST …/cuestionario-pi/versiones` (nuevas). Problem Details suma la extensión `errores` por campo | `/institucion/ludoteca/cuestionario` (nueva) + acceso desde el catálogo de la ludoteca | V9, V14, V15, V16 | Hecho (rama `v2/cu-25`) · `cuestionario-pi.integration.spec.ts` (8) + `cuestionario-pi.spec.ts` (19). A7 por `version_base` (concurrencia optimista) con la escuela bloqueada |
| 3.12 | CU-26 | Cargar Sesión Áulica | RF-24 | Existe con cambios | `game_sessions` (0041: nombres y rangos v2, préstamo/suscripción/plantilla NOT NULL, `idempotency_key`), `session_field_answers`, `audit_log` | `GET /instituciones/{id}/ludoteca/sesiones/formulario`, `POST /instituciones/{id}/ludoteca/sesiones` (`Idempotency-Key`) (nuevas). Se retira `POST /docentes/me/sesiones-juego` (v1) | `/institucion/ludoteca/sesiones/nueva` (nueva) + acceso desde la ludoteca y el correo de CU-24; se quita la carga v1 de `/mis-juegos` | V9, V17, V18 | Hecho (rama `v2/cu-26`) · `sesiones-aulicas.integration.spec.ts` (9) + `sesion-aulica.spec.ts` (13). Los tests v1 de historial/reportes/dashboard siembran con `helpers/sesion-legada.ts` hasta CU-27/28/29 |
| 3.13 | CU-27 | Ver Mis Sesiones | RF-24 | Existe con cambios | `game_sessions`, `session_field_answers`, `pi_form_templates`/`pi_form_fields` (versión exacta), `physical_loans` | `GET /instituciones/{id}/ludoteca/sesiones`, `GET …/ludoteca/sesiones/{sesion}` (nuevas). Se retira `GET /docentes/me/sesiones-juego[/{id}]` (v1) | `/mis-sesiones` (reescrita: escuela activa, resumen, filtros, tarjetas en celular / tabla en escritorio, detalle) + acceso desde la ludoteca | V17 | Hecho (rama `v2/cu-27`) · `sesiones-aulicas.integration.spec.ts` (+6). Ya no lee columnas v1 de `game_sessions`; quedan CU-28/29 |
| 3.14 | CU-28 | Ver Dashboard y Reportes del PI | RF-25 | Existe con cambios | `game_sessions`, `session_field_answers`, `pi_form_fields`/`pi_form_templates`, `physical_loans`, `physical_copies`, `product_levels`, `product_soft_skills` | `GET /instituciones/{id}/ludoteca/dashboard`, `GET …/ludoteca/dashboard/sesiones/{sesion}` (nuevas). Las rutas v1 de reportes y dashboard se retiraron en CU-29 | `/institucion/dashboard` (panel unificado, reescrito); `/institucion/reportes` redirige ahí (V20) + acceso desde la ludoteca | V19, V20 | Hecho (rama `v2/cu-28`) · `dashboard-pi.integration.spec.ts` (7) + `dashboard-pi.spec.ts` (10). Colores de serie validados con dataviz (`--serie-1/2`). Exportación: CU-29 |
| 3.15 | CU-29 | Exportar Reporte del PI | RF-25 | Existe con cambios | Igual que CU-28 + `institutions` (membrete); 0042 elimina las columnas v1 de `game_sessions` | `GET /instituciones/{id}/ludoteca/dashboard/exportar?formato=pdf|xlsx` (nueva). Se retiran `GET …/reportes/uso[/producto|/docente|/exportar]` y `GET …/dashboard[/exportar]` (v1) | Botón y diálogo en `/institucion/dashboard` | V17, V21 | Hecho (rama `v2/cu-29`) · `exportar-reporte-pi.integration.spec.ts` (6) + `reporte-pi.spec.ts` (13). PDF A4 con `pdfkit`, Excel con `exceljs` (RN-29.2 celdas neutralizadas) |

### Bloque 4 — Backoffice (Módulo C)

| Orden | CU | Nombre | RF | Estado vs v1 | Tablas v2 | Rutas v1 que se reutilizan o reemplazan | Pantalla v1 | Decisiones | Avance |
|---|---|---|---|---|---|---|---|---|---|
| 4.1 | CU-30 | Gestionar Catálogo, Editoriales y Descuentos | RF-26 | Existe con cambios | `products` + etiquetas (0023/0024/0036), `editorial_partners` (0035), `soft_skills`, `subjects`, `levels`, `ludoteca_packages(+items)` | `/admin/products*` reescrita v2; nuevas `/admin/editoriales*`, `/admin/taxonomia*`, `/admin/paquetes*` | `/admin/productos` (reescrita), `/admin/editoriales`, `/admin/taxonomia`, `/admin/paquetes` | — | Hecho (rama `v2/cu-30-catalogo`) · `admin-catalogo`, `admin-editoriales`, `admin-taxonomia`, `admin-paquetes` specs. Pendiente: enlace a CU-31 tras alta con stock 0 (cuando exista CU-31) |
| 4.2 | CU-31 | Compras Mayoristas e Inventario Segregado | RF-27 | Nuevo | `supplier_purchases` (+`purchase_number`, 0040), `supplier_purchase_items`, `physical_copies`, `products.stock` (+ kardex `stock_movements`, valor `reallocation` en 0040) | `GET/POST /admin/inventario/compras`, `GET …/{id}`, `POST …/{id}/recepcion`, `POST …/{id}/cancelacion`, `GET /admin/inventario/stock`, `GET /admin/inventario/flota`, `POST /admin/inventario/reasignaciones/a-comodato`, `POST /admin/inventario/flota/{id}/a-stock`, `POST …/{id}/baja` (nuevas) | `/admin/inventario` (nueva, 3 solapas) | V4 | Hecho (rama `v2/cu-31-abastecimiento`) · `admin-inventario.integration.spec.ts` (15). asset_code `ACA-[SKU]-[NNNN]` correlativo por juego: un juego sin SKU no recibe comodato. Motivos de cancelación y baja en la auditoría |
| 4.3 | CU-33 | Emitir Presupuesto Formal B2B (PDF) | RF-16 | Nuevo | `b2b_quotes` (0038: `sent` exige `pdf_url`), `b2b_quote_items`, `physical_copies` (lectura), bucket privado `presupuestos` | `GET /admin/cotizaciones`, `GET/…/{id}`, `POST …/{id}/previsualizacion`, `POST …/{id}/emision`, `POST …/{id}/rechazo`, `POST …/{id}/duplicado`, `GET …/{id}/pdf`, `GET /instituciones/{id}/cotizaciones/{id}/pdf` (nuevas) | `/admin/cotizaciones` (nueva) | V1 | Hecho (rama `v2/cu-33-presupuesto`) · `admin-cotizaciones.integration.spec.ts` (20) + `pdf-presupuesto.spec.ts` (3). Membrete fiscal por variables `ACALUD_*`. Pendiente para producción: crear el bucket privado `presupuestos`. La descarga del Encargado se muestra en CU-18 |
| 4.4 | CU-34 | Suscripciones, Tickets y Acta de Recupero | RF-17/18/19 | Nuevo | `subscriptions`, `subscription_payments`, `physical_copies`, `service_tickets`, `retrieval_items` (trigger `trg_subscriptions_validate_close`) | `/admin/suscripciones` (lista, ficha, comprobante, activación, rechazo y aprobación de pagos, mora), `/admin/tickets` (lista, detalle, agenda, en curso, resolución, retiro/reemplazo/reingreso de ejemplar), `/admin/recuperos` (lista, acta, coordinación, verificación por ítem, cierre) (nuevas) | `/admin/suscripciones` (nueva, 3 solapas) | V1, V3, V4, V5 | Hecho (rama `v2/cu-34-suscripciones`) · `admin-suscripciones` (13), `admin-tickets` (7), `admin-recuperos` (3) specs + `helpers/b2b.ts`. Faltante → `lost`+`retired` (V4). "Vence pronto" = 7 días (a confirmar). Tickets y actas los crean CU-19/CU-20 (pendientes) |
| 4.5 | CU-32 | Órdenes B2C y Despachos | RF-28 | Nuevo | `orders` (0044: `tracking_code` hasta 120), `order_items`, `products.stock`, `stock_movements` (0044: `sale_reversal`), `audit_log` (módulo backoffice) | `GET /admin/ordenes`, `GET /admin/ordenes/{id}`, `GET …/{id}/comprobante`, `POST …/{id}/transicion`, `POST …/{id}/cancelacion`, `POST …/{id}/tracking` (nuevas) | `/admin/ordenes` (contadores, filtros, grilla, ficha con acciones, confirmaciones y cancelación con motivo) + acceso desde `/admin` | V1, V24, V25, V26 | Hecho (rama `v2/cu-32`) · `admin-ordenes.integration.spec.ts` (8) + `orden-admin.spec.ts` (13). Correo `orden_actualizada` con enlace a `/cuenta/pedidos`. El registro del intento no autorizado (A1) queda como unidad transversal en `AdminGuard` |
| 4.6 | CU-35 | Moderar Reseñas | RF-13 | Nuevo | `reviews` (0045: `review_number` correlativo), `audit_log` (módulo backoffice), `outbox_emails` | `GET /admin/resenas`, `GET /admin/resenas/{id}`, `POST …/{id}/publicacion`, `POST …/{id}/ocultamiento`, `POST …/{id}/aval` (nuevas) | `/admin/resenas` (contadores-atajo, filtros, grilla priorizada, ficha con trazabilidad, ocultar con atajos de motivo, aval) + acceso desde `/admin` | V6, V7, V27, V28, V29 | Hecho (rama `v2/cu-35`) · `admin-resenas.integration.spec.ts` (6) + `moderacion-resena.spec.ts` (6). Correo `resena_ocultada`. Las reseñas nacen en CU-15 (pendiente): en producción la bandeja arranca vacía. A1 queda en la unidad transversal de `AdminGuard` |
| 4.7 | CU-36 | Métricas Comerciales Internas | RF-29 | Nuevo | Lectura: `orders`, `order_items`, `products`, `editorial_partners`, `supplier_purchases`, `supplier_purchase_items`, `subscriptions`, `subscription_payments`, `b2b_quotes`, `institutions`, `physical_copies`, `service_tickets`, `retrieval_items`; escritura solo en `audit_log` (A4). 0046: índices del tablero | `GET /admin/metricas`, `GET /admin/metricas/exportar` (nuevas; módulo `metricas`) | `/admin/metricas` (filtros con atajos de período, KPIs, ventas y margen por editorial y por juego, alertas de stock, cartera B2B, flota, exportación Excel/CSV) + acceso desde `/admin` | V3, V4, V30–V37 | Hecho (rama `v2/cu-36`) · `admin-metricas.integration.spec.ts` (9) + `metricas.spec.ts` (10). Antes se corrigió CU-32: `order_items.unit_price` es el precio ya descontado (rama `fix/cu-32-descuento-linea`) |

### Bloque 2 — B2C (Módulo A, Tienda)

| Orden | CU | Nombre | RF | Estado vs v1 | Tablas v2 | Rutas v1 que se reutilizan o reemplazan | Pantalla v1 | Decisiones | Avance |
|---|---|---|---|---|---|---|---|---|---|
| 2.1 | CU-07 | Explorar y Filtrar Catálogo | RF-04/05 | Existe con cambios | Lectura: `products`, `product_levels`, `product_subjects`, `product_soft_skills`, `levels`, `subjects`, `soft_skills`, `editorial_partners`, `reviews`, `teacher_profile_levels/_subjects`; A5 escribe `review_reports`, `reviews.moderation_status` y `audit_log` (módulo b2c). Sin migración | `GET /catalogo/filtros`, `GET /catalogo/juegos` (filtros pedagógicos, lúdicos y comerciales + 5 órdenes), `GET /catalogo/juegos/{id}` (sin demos ni recursos), `GET /catalogo/juegos/{id}/similares`, `GET /catalogo/juegos/{id}/resenas`, `POST /resenas/{id}/reportes` (nuevas: filtros, similares, reseñas, reportes) | `/catalogo` (buscador, panel de filtros en `<details>`, interruptor de perfil docente, orden, filtros activos removibles, grilla de tarjetas con favorito), `/catalogo/juego` (bloques comercial, pedagógico, técnico y de comunidad; calcular envío; reportar reseña; A4 con similares) | V7, V38, V39, V40 | Hecho (rama `v2/cu-07`) · `catalogo.integration.spec.ts` (16) + `catalogo-curado.spec.ts` (9). El acceso a "Publicar Reseña" se agrega con CU-15. La ficha ya no ofrece demos, recursos ni compra institucional (Fase 2); sus endpoints se retiran con la etiqueta `v1-final` |
| 2.2 | CU-08 | Explorar Editoriales Aliadas | RF-06 | Existe con cambios | `editorial_partners`, `products` | `GET /editorial-partners[/{id}]` (se retira `/click`) | `/editoriales` | — | Hecho (commit 759b73e, `v2/cu-08`) |
| 2.3 | CU-09 | Gestionar Favoritos | RF-11 | Existe con cambios | `favorites` (migración 0047: `chk_favorites_xor_target`, índices `ux_favorites_user_product/_editorial`, `idx_favorites_user_created`; borra favoritos de recursos) | `GET/POST /favorites` (solo `producto_id` o `editorial_id`; POST idempotente 201/200; 404 si no disponible), `DELETE /favorites/{id}` | `/cuenta/favoritos` (pestañas Juegos y Editoriales, precio y stock en vivo, agregar al carrito, quitar), `FavoritoBoton` (A1: diálogo de inicio de sesión) | V41, V42 | Hecho (rama `v2/cu-09`) · `favoritos.integration.spec.ts` (13) + `guardar-favorito.spec.ts` (3) |
| 2.4 | CU-10 | Agregar al Carrito (desc. por volumen) | RF-08 | Existe con cambios | `carts`, `cart_items`, `products` (`stock` = stock comercial, V43), `editorial_partners`. Sin migración | `GET /carrito`, `POST /carrito/lineas` (suma con tope de stock, A2/A3 409), `PUT /carrito/lineas/{juego_id}` (A4, 0 = quitar), `DELETE /carrito/lineas/{juego_id}`, `POST /carrito/cotizar` (pública, A1), `POST /carrito/fusionar` (A1). Sin `contexto` (V45) | `/carrito` (líneas con imagen, editorial, volumen, A2/A3 en la línea, resumen, calcular envío, A1 sin sesión), contador en la cabecera, botón en la ficha y en favoritos; `/institucion/carrito` y `/institucion/checkout` ocultas | V43, V44, V45, V46 | Hecho (rama `v2/cu-10`) · `carrito.integration.spec.ts` (17) + `reglas-carrito.spec.ts` (8). Pantalla sin prueba E2E en navegador (Playwright no instalado) |
| 2.5 | CU-11 | Calcular Costo de Envío | RF-09 | Existe con cambios | `products` (`weight_grams`, `length/width/height_cm`, `is_active`), `editorial_partners`. Sin migración | `POST /shipping/calculate` (pública; CP en 3 formatos; A3 422; A4 503 con el texto del CU; bultos A6; caché 60 s y tope de 2,5 s) | `/carrito` (elige modalidad y ve el total estimado), ficha del juego, `/checkout` (precarga lo elegido); componente `CotizadorEnvio` | V47, V48, V49 | Hecho (rama `v2/cu-11`) · `envio.integration.spec.ts` (10) + `calcular-envio.spec.ts` (8). Sin prueba E2E en navegador |
| 2.6 | CU-12 | Finalizar Compra B2C | RF-09 | Existe con cambios | `orders` (`payment_method`, `transfer_receipt_url`), `order_items`, `products.stock` (reserva al crear, kardex `sale`/`sale_reversal`), `audit_log` (módulo b2c). Migración 0048 (`acalud_pickup`, sin índice de pedido pendiente por carrito) | `GET /checkout/medios-de-pago`, `POST /checkout` (FOR UPDATE ordenado; A3/A7 409 con `juegos`/`resumen`; A8 rollback), `POST /pedidos/{id}/comprobante`, `POST /webhooks/mercadopago` (paid / cancelled con restitución / pending / under_review); `GET /pedidos/{id}` suma medio, modalidad y comprobante | `/checkout` (3 pasos), `/checkout/resultado` (MP, A4 rearmar carrito, A6, transferencia con comprobante) | V1, V50–V54 | Hecho (rama `v2/cu-12`) · `checkout.integration.spec.ts` (20) + `iniciar-checkout.spec.ts` (13) + `calcular-envio.spec.ts` (+2). Sin prueba E2E en navegador |
| 2.7 | CU-13 | Ver Historial de Compras | RF-10 | Existe con cambios | `orders` (suma `subtotal`, `discount_total` congelados y el índice `(user_id, created_at DESC)`; migración 0049), `order_items`, `reviews`, `audit_log` | `GET /pedidos` (filtros estado, desde, hasta, q; A5 422), `GET /pedidos/{id}` (importes congelados, líneas con imagen/editorial/disponible/puede_resenar), `GET /pedidos/{id}/comprobante` (URL firmada de 5 min), `GET /pedidos/{id}/resumen-pdf` (A4), `POST /pedidos/{id}/comprobante` (+ aviso al Backoffice, A3) | `/cuenta/pedidos` (filtros, A2/A5/A7, detalle con línea de avance, comprobante, PDF, seguimiento) | V1, V55–V58 | Hecho (rama `v2/cu-13`) · `historial.integration.spec.ts` (9). Sin prueba E2E en navegador. La reseña enlaza a la ficha del juego (CU-15 pendiente) |
| 2.8 | CU-14 | Seguir Pedido Logístico | RF-10 | Existe con cambios | `orders`, `audit_log` (fechas de hitos), `order_tracking_events` (caché de 5 min). Sin migración | `GET /pedidos/{pedido_id}/tracking` (siempre 200: hitos, despacho, retiro, movimientos del correo con timeout de 2 s; 404 con el texto del CU) | `/cuenta/pedidos/seguimiento?id=` (3 bloques, copiar código, reintentar) · el correo de despacho enlaza directo | V1, V59–V61 | Hecho (rama `v2/cu-14`) · `ver-seguimiento-pedido.spec.ts` (13) + `seguimiento.integration.spec.ts`. Sin prueba E2E en navegador. El enlace oficial apunta al portal de Correo Argentino sin el código |
| 2.9 | CU-15 | Publicar Reseña Verificada | RF-12 | Nuevo | `reviews`, `audit_log` (módulo b2c), `outbox_emails`; lectura de `orders`/`order_items`, `institution_members`, `physical_loans`/`physical_copies`, `game_sessions`, `subscriptions`, `levels`. Sin migración | `GET /catalogo/juegos/{id}/mi-resena`, `POST /catalogo/juegos/{id}/resenas`, `PUT /catalogo/juegos/{id}/mi-resena` | `/catalogo/juego` (formulario en la sección de reseñas: respaldo, estrellas, nivel, experiencia; editar; A1, A2, A4) + enlace "Dejar una reseña" desde `/cuenta/pedidos` | V6, V7, V62–V64 | Hecho (rama `v2/cu-15`) · `resenas-verificadas.integration.spec.ts` (13) + `resena-verificada.spec.ts` (8). Sin prueba E2E en navegador |

### Bloque 1 — Identidad

| Orden | CU | Nombre | RF | Estado vs v1 | Tablas v2 | Rutas v1 que se reutilizan o reemplazan | Pantalla v1 | Decisiones | Avance |
|---|---|---|---|---|---|---|---|---|---|
| 1.1 | CU-01 | Registrar Usuario | RF-01 | Existe con cambios | `users` (rol `buyer`, 0050), `user_tokens` (purpose `email_verification`), `carts`/`cart_items` (vía fusión), `audit_log` (módulo auth: `user_registered`, `email_verified`), `outbox_emails` | `POST /auth/registro` (sesión + cookie HttpOnly), `POST /auth/verificacion`, `POST /auth/verificacion/reenvio`, `POST /carrito/fusionar` (+`ajustes`) | `/registro`, `/verificar` | V8, V65–V68 | Hecho (rama `v2/cu-01`) · `auth.integration.spec.ts` + `registro-usuario.spec.ts`. Sin prueba E2E en navegador. Textos legales de Términos y Privacidad hechos (V89). Anti-bot hecho (V90) |
| 1.2 | CU-02 | Iniciar Sesión | RF-01/03 | Existe con cambios | `users` (+`is_active`, 0051), `institution_members`, `institutions`, `carts`, `sessions`, `login_attempts` (+índice por IP, 0051), `audit_log` (módulo auth: `user_logged_in`, `login_failed`), `outbox_emails` (`aviso-bloqueo`) | `POST /auth/sesion` (+`contexto`; 401/403/423), `GET /me/contexto`, `POST /carrito/fusionar` (admin: sin fusión) | `/login`, `/elegir-contexto`, aviso de verificación y de ajustes del carrito en la navegación | V69–V73 | Hecho (rama `v2/cu-02`) · `auth.integration.spec.ts` (bloque CU-02 v2) + `cuenta.spec.ts`. Sin prueba E2E en navegador |
| 1.3 | CU-03 | Cerrar Sesión | RF-01 | Existe con cambios | `sessions` (borrado), `audit_log` (módulo auth: `user_logged_out`), `carts`/`cart_items` (sin tocar) | `DELETE /auth/sesion` (200 `{ya_cerrada}`, cookie expirada, `Cache-Control: no-store` en pedidos con credenciales) | Barra de navegación (`site-nav`), aviso en `/login` y `/catalogo`, `lib/sesion-local.ts` | V74–V76 | Hecho (rama `v2/cu-03`, apilada sobre `v2/cu-02`) · `auth.integration.spec.ts` (bloque CU-03 v2). Sin prueba E2E en navegador: A3 (Atrás) y A4 (varias pestañas) están implementados pero sin verificar en un navegador real |
| 1.4 | CU-04 | Recuperar Contraseña | RF-01 | Existe con cambios | `auth_tokens` (0052, antes `user_tokens`), `users`, `login_attempts` (se limpian los fallos), `sessions` (se revocan todas), `audit_log` (módulo auth: `password_reset_requested`, `password_reset_completed`), `outbox_emails` | `POST /auth/recuperacion` (límite 3/15 min por IP y por correo), `POST /auth/recuperacion/validar`, `POST /auth/recuperacion/restablecer` | `/recuperar`, `/restablecer` | V77–V80 | Hecho (rama `v2/cu-04`) · `recuperacion.integration.spec.ts`. Sin prueba E2E en navegador |
| 1.5 | CU-05 | Actualizar Perfil Pedagógico | RF-02 | Existe con cambios | `users` (nombre), `teacher_profiles` (`notify_offers`), `teacher_profile_levels`, `teacher_profile_subjects`, `levels`, `subjects`, `institution_members` (solo lectura), `audit_log` (`profile_updated`) | `GET /me/perfil`, `PUT /me/perfil` (reemplaza a `PUT /me`) | `/cuenta` (formulario de perfil, nombre en la barra) | `perfil-pedagogico.integration.spec.ts` | Hecho |
| 1.6 | CU-06 | Cambiar Correo Electrónico | RF-01 | Existe con cambios | `auth_tokens` (`email_change`, `target_email`), `users`, `sessions` (se revocan todas al confirmar), `audit_log` (módulo auth: `email_change_requested`, `email_change_invalid_password`, `email_change_cancelled`, `email_changed`), `outbox_emails` | `GET/POST/DELETE /me/cambio-correo`, `POST /me/cambio-correo/reenvio`, `POST /auth/cambio-correo/confirmar` | `/cuenta/correo`, `/confirmar-correo` | `cambio-email.integration.spec.ts` | Hecho |

**Nota transversal del Bloque 1 (RNF-02):** la web guarda hoy el token en `localStorage` (`apps/web/lib/api.ts`). v2 exige cookie httpOnly. El backend ya la soporta (ADR-004); el cambio es del frontend.

---

## 2. Matriz tabla v2 → CU

Columnas:
- **Propietario:** el CU cuyo flujo crea el registro.
- **Lectores:** los CU que lo leen o lo modifican.
- **Migración:** qué hay que hacer partiendo de la base actual. Recordatorio: se migra de a poco, no se reemplaza la base.

| Tabla v2 | Propietario | Lectores | Migración |
|---|---|---|---|
| `users` | CU-01 | CU-02, 04, 06, todos | Adaptar: `role docente` pasa a `global_role buyer`; `email_verified` arranca en FALSE |
| `auth_tokens` | CU-01, 04, 06 | — | Adaptar desde `user_tokens` (agregar `target_email`) |
| `educational_levels` | CU-30 | CU-05, 07, 16, 17 | Adaptar desde `levels` |
| `subjects` | CU-30 | CU-05, 07 | Existe |
| `soft_skills` | CU-30 | CU-07 | Nueva |
| `teacher_profiles` (+ `_levels`, `_subjects`) | CU-05 | CU-07 | Adaptar a selección múltiple y agregar `notify_offers` |
| `editorial_partners` | CU-30 | CU-07, 08, 09 | Adaptar: `slug`, `is_own_brand`; se retira el link de salida y el contador de clics |
| `products` (+ `product_levels`, `_subjects`, `_soft_skills`) | CU-30 | CU-07, 10, 11, 12, 22 | Adaptar: `retail_stock`, descuento por volumen, datos logísticos y pedagógicos |
| `supplier_purchases`, `supplier_purchase_items` | CU-31 | CU-36 | Nueva |
| `favorites` | CU-09 | CU-08 | Adaptar (se quita `resource_id`) |
| `carts`, `cart_items` | CU-10 | CU-01, 02, 12 | Adaptar (se quita el contexto institucional) |
| `orders`, `order_items` | CU-12 | CU-13, 14, 32, 36 | Adaptar: estado `preparing`, `bank_transfer`, comprobante, descuento de stock al crear la orden |
| `institutions`, `institution_levels` | CU-16 | CU-17, 21, 22 | Adaptar: tipo de gestión, entidad de facturación, niveles B2B |
| `institution_members` | CU-16, 21 | Todo el Módulo B | Adaptar: varias escuelas por usuario (se quita `uq_single_admin_per_user`); se suman invitaciones pendientes (V8) |
| `ludoteca_packages`, `ludoteca_package_items` | CU-30 | CU-17 | Nueva |
| `b2b_quotes`, `b2b_quote_items` | CU-17 | CU-18, 33, 36, 37 | Nueva |
| `subscriptions` | CU-18 | CU-19, 20, 22–29, 34, 36, 37 | Nueva (con estado `cancelled`, V3) |
| `subscription_payments` | CU-18, 37 | CU-34, 37 | Nueva (con `rejection_reason` si se aprueba la nota N2 del CU-37) |
| `physical_copies` | CU-31 | CU-19, 22–24, 34, 36 | Nueva (con `lost` y `transferred_to_retail`, V4) |
| `physical_loans` | CU-23 | CU-24, 26, 28 | Nueva (reemplaza `institutional_assignments`) |
| `service_tickets` | CU-19, 20 | CU-34 | Nueva (con marca de fuera de cupo, V5) |
| `retrieval_items` | CU-20 | CU-34 | Nueva |
| `pi_form_templates`, `pi_form_fields` | CU-25 (base en CU-16, V9) | CU-26, 27, 28, 29 | Nueva |
| `game_sessions`, `session_field_answers` | CU-26 | CU-27, 28, 29 | Adaptar desde las sesiones de juego de v1 (pasan a apuntar a `physical_loan_id`) |
| `reviews` | CU-15 | CU-07, 35 | Nueva (con un reporte por usuario, V7) |
| `audit_logs` | Todos | — | Existe como `audit_log` (se mantiene el nombre de v1 o se renombra en la migración de roles) |

---

## 3. Protecciones de v1 que se conservan aunque el esquema v2 no las trae

Se conservan porque se decidió migrar de a poco. Cada una está respaldada por un CU o un RNF de v2, así que **no** son elementos sin respaldo.

| Tabla v1 | Qué protege | Respaldo en v2 |
|---|---|---|
| `sessions` | Revocación real de sesiones en el servidor, en todos los canales (web y APK) | CU-03 RN-03.3, CU-04 RN-04.4, RNF-02, ADR-004 |
| `login_attempts` | Bloqueo tras 5 intentos en 15 minutos | CU-02 |
| `processed_payments` | Webhook idempotente: un mismo pago nunca se procesa dos veces | CU-12 RN-12.4, CU-18 A6 ("webhook firmado e idempotente") |
| `outbox_emails` | Los correos no se pierden si el proveedor falla | Notificaciones de CU-01, 04, 06, 12, 18, 21, 34, 37 |
| `stock_movements` | Historial de cada cambio de stock | CU-31 A5 ("auditado"), RN-31.4 (stock nunca negativo) |
| `order_tracking_events` | Línea de tiempo del envío | CU-14 |
| Rol `acalud_app` | Permisos mínimos de la app sobre la base | Migración 0020; mitigación de seguridad (RNF de seguridad) |

---

## 4. Funciones de v1 que pasan a Fase 2

**Estado: retiradas el 2026-12-07 (V93).** El código anterior queda en la etiqueta git `v1-final` (sobre el commit `f241bbf`, con los 37 CU de v2 ya en producción). Las rutas, pantallas y tablas de la lista siguiente ya no existen; la migración `0055` borró las tablas.

Decisión original: primero se **ocultan** y al final se **borran**, dejando una etiqueta en git, por ejemplo `v1-final`, para poder recuperarlas.

| Función v1 | Rutas | Pantallas | Evidencia en v2 |
|---|---|---|---|
| Encuestas | `/polls*`, `/admin/polls*` (10) | `/encuestas`, `/admin/encuestas` | Ningún CU v2 las menciona; Fase 2 según la Biblia |
| Propuestas de juegos | `/proposals*`, `/admin/proposals*` (5) | `/propuestas`, `/admin/propuestas` | Fase 2 según la Biblia |
| Demos digitales | `/catalogo/juegos/{id}/demo/*`, `/admin/products/{id}/demo` | Dentro de `/catalogo/juego` y `/admin/productos` | RN-01.5, RN-07.3, RN-30.4 |
| Recursos descargables | `/catalogo/recursos/{id}/descarga`, `/admin/resources*` (5) | `/admin/recursos` | RN-07.3, RN-09.1, RN-22.3, RN-30.4 |
| Categorías | `/admin/categories*` (4) | `/admin/categorias` | v2 usa niveles, materias y habilidades blandas |
| Carrito y checkout institucional | Parámetro `contexto` en `/carrito`, `/checkout`, `/pedidos` | `/institucion/carrito`, `/institucion/checkout` | RN-10.2, RN-12.1 |
| Click a editorial | `POST /editorial-partners/{id}/click` | Dentro de `/editoriales` | RN-07 (CU-08) |
| Licencias institucionales | Las reemplazan CU-22, 23 y 24 (§1) | `/mis-juegos` | Reescritura a ejemplares físicos |

---

## 5. Decisiones V1–V13 → CU afectados

| Decisión | Resumen | CU |
|---|---|---|
| V1 | Vencimiento automático de órdenes (transferencia a 48 h hábiles, Mercado Pago a 24 h) y de cotizaciones; el paso a `past_due` sigue siendo manual. **Hecho** (rama `v2/vencimientos`): V86–V88 | 12, 18, 32, 33, 34 |
| V2 | Nuevo CU-37 | 37 (y 13, 17, 18, 34 lo referencian) |
| V3 | Estado `cancelled` en suscripciones | 20, 34, 36 |
| V4 | Valores `lost` y `transferred_to_retail` | 31, 34, 36 |
| V5 | Cupo de jornadas por período de facturación, con marca de fuera de cupo | 19, 34 |
| V6 | Para reseñar desde la escuela hay que haber usado el juego; si se edita, pierde el aval | 15, 35 |
| V7 | Una reseña reportada sigue visible; un reporte por usuario | 07, 35 |
| V8 | Invitaciones pendientes; rechazar deja `revoked`; rehabilitar vuelve a `invited` | 21, 01 |
| V9 | La plantilla base del PI se crea en CU-16 | 16, 25, 26 |
| V10 | Reglas globales numeradas RN-G01 en adelante | Todos (citas en tests y commits) |
| V11 | Se usan los valores literales de los CU | 21 y los CU que los citan |
| V12 | CU-16 sin validación previa | 16 |
| V13 | Sin pedido de préstamo dentro del sistema | 22, 23 |
| V14 | Plantillas sugeridas del PI (A2): 3 por nivel, propuestas y aprobadas por el usuario (2026-12-04), en `domain/cuestionario-pi.ts` | 25 |
| V15 | A2 se ofrece mientras la escuela siga con la base automática (sin versión, o v1 sin campos propios) | 25 |
| V16 | RN-02: términos prohibidos = ejemplos del CU + sinónimos evidentes, sin acentos; "nombre" solo junto a alumno/estudiante/niño | 25 |
| V17 | Transición compatible de `game_sessions` (0041): esquema v2 + columnas v1 (`key_learnings`, `would_reuse`, `difficulties`, `editable_until`) opcionales hasta reescribir CU-27/28/29, donde se eliminan | 26, 27, 28, 29 |
| V18 | `Idempotency-Key` en la carga de sesiones: un reintento devuelve la misma sesión (A7, 4G / APK) | 26 |
| V19 | Rango inicial del Dashboard del PI = ciclo lectivo en curso (1/3 → hoy; en ene–feb, el ciclo anterior completo); atajo "Cuatrimestre" = cuatrimestre escolar en curso (1º mar–jul, 2º ago–dic) | 28, 29 |
| V20 | Panel unificado en `/institucion/dashboard`; `/institucion/reportes` redirige ahí | 28 |
| V21 | CU-29 A3: más de 5.000 sesiones → se avisa y se sugiere acotar el período (sin generación en segundo plano) | 29 |
| V22 | CU-19: las jornadas especiales consumen el cupo del período de facturación en que se PIDEN (fecha del pedido), no el de la fecha de la jornada; las fuera de cupo no consumen | 19, 34 |
| V23 | CU-20: motivos predefinidos de cancelación (el CU pide "selector predefinido + detalle libre" sin listarlos): Restricción presupuestaria, Bajo uso de la ludoteca por los docentes, Cambio o cierre del Proyecto Institucional, Insatisfacción con el servicio o los juegos, Cambio a otro proveedor, Otro (este último exige detalle de 10+ caracteres) | 20 |
| V24 | CU-32 A4: la cancelación devuelve al stock B2C lo que el kardex registró como vendido para ESA orden (neto de `sale` y `sale_reversal`), no las cantidades de `order_items`: hoy (v1) el stock baja al pagar y en CU-12 v2 bajará al crear la orden; así una orden `pending` sin descuento no infla el stock | 32, 12 |
| V25 | CU-32: la restitución se asienta con el tipo de kardex nuevo `sale_reversal` (migración 0044), separado de los ajustes manuales para las métricas de CU-36 | 32, 36 |
| V26 | CU-32: el estado v1 `under_review` (pago de Mercado Pago con monto distinto o sin stock al pagar) se ve en la bandeja (filtro y contador "En revisión") y solo admite cancelar; su destino final se decide en CU-12 v2 | 32, 12 |
| V27 | CU-35 paso 10 ("Reseña #N"): número correlativo `reviews.review_number` (identity, migración 0045) para nombrar la reseña ante el admin y el autor sin exponer el UUID | 35 |
| V28 | CU-35 paso 7 / A6: el motivo de ocultamiento es texto libre de 10 a 500 caracteres con tres atajos que lo completan (lenguaje ofensivo o discriminatorio; spam o publicidad ajena al uso pedagógico; nombres, DNI o diagnósticos de alumnos, RN-02) | 35 |
| V29 | CU-35 A3: la auditoría de publicar depende del origen: `review_approved` si venía reportada (flagged) y `review_published` si se restituye una oculta (hidden); la nota opcional va en `new_values` | 35 |
| V30 | CU-36 paso 3: el período por defecto son los últimos 30 días (incluido hoy, hora argentina), con atajos de 30 y 90 días y año en curso | 36 |
| V31 | CU-36 paso 4: el umbral de stock crítico es un campo del tablero (5 por defecto, parámetro de la consulta); alerta si el stock está en cero o por debajo del umbral | 36 |
| V32 | CU-36 A3: `wholesale_margin_pct` se interpreta como margen sobre venta: costo estimado = venta × (1 − margen/100) | 36, 30 |
| V33 | CU-36: los filtros de tipo de gestión y estado de suscripción (del resumen) se incluyen y solo afectan a la cartera B2B y a la flota; editorial y juego solo a B2C y stock | 36 |
| V34 | CU-36: días de cobertura = stock ÷ (unidades vendidas en el período ÷ días del período); sin ventas se informa "Sin ventas en el período" | 36 |
| V35 | CU-36: la proyección de ingresos recurrentes es el equivalente mensual de las suscripciones activas (precio anual ÷ 12) | 36 |
| V36 | CU-36 A4: el CSV usa ";" como separador, coma decimal y BOM UTF-8 (Excel en español), con una sección por bloque; el Excel tiene 6 hojas | 36 |
| V37 | CU-36 A4: como `audit_log.entity_id` es obligatorio, cada exportación lleva un id propio; los filtros y el formato van en `new_values` | 36 |
| V38 | CU-07: el orden "Relevancia / Recomendados" pone primero los juegos con stock, después los mejor calificados (más reseñas desempata) y después los más nuevos | 07 |
| V39 | CU-07 A4: los similares son hasta 4 juegos activos que comparten nivel o materia con el dado de baja; si el enlace no corresponde a ningún juego, los 4 primeros del orden "Recomendados" | 07 |
| V40 | CU-07 A5: motivos de reporte de lista fija (Spam o publicidad · Datos personales de menores · Lenguaje ofensivo · Otro, con detalle obligatorio); el motivo queda en la auditoría `review_flagged`, sin migración | 07, 35 |
| V41 | CU-09: la columna `favorites.resource_id` se conserva hasta el retiro de Fase 2; la regla nueva (XOR) exige que quede en NULL y solo uno de producto/editorial esté cargado. Los favoritos de recursos existentes se borran | 09 |
| V42 | CU-09: un juego de editorial inactiva se trata como no disponible (no se puede guardar y aparece "No disponible actualmente"); A3 es idempotente (200 con el mismo favorito, antes 409) | 09, 07 |
| V43 | CU-10: las columnas `products.stock`, `price` y `name` no se renombran a `retail_stock`, `retail_price` y `title`; `stock` ya es el stock comercial (las copias en comodato están en `physical_copies`, RN-10.4) | 10, 12, 30 |
| V44 | CU-10 A1: el carrito anónimo vive en el navegador (localStorage) y el servidor solo lo cotiza (`POST /carrito/cotizar`). Al iniciar sesión o registrarse se fusiona (`POST /carrito/fusionar`): si el juego ya estaba se suman las cantidades con tope en el stock; lo no disponible se descarta. Se limpia al cerrar sesión (RNF-02) | 10, 01, 02, 03 |
| V45 | CU-10: el carrito y el checkout institucional (parámetro `contexto`, `/institucion/carrito`, `/institucion/checkout`) se ocultan como Fase 2; sus specs quedan en `describe.skip` y se borran con `v1-final` | 10, 12 |
| V46 | CU-10: tope técnico de 9999 unidades por línea (el límite real es el stock, A2); el aviso de volumen dice "unidad" en singular cuando falta una | 10 |
| V47 | CU-11: el código postal se acepta en los tres formatos argentinos (1856, C1425 y CPA de 8 como B1856ABC), sin importar mayúsculas; se cotiza con los 4 dígitos. El texto de error de A1 es literal del CU | 11, 12 |
| V48 | CU-11: un juego sin peso cargado se cotiza con 500 g y deja una advertencia en el log (no se bloquea la compra por un dato pendiente de CU-30); sin medidas de algún juego se cotiza solo por peso | 11, 30 |
| V49 | CU-11 paso 8: la opción gratuita "Retiro en depósito / punto Acalud" se difiere a CU-12, que es quien la guarda en el pedido. A2 (CP sin cobertura) es inalcanzable con los adapters actuales. A6: por encima de 25 kg se fracciona en bultos parejos y el costo es la suma | 11, 12 |
| V50 | CU-12 A2: los datos para transferir salen de las variables de CU-18 (`ACALUD_CBU`, `ACALUD_ALIAS`, `ACALUD_CUIT`) y el titular de `ACALUD_RAZON_SOCIAL`. Sin CBU no se ofrece la transferencia. Reserva informada: 48 horas hábiles (el vencimiento automático es la tarea transversal V1) | 12 |
| V51 | CU-12 A2 / CU-13 A3: el comprobante se adjunta por un endpoint aparte (`POST /pedidos/{id}/comprobante`) después de crear la orden; la pantalla lo encadena si se eligió en el checkout. Solo órdenes propias por transferencia en `pending`; reemplazar borra el anterior | 12, 13 |
| V52 | CU-12: un pago de Mercado Pago con monto distinto al de la orden la deja en `under_review` con el stock reservado; la resuelve el Backoffice en CU-32 (cancelar restituye) | 12, 32 |
| V53 | CU-12 (cierra V49): modalidad `acalud_pickup` "Retiro en punto Acalud", sin costo, sin domicilio y sin plazo fijo; la dirección sale de `ACALUD_PUNTO_RETIRO` y sin ella no se ofrece. Va última en la lista para que la opción preseleccionada siga siendo el correo más económico | 11, 12 |
| V54 | CU-12 (técnicas): el stock se reserva al crear la orden, así que se elimina el índice "un pedido pendiente por carrito" (el carrito se vacía en la misma transacción). La preferencia de Mercado Pago se crea dentro de la transacción para que una falla haga rollback completo (A8). Un pago `pending` no se registra como procesado, para que su aprobación posterior se aplique (A6). Un aprobado que llega con la orden ya cancelada no la reabre: queda auditado (`order_payment_after_close`) para gestionar el reembolso. Órdenes de v1 sin reserva: el stock se descuenta al aprobarse el pago. Las órdenes B2B ya no se crean por el checkout (RN-12.1) | 12 |
| V55 | CU-13: se congelan `orders.subtotal` y `orders.discount_total` (migración 0049, con relleno de las órdenes existentes desde `order_items`) para que el historial y el PDF nunca recalculen contra el precio vigente (RN-13.3). El historial pasa a ser solo B2C (RN-13.2): las órdenes B2B de v1 dejan de listarse | 13 |
| V56 | CU-13: el mensaje de acceso a una compra ajena pasa al literal del CU ("No tenés permisos para visualizar esta compra.") manteniendo 404, para no revelar si el pedido existe. El comprobante propio se ve solo con un enlace firmado de 5 minutos (RNF-02) | 13 |
| V57 | CU-13: "Dejar una reseña" enlaza a la ficha del juego mientras no exista CU-15; aparece solo con la orden confirmada (paid, preparing, shipped, delivered) y sin reseña previa del usuario (RN-06). Un juego dado de baja conserva sus datos en la línea pero sin enlace a la ficha (A6) | 13 |
| V58 | CU-13: el comprobante resumen (A4) es una constancia de la orden, no una factura; el membrete sale de las variables ACALUD_RAZON_SOCIAL, ACALUD_CUIT, ACALUD_DOMICILIO_FISCAL y ACALUD_CONDICION_IVA. Al adjuntar un comprobante (A3) se encola el correo `comprobante_pedido_cargado` al Backoffice. Una transferencia pendiente se rotula "Pendiente de comprobante" o "En revisión de transferencia" según tenga comprobante | 13 |
| V59 | CU-14 A3: los horarios de retiro salen de la variable de entorno ACALUD_HORARIO_RETIRO (opcional, texto libre; sin ella se dice que se informan por correo). Los mensajes del retiro por estado (preparando, listo para retirar, retirado) no figuran en el CU y se redactaron para esta unidad | 14 |
| V60 | CU-14 poscondición: el seguimiento es de solo lectura sobre las órdenes. Se elimina la auto-entrega de v1 (RN-008): si el correo informa "entregado" se muestra en los movimientos, pero el estado lo cambia el Backoffice en CU-32. Solo se escribe la caché de eventos. Un pedido `under_review` muestra "Estamos verificando tu pago…" (el CU no lo define) | 14 |
| V61 | CU-14 A5 / RN-14.4: la consulta al correo tiene tope de 2 s y su falla nunca devuelve error: la respuesta es siempre 200 con el estado interno, el código y `movimientos.estado` (`ok`, `sin_eventos`, `no_disponible`, `no_aplica`). El 404 usa el texto del CU: "No encontramos el pedido solicitado." Las fechas de la línea de progreso salen de `audit_log`; las órdenes anteriores sin registro muestran el hito sin fecha. Un solo operador (Correo Argentino) hasta que exista otro adaptador | 14 |
| V62 | CU-15 A5: el filtro automático de RN-02 solo rechaza números con forma de DNI (7–8 dígitos, con o sin puntos); no hay lista de palabras bloqueadas: el lenguaje ofensivo queda para el reporte (CU-07 A5) y la moderación (CU-35). El comentario se guarda como texto plano, sin etiquetas HTML ni caracteres de control. RN-02 se muestra como recordatorio visible, sin casilla de confirmación | 15 |
| V63 | CU-15: con V6, el respaldo de escuela exige membresía activa y un préstamo o una sesión a nombre del docente bajo una suscripción de esa escuela (active, past_due, cancellation_requested, retrieving o closed). El respaldo B2C toma la compra confirmada más reciente. Con un único respaldo no hace falta elegirlo. El respaldo de escuela solo admite niveles habilitados en B2B (RN-08) | 15 |
| V64 | CU-15 A3: se puede editar una reseña `published` o `flagged` (la reportada sigue `flagged`); no se exige volver a acreditar el respaldo, que no cambia. Si tenía Aval Institucional lo pierde (V6) y se encola el correo `resena_aval_a_revisar` a los administradores para que puedan volver a otorgarlo en CU-35 | 15 |
| V65 | CU-01 A2: un correo ya registrado se informa de forma explícita (409, con enlaces a iniciar sesión y recuperar), como pide el CU; se reemplaza la anti-enumeración de v1. Se compensa con un límite de altas por IP (30 por hora desde V90, antes 10; ajustable con `ACALUD_LIMITE_REGISTRO_POR_HORA`; valor por defecto elegido por el equipo técnico, a confirmar) | 1 |
| V66 | CU-01: la aceptación de Términos y Privacidad (Ley 25.326) se guarda en la auditoría del alta (`user_registered`, con la fecha), sin columna nueva | 1 |
| V67 | CU-01 paso 2: contraseña del alta de 8 a 128 caracteres con mayúscula, minúscula y número, más el rechazo de contraseñas filtradas (lista local ampliada con comunes de 8–11). La recuperación (CU-04) sigue con la política de v1 hasta su unidad | 1 |
| V68 | CU-01 RN-01.1: el rol base pasa de `docente` a `buyer` (migración 0050, `RENAME VALUE`, sin tocar filas). El registro abre la sesión (cookie HttpOnly + token para la APK); el carrito del navegador se suma al de la cuenta y devuelve `ajustes` para avisar (A4) | 1 |
| V69 | CU-02 A3: bloqueo de 15 minutos tras 5 intentos fallidos por correo, más un tope de 30 fallos por IP en la misma ventana (contra el barrido de muchos correos desde un mismo origen). El intento que dispara el bloqueo encola una sola vez el correo `aviso-bloqueo` al titular | 2 |
| V70 | CU-02 A4: nueva columna `users.is_active` (migración 0051, por defecto TRUE). La cuenta desactivada se informa solo después de comprobar la contraseña (403), para no revelar qué correos existen; con contraseña incorrecta recibe el mismo 401 que cualquiera. Las sesiones abiertas de una cuenta desactivada dejan de valer | 2 |
| V71 | CU-02 A2: `login_failed` se audita solo cuando la cuenta existe (`audit_log` exige una entidad); los intentos con correos inexistentes quedan en `login_attempts` con correo, IP y momento. El mensaje es idéntico en ambos casos (RN-02.1) | 2 |
| V72 | CU-02: la web nunca guarda el token (solo cookie HttpOnly, SameSite=Lax, Secure en producción); el token viaja en la respuesta para la APK, que lo usa como Bearer | 2 |
| V73 | CU-02 paso 10: pantalla nueva "Elegí dónde entrar" (`/elegir-contexto`) para quien tiene escuelas activas o invitaciones pendientes; admin va a `/admin`; comprador sin escuelas, al catálogo. La ruta de retorno (`?volver=`) solo acepta rutas internas (RN-02.3). El admin no fusiona carrito (RN-02.4) | 2 |
| V74 | CU-03 A2: `DELETE /auth/sesion` pasa de 204 a 200 con `{ya_cerrada: boolean}` para que el cliente distinga "Cerraste tu sesión de forma segura." de "Tu sesión fue cerrada." (el CU pide el segundo texto cuando la sesión ya había vencido). La auditoría `user_logged_out` se asienta solo si había una sesión que cerrar (RNF-06: "cierre válido") | 3 |
| V75 | CU-03 paso 2: el cierre es inmediato; solo se pide confirmación si hay un formulario con cambios sin guardar (se reemplaza el diálogo de v1 que preguntaba siempre). Lo declaran CU-26 (cargar sesión) y CU-33 (editor de presupuesto) con `useCambiosSinGuardar`; otro formulario futuro lo puede sumar con una línea | 3 |
| V76 | CU-03 RNF-02 / A3: las respuestas de la API a pedidos con cookie o Bearer llevan `Cache-Control: no-store`, y `vercel.json` lo agrega a las pantallas privadas (`/institucion`, `/admin`, `/cuenta`, `/mis-sesiones`, `/elegir-contexto`). Destino tras salir: tienda → `/catalogo`; ludoteca, Backoffice, sesión ya vencida o sin conexión → `/login`. Varias pestañas (A4) por `BroadcastChannel` | 3 |
| V77 | CU-04: migración 0052, `user_tokens` pasa a `auth_tokens` (`token_type`, `target_email`), como pide el CU y el modelo v2. Solo cambian nombres: los datos, índices y permisos se conservan | 4 |
| V78 | CU-04: restablecer la contraseña por el enlace del correo sigue verificando el correo si no lo estaba (comportamiento de v1 que el CU no menciona; decisión del usuario): el enlace prueba que controla ese correo | 4 |
| V79 | CU-04: vigencia del enlace de 60 minutos (era 30 en v1). Política de la contraseña nueva igual a la del alta (V67: 8 a 128 caracteres con mayúscula, minúscula y número, no filtrada) más la confirmación; rige también la regla de no repetir la contraseña actual (RN-04.5). Un error de contraseña no consume el enlace (A4) | 4 |
| V80 | CU-04 A2/A5: la respuesta de la solicitud tarda al menos 400 ms (ajustable con `ACALUD_RECUPERACION_PISO_MS`) para que "existe" y "no existe" no se distingan por tiempo. Límite de 3 solicitudes cada 15 minutos por IP y por correo (`ACALUD_LIMITE_RECUPERACION_POR_IP` / `_POR_CORREO`), en memoria como el del alta. Con la cuenta desactivada se audita el intento (`password_reset_requested` con `motivo: cuenta_desactivada`); con un correo inexistente no se audita nada (no hay entidad a la que apuntar). Nuevo `POST /auth/recuperacion/validar` para comprobar el enlace al abrirlo (paso 9) y `Referrer-Policy: no-referrer` en `/restablecer` (RNF-02) | 4 |
| V81 | CU-05: migración 0053. Se retiran `level_id`, `subject_id` y `school_name` de `teacher_profiles` (decisión del usuario): los datos ya vivían en las tablas puente desde la 0023 y la escuela escrita a mano contradice RN-05.1; en producción había un único perfil de prueba | 5 |
| V82 | CU-05: el nombre y el apellido se unifican en un solo campo «Nombre y apellido» (3 a 150 caracteres). `PUT /me` se reemplaza por `PUT /me/perfil`; el nombre visible se muestra en la barra de navegación (decisión del usuario). Las tablas `levels`/`subjects` conservan su nombre hasta CU-30 | 5 |
| V83 | CU-06 A2: el CU dice «bloqueo temporal tras reiterados fallos» sin cifra (decisión del usuario): 5 contraseñas erróneas en 15 minutos bloquean el pedido con 429 aunque la siguiente sea correcta; se cuentan en `audit_log` (`email_change_invalid_password`), así sobreviven a un reinicio. Además, tope de 5 solicitudes o reenvíos por cuenta y hora (A7, `ACALUD_LIMITE_CAMBIO_CORREO_POR_HORA`) | 6 |
| V84 | CU-06 A4: el correo de otra cuenta se rechaza con el texto explícito del CU, en vez del mensaje genérico de v1 (decisión del usuario). Es seguro porque el pedido exige sesión y contraseña y está limitado por tasa. Si otra cuenta lo toma antes de confirmar, 409 y el enlace queda invalidado | 6 |
| V85 | CU-06 paso 12: al confirmar se revocan TODAS las sesiones y la pantalla lleva a ingresar con el correo nuevo (decisión del usuario; v1 no cerraba la sesión). El pedido pide además «confirmar nuevo correo» y manda un aviso de seguridad al correo vigente (RN-06.4). El reenvío no pide la contraseña de nuevo: la solicitud ya la verificó y el destino no cambia | 6 |
| V86 | V1 · «48 horas hábiles» de la transferencia (decisión del usuario): se cuentan solo de lunes a viernes en hora de Argentina (UTC-3); sábado y domingo el reloj se detiene y sigue el lunes a las 00:00. No hay calendario de feriados. Mercado Pago vence a las 24 h corridas. Función pura `sumarHorasHabiles` (`domain/vencimiento.ts`) | 12, 32 |
| V87 | V1 (decisión del usuario): una orden por transferencia que ya tiene comprobante (`transfer_receipt_url`) NO vence: espera la revisión del Backoffice (CU-32, que confirma o cancela). Una orden de Mercado Pago vence a las 24 h aunque tenga un pago pendiente guardado (CU-12 A6); si ese pago se acredita después, el webhook existente no la reabre y deja el aviso `order_payment_after_close` en la auditoría para gestionar el reembolso | 12, 32 |
| V88 | V1 · el job corre en el propio proceso de la API (como el outbox): órdenes cada 15 minutos, cotizaciones cada hora, con un bloqueo asesor de PostgreSQL para que dos instancias no lo repitan. Cada orden se cancela en su transacción (revalida con la fila bloqueada), devuelve al stock lo que el kardex registró como vendido (V24), audita `order_expired_cancelled` (sin actor, módulo b2c) y avisa al comprador. Las cotizaciones `sent` con vigencia anterior a hoy pasan a `expired` y auditan `quote_expired` (módulo b2b). `past_due` sigue manual | 12, 18, 32, 34 |
| V89 | CU-01 y transversal: textos legales redactados por el equipo (proyecto académico, con aviso visible): `/terminos` y `/privacidad` (v1.0, vigentes desde el 2026-12-06), con las normas argentinas reales (Ley 25.326, Ley 24.240, botón de arrepentimiento de 10 días). La casilla del alta los enlaza en pestaña nueva y un pie global los ofrece en todas las pantallas. La auditoría `user_registered` guarda `terminos_version` (`VERSION_TERMINOS` en el dominio, igual a `apps/web/lib/legal.ts`). La casilla `privacidad@acalud.com.ar` es de ejemplo | 1 |
| V90 | CU-01 y transversal: anti-bot con trampa invisible propia, sin servicios externos. El alta acepta `sitio_web` (campo oculto fuera de pantalla que debe llegar vacío) y `ms_formulario` (tiempo en pantalla); con texto en la trampa o con menos de 3000 ms se responde un 422 genérico («No pudimos procesar el registro. Intentá nuevamente.», `registro-bloqueado`), no se crea la cuenta y se audita `registration_blocked_bot` (módulo `auth`, motivo, IP, sin el correo). Si el cliente no informa el tiempo (APK, integraciones) solo se evalúa la trampa. El tope de altas por IP sube de 10 a 30 por hora (actualiza V65) | 1 |
| V91 | Backoffice, A1 transversal (CU-30 a CU-36): `AdminGuard` registra en `audit_log` cada intento de una cuenta sin rol admin (`admin_access_denied`, módulo `backoffice`, actor, `{metodo, ruta}` sin query string, IP) antes de responder 403. Sin sesión sigue siendo 401 y no se audita; si el insert falla, igual responde 403 (la auditoría no abre la puerta). Cierra la nota de A1 de los CU del Backoffice | 3 |
| V92 | CU-31 y CU-36: la migración 0054 cambia el valor por defecto de `supplier_purchases.purchase_date` de `CURRENT_DATE` (zona de la sesión, UTC en Render) a la fecha de Buenos Aires. El INSERT del CU-31 ya la calculaba así; el default cubre cualquier otra vía y evita que, entre las 21:00 y las 24:00 de Argentina, la compra quedara con la fecha de mañana. Las compras ya cargadas no se tocan | 4 |
| V93 | Retiro de Fase 2 (tag `v1-final`, migración 0055): se borran encuestas, propuestas, demos, recursos y descargas, categorías, licencias institucionales (asignaciones e inventario de licencias, `/mis-juegos`, `/institucion/docentes`, `/institucion/inventario`), el carrito y el checkout institucional (`contexto`, `carts.institution_context_id`; queda un carrito por cuenta) y el enlace externo (`products.external_url`, `editorial_partners.external_website_url`, `favorites.resource_id`). Se agregó `institutional_inventories` a la lista porque solo alimentaba las licencias. Producción tenía 1 propuesta, 1 asignación y 1 inventario de licencias de prueba, y el resto en 0. Las órdenes B2B de v1 (historial) y los renombres cosméticos (`levels`, `products.*`, `audit_log`) NO se tocan: quedan como deuda documentada | 5 |
| V94 | Pruebas E2E (Playwright + axe) en `apps/web/e2e`: 5 recorridos con navegador real (registro/ingreso/salida y anti-bot; perfil pedagógico y cambio de correo; compra por transferencia; Backoffice con A1; registro de institución y ludoteca) contra la API compilada, el export estático y un Postgres descartable en Docker (`infra/scripts/e2e-up.sh`, puerto 54329, nunca producción). Corren a mano con `pnpm test:e2e` y no entran en el gate de CI (necesitan Docker y navegador). axe (WCAG 2.1 A/AA) revisa cada pantalla visitada y falla ante violaciones serias o críticas. Hallazgos corregidos en la misma rama: el nombre accesible del enlace «Mi cuenta» no empezaba con el texto visible (WCAG 2.5.3) y el carrito y el checkout quedaban angostos y encimados en escritorio por el ancho del contenedor base (nuevo `contenedor--ancho`). La ludoteca activa (suscripción con ejemplares) queda fuera: se cubre en la suite de integración | transversal |
| V95 | APK, unidad 1 del plan de la APK: Capacitor 7 → 8 (8.6.3) antes de sumar plugins (decisión del usuario; el documento de arquitectura de la APK decía 7 y se avisa a la compañera). Android: minSdk 24 (mínimo de Capacitor 8; la RNFM-05 pide que funcione desde Android 10, no excluye versiones anteriores), compile/target 36, androidx al día, `density` en `configChanges`, sintaxis `=` de Gradle y google-services 4.4.4. Se conservan Gradle 9.5 y AGP 9.3, más nuevos que el mínimo (8.14.3 / 8.13), por eso no se usó `cap migrate`. Edge-to-edge de Android 15+: `SystemBars.insetsHandling = 'native'` (la web no usa `viewport-fit=cover`, el WebView queda dentro de las barras sin cambiar el CSS). Compilar exige JDK 21 (el JBR de Android Studio) | RFM-01..10 (APK) |
| V96 | APK, unidad 2: CU-02 A8 (v2.5). `POST /auth/sesion` acepta `cliente` (`web` o `apk`, opcional; por omisión, web). Con `apk`, después de validar la contraseña y la cuenta activa, se exige al menos una escuela activa o una invitación pendiente (mismo cálculo que `contexto`, CU-02 paso 7) y que la cuenta no sea admin; si no, 403 `urn:acalud:problema:apk-solo-ludotecas` con el texto literal del CU, sin sesión nueva y con `login_failed` (`motivo: apk_sin_membresia`) en la auditoría. No suma un fallo de bloqueo (las credenciales eran correctas) y el rechazo llega después de la contraseña, así no revela membresías a terceros. Con `apk` no se emite la cookie: el token viaja solo como Bearer (ADR-004). La web no cambia. CU-03 A6 ya se cumplía en el servidor; la purga local del token va en la unidad 6. Archivos: `identidad/application/iniciar-sesion.ts`, `auth.controller.ts`, `esquemas.ts`, `errores.ts`, OpenAPI `/auth/sesion` y 6 pruebas de integración en `auth.integration.spec.ts`. |
| V97 | APK, unidad 3: CU-22 A7 (v2.5). Ruta nueva `GET /instituciones/{institucion_id}/ludoteca/ejemplares/{codigo}` para el escaneo QR o Code 128 del `asset_code` (y para el ingreso manual, RNFM-04). Exige ser miembro activo (A1 igual que el catálogo). El código se acota por formato y se busca sin distinguir mayúsculas solo entre los ejemplares de la suscripción de esa escuela: de otra escuela, del depósito, inexistente o malformado responde lo mismo, 404 `urn:acalud:problema:ejemplar-no-corresponde` con el texto literal del CU, así no revela inventario ajeno. Devuelve el juego (id y título, para abrir la ficha existente), el préstamo abierto de quien escanea (`mi_prestamo_id`, para CU-26) y las `acciones` permitidas, calculadas con las mismas precondiciones que validan los casos de uso destino: prestar (suscripción activa, en estantería, ni dañado ni retirado), devolver (préstamo abierto, en cualquier estado), reportar (activa, en estantería, sin ticket abierto) y cargar sesión (el préstamo es de quien escanea). El servidor vuelve a validar al ejecutar cada acción. RN-22.2: el detalle físico (código, estados, docente y tickets) solo para el Encargado; el docente recibe `ejemplar: null`. RN-01: sin datos comerciales. Archivos: `institucional/application/ludoteca.ts` (`ConsultarEjemplarPorCodigo`, `accionesEjemplar`), `ludoteca.repository.pg.ts` (`ejemplarPorCodigo`), `ludoteca.controller.ts`, OpenAPI, 6 pruebas unitarias y 5 de integración. |
| V98 | APK, unidad 4: CU-31 paso 10 (v2.5) y CU-22 A7. La hoja de etiquetas del Backoffice imprime, por cada `asset_code`, un QR, un Code 128 y el código en texto (el texto sirve para el ingreso manual, RNFM-04). Librería: `bwip-js` 4.11 (MIT), una sola dependencia para los dos formatos, cargada con un import dinámico solo cuando hay etiquetas (la primera carga de `/admin/inventario` no cambia). Los símbolos se generan en el navegador como SVG y se muestran en `<img>` con `alt` vacío: una imagen no ejecuta scripts y el código ya figura como texto. Diseño: QR y texto arriba y el Code 128 a todo el ancho de la etiqueta (estirado en horizontal con `preserveAspectRatio="none"`, que no altera la lectura), porque con códigos de unos 16 caracteres la barra mínima quedaba en ~0,2 mm; al imprimir, 2 columnas, margen blanco (zona silenciosa) y `break-inside: avoid` para no partir una etiqueta entre hojas; siempre negro sobre blanco, también en modo oscuro. Se renombró la clase de impresión a `.hoja-etiquetas`: `.etiquetas` ya la usaba otra lista y la regla de impresión podía ocultar esas páginas. E2E nuevo en `04-backoffice.spec.ts` (lote con comodato, dos etiquetas con sus dos símbolos cargados y axe). |
| V99 | APK, unidad 5: ADR-006 y RN-01, perfil de build móvil. `pnpm build:mobile` (`scripts/build-movil.mjs`) compila con `NEXT_PUBLIC_BUILD_TARGET=mobile` y la API de producción, poda `out/` y audita el resultado; `pnpm apk:sync` lo copia al proyecto Android. Una sola lista de pantallas (`lib/rutas-movil.mjs`) sirve para la poda y para el guarda en tiempo de ejecución (`components/guarda-movil.tsx`), que lleva al inicio cualquier ruta ajena. Quedan 15 pantallas: inicio `/app`, acceso y recuperación, invitaciones, Mis sesiones, la ludoteca (catálogo, préstamos, servicios, sesión nueva) y los textos legales; se podan 111 archivos (tienda, carrito, checkout, cuenta B2C, registro, Backoffice, selector de contexto, dashboard y cuestionario del PI, que son solo web). Las ramas `ES_MOVIL` se resuelven al compilar: en la APK la portada lleva a `/app`, la barra muestra Inicio, Ludoteca y Mis sesiones (sin carrito ni cuenta), el login no ofrece crear cuenta, manda `cliente: 'apk'` (V96), no sincroniza carritos y va a `/app`, cerrar sesión vuelve siempre al acceso, y los enlaces a pantallas de la web (suscripción, plantel, dashboard, cuenta) se reemplazan por un texto. En el build móvil el transporte es siempre Bearer, porque con `cliente: 'apk'` el servidor no emite cookie; el token sigue en `localStorage` hasta la unidad 6. Inicio `/app` en versión base (escuelas y accesos, objetivos de 48dp); la unidad 7 lo completa. Queda en el paquete el cliente de la API con las rutas de toda la API (son direcciones protegidas en el servidor, no pantallas). Pruebas: unitarias de la lista y la poda (vitest de la web) y E2E `e2e/movil` (`pnpm e2e:movil`, viewport Pixel 7, axe, sin scroll horizontal): rechazo B2C con el texto del CU, ingreso de una Encargada sin cookie, tienda inaccesible y salida que borra el token. La APK de depuración compila (5,6 MB). Nota: `next/font/google` descarga las fuentes en cada build y a veces falla por la red; reintentar lo resuelve. |
| V100 | APK, unidad 6: RNFM-02, CU-02 A8 y CU-03 A6, token de sesión en el Android Keystore. Nuevo `apps/web/lib/token-sesion.ts`, que es el único lugar que conoce dónde vive el token; `lib/api.ts` lo usa con `conBearer` antes de cada pedido y `trasRespuesta` después. Plugin: `@aparajita/capacitor-secure-storage` 8.0.1 (MIT, versión para Capacitor 8, el que sugiere el documento de arquitectura): cifra con AES-GCM usando una clave que genera y custodia el Android Keystore, sin depender de un servicio externo; se descartó `@capacitor/preferences` porque guarda en texto plano. Reglas: (1) en la APK nativa el token nunca toca `localStorage`, y al arrancar se borra el que dejaban versiones anteriores; (2) se lee una vez y queda en memoria; (3) si el Keystore falla al leer (clave inválida tras restaurar un respaldo) se purga y se pide ingresar; si falla al guardar, la sesión queda solo en memoria hasta cerrar la app, nunca en texto plano; (4) CU-03 A6: al cerrar sesión se purga el token local aunque falle la red; (5) ante un 401 se purga, pero solo si el token enviado sigue siendo el vigente (un 401 tardío no borra una sesión nueva). La web no cambia: sigue con la cookie HttpOnly y sin token (V72). El build móvil abierto en un navegador (pruebas E2E) usa `localStorage`, porque ahí no hay Keystore. `android:allowBackup="true"` sigue en el manifiesto y se revisa en la unidad 10 (release). Pruebas: `lib/token-sesion.test.ts` (9 casos con el plugin simulado), E2E web 13/13 y móvil 2/2, `cap sync` detecta el plugin y `assembleDebug` compila. |
| V101 | APK, unidad 7: RFM-01 y RFM-10, pantalla de inicio `/app`. Selector de escuela (solo si hay más de una) que la app recuerda entre aperturas (`lib/escuela-activa.ts`: es solo un id; el servidor revalida la membresía en cada pedido, y un id ajeno se ignora). Botón grande «Escanear caja», accesos a Catálogo, Mis sesiones e Invitaciones y, para el Encargado, Préstamos y Servicio técnico. Resumen operativo del Encargado (`app/app/resumen-encargado.tsx` y `lib/resumen-ludoteca.ts`) armado con cuatro rutas que ya existían, en paralelo y con falla independiente: ejemplares disponibles, prestados y fuera de servicio (catálogo), los tres préstamos abiertos más antiguos (préstamos), solicitudes de servicio abiertas (servicios) y sesiones, préstamos y docentes del período (dashboard); sin gráficos (CU-28: el panel completo es solo web). Barra de navegación inferior solo en el build móvil (`components/barra-inferior.tsx`): Inicio, Escanear, Ludoteca y Sesiones, con la escuela activa en cada enlace, la sección actual marcada con `aria-current` y una forma (no solo color), separación de la barra del sistema con `env(safe-area-inset-bottom)` y `scroll-padding-bottom` para que el foco no quede tapado. «Escanear» apunta a `/app/escanear`, que construye la unidad 8 (hasta entonces el guarda vuelve al inicio; la APK no se distribuye antes de la unidad 10). Diseño auditado con Hallmark en modo solo informe (decisión del usuario, 09/12/2026): `sloplint` sin hallazgos en el código; sobre capturas a 360px (claro, oscuro, foco y colores forzados) se corrigieron dos objetivos de menos de 48dp, metadatos unidos con punto medio, cifras que se cortaban y accesos en dos columnas; se descartó la regla del sello de Hallmark porque la pantalla usa el sistema propio del proyecto. Pruebas: 8 unitarias nuevas y E2E móvil 3/3 (resumen, barra, 360px sin scroll horizontal y escuela recordada). |
| V102 | APK, unidad 8: RFM-04, RNFM-04 y CU-22 A7, pantalla `/app/escanear`. Plugin oficial `@capacitor/barcode-scanner` fijado en 3.1.5 (MIT; la 3.1.7 y la 4.x ya exigen Capacitor 9): abre su propia pantalla nativa con linterna (si el teléfono tiene flash) y botón de cancelar, con etiquetas para lector de pantalla, pide el permiso de cámara por su cuenta y lee QR y Code 128 (las dos caras de la etiqueta de V98) con ML Kit. Se descartó `@capacitor-mlkit/barcode-scanning` porque su pantalla lista necesita el módulo de Google Play y la linterna, otro plugin. El plugin exige minSdk 26: por decisión del usuario (09/12/2026) se subió a **29 (Android 10)**, alineado con RNFM-05. Manifiesto: permiso `CAMERA` y `uses-feature camera required=false` (sin cámara la app igual se instala). Los errores se distinguen por `code`, nunca por el texto (códigos de `OSBARCError` en io.ionic.libs:ionbarcode-android 2.1.2, leídos del código fuente porque no están documentados): 0006 cancelado (no se muestra error, el foco va al ingreso manual), 0007 permiso negado (se explica cómo darlo en Ajustes) y el resto, «no pudimos leer la etiqueta». El texto leído se normaliza con el mismo formato que valida la API; un QR que no es de Acalud se avisa sin consultar. El ingreso manual está siempre (es la alternativa en web y ante etiqueta dañada). El código se resuelve con la ruta de V97 (`api.ejemplarPorCodigo`), que muestra el juego, el estado de la caja (solo al Encargado, RN-22.2) y las acciones permitidas como botones; los destinos ya llevan `?ejemplar=` / `?prestamo=` para la precarga de la unidad 9. «No corresponde» usa el texto literal de CU-22 A7. Tamaño: la APK de depuración pasó de 5,6 a 63,8 MB (código sin minificar de CameraX, Compose, ZXing y ML Kit, más la librería nativa de ML Kit para 4 arquitecturas); una prueba descartable de release con R8 y solo `arm64-v8a` y `armeabi-v7a` dio **15,5 MB** (< 35 MB, RNFM): se aplica en la unidad 10. Auditoría Hallmark (solo informe): `sloplint` sin hallazgos en el código; sobre capturas a 360px se corrigieron título repetido con la etiqueta del campo, dos botones primarios compitiendo, la fecha con doble punto y el `text-wrap: balance` del título. Pruebas: 10 unitarias nuevas (formato, códigos de error, escaneo simulado, destinos) y E2E móvil 4/4 (ingreso manual: formato inválido, caja ajena y caja propia en minúsculas, con axe y 360px). |
| V103 | APK, unidad 9: CU-23, CU-24, CU-26 A8, CU-19 A8 y RNFM-03, los flujos que salen del escáner. Las pantallas web ya aceptaban precarga por parámetro: préstamo con `?ejemplar=`, sesión con `?prestamo=` (precarga préstamo, juego y curso) y ticket con `?ejemplar=&tipo=&descripcion=`; la devolución con daño ya derivaba a CU-19 precargado. Se corrigió el enlace «Registrar la devolución» del escáner, que ahora abre el diálogo de control físico de ese ejemplar con `?devolver=<ejemplar_id>`. RNFM-03: nuevo `apps/web/lib/conexion.ts` con `@capacitor/network` 8.0.1 (MIT) en la APK y `navigator.onLine` en la web; en el WebView de Android `navigator.onLine` puede quedar en verdadero con wifi sin salida, por eso en nativo manda el plugin. Sin red, préstamo y devolución se bloquean al enviar con el texto literal «Se requiere conexión a internet para registrar préstamos físicos.» y un aviso visible mientras dura el corte; los botones no se deshabilitan (un botón deshabilitado no explica por qué y no recibe foco). La conexión se vuelve a consultar al enviar, no solo por el evento. CU-26 A8: verificado sin cambios que la `Idempotency-Key` vive en el estado del formulario, se reutiliza en cada reintento junto con las respuestas en pantalla y se renueva solo al cargar otra sesión. E2E móvil: sin conexión no se crea el préstamo ni la devolución (conteo en la base) y con conexión sí; en la sesión, el servidor guarda el primer envío pero la respuesta se corta, el reintento manda la misma clave y queda una sola fila en `game_sessions`. Auditoría Hallmark (solo informe): se quitó la línea con puntos medios del diálogo de devolución; el rótulo previo al título (eyebrow) es diseño web previo y queda fuera de alcance. |
| V104 | APK, unidad 10: RNFM-05, RNFM-06 y RNFM-08, build de release. Permisos del APK final (manifiesto ya fusionado con los plugins): solo `INTERNET`, `ACCESS_NETWORK_STATE` (lo agrega `@capacitor/network`) y `CAMERA`, más `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, que es interna de AndroidX, de nivel firma, y el usuario no la ve. Sin ubicación, contactos, micrófono ni galería. `allowBackup="false"`, `fullBackupContent="false"` y `data_extraction_rules.xml` que excluye todo, tanto de la copia a la nube como del traspaso entre teléfonos (en Android 12+ `allowBackup` ya no frena el traspaso): el token está en el Keystore, que no se copia, y restaurar el resto dejaría una sesión rota. El FileProvider de la plantilla ya no expone el almacenamiento externo (queda solo la caché): ningún plugin de la APK comparte archivos. Release con R8 (`minifyEnabled`) y `shrinkResources`, y `abiFilters` `arm64-v8a` y `armeabi-v7a` solo en release: el debug conserva x86 para el emulador. Resultado: 15,6 MB (el debug pesa 64 MB; el límite es 35 MB). Se verificó en el APK que las clases de los tres plugins y de los plugins internos de Capacitor siguen con su nombre después de R8: Capacitor las busca por nombre desde `capacitor.plugins.json`. `versionCode` 3 y `versionName` 2.5.0 (la versión de los CU). Sin `server.url`, sin texto plano y sin `webContentsDebuggingEnabled` (el release no es depurable). Firma: se reutiliza el keystore que ya existía fuera del repo (RSA 2048, válido hasta 2053), leído de `android/keystore.properties`, que está en `.gitignore`. No se crea uno nuevo, porque con otra clave Android no instala la actualización encima de la versión anterior. `apksigner` verifica la firma v2. Pendiente sin dispositivo: el arranque en frío de menos de 3 s y la prueba del escáner y del modo avión en un celular. El escáner de seguridad de Capgo (`capgo-sec`) no se corrió: se hicieron a mano sus mismas comprobaciones (configuración, secretos en el bundle, token en texto plano y manifiesto), sin hallazgos. Guía `apps/web/APK.md`: cómo compilar, firmar e instalar, y checklist de la defensa. |
| V105 | API, preparación para TypeScript 6. VS Code ya trae TS 6, que marca como obsoletos `moduleResolution: "Node"` (node10) y `baseUrl` en `apps/api/tsconfig.json`. La salida que propone el mensaje (`ignoreDeprecations: "6.0"`) rompe la compilación con TS 5.7.3, que es la versión fijada en el repo, así que se migró: `module` y `moduleResolution` se heredan de la base (`NodeNext`, como en el resto del monorepo) y se quitó `baseUrl`, que no se usaba (no hay `paths` ni imports absolutos). Como `apps/api/package.json` no declara `"type": "module"`, `NodeNext` sigue emitiendo CommonJS: el `dist/` que corre en Render quedó **idéntico byte a byte** (305 archivos comparados). Dos ajustes en las pruebas: un `import()` dinámico del helper de integración pasó a import estático (con `NodeNext`, `import()` exige extensión, y el módulo ya estaba cargado por `AppModule`), y un cast a `Buffer` para ExcelJS que TS 6 rechazaba. Verificado con TS 5.7.3 y con TS 6.0.3: la API compila sin errores en las dos versiones. |

---

## 6. Fase 2 — migraciones aditivas (0022 a 0032)

**Decisión del 2026-12-03 (en lugar del "todas las migraciones primero" del plan):** se adoptó la estrategia *expandir ahora, renombrar con cada CU*.
- **Expandir:** las migraciones de esta fase solo **agregan** tablas y columnas. El código v1 no las conoce y sigue funcionando sin cambios.
- **Renombrar:** los renombres y retiros viajan con el CU que reescribe ese código.

Rama: `v2/fase2-esquema`. Todavía no está en `main`, así que no se aplicó en producción.

| Migración | Agrega | CU / reglas | Test |
|---|---|---|---|
| 0022 | `levels.allowed_in_b2b` y `display_order`, nivel "Superior / Adultos", `soft_skills` | RN-08, CU-05, 07, 30 | `esquema-v2` · 0022 |
| 0023 | `product_levels`, `product_subjects`, `product_soft_skills`, `teacher_profile_levels`, `teacher_profile_subjects` (con copia del perfil v1) | CU-05, 07, 30 | 0023 |
| 0024 | Editoriales: `slug`, `is_own_brand`, campos internos, `updated_at`. Juegos: `sku`, ficha pedagógica, edades, jugadores, duración | CU-07, 08, 30 | 0024 |
| 0025 | `institutions.management_type` y `billing_entity_name`; `institution_levels`; `ludoteca_packages` y sus ítems; trigger RN-08 | CU-16, 17, 30 | 0025 |
| 0026 | `supplier_purchases` y sus ítems (RN-10) | CU-31, 36 | 0026 |
| 0027 | `b2b_quotes` y sus ítems; `subscriptions` (con `cancelled`, V3); `subscription_payments` (con `rejection_reason`, N2, y RN-37.2) | CU-17, 18, 33, 34, 37 | 0027 |
| 0028 | `physical_copies` (V4), `physical_loans`, `service_tickets` (V5), `retrieval_items`; triggers RN-04 y RN-03/RN-11 | CU-19 a 24, 31, 34 | 0028 |
| 0029 | `pi_form_templates`, `pi_form_fields`, `session_field_answers`; referencias v2 en `game_sessions` | CU-25 a 29 | 0029 |
| 0030 | `reviews` (RN-06, RN-35.1), `review_reports` (V7) | CU-07, 15, 35 | 0030 |
| 0031 | `order_status` agrega `preparing`; `orders.payment_method` y `transfer_receipt_url` | CU-12, 13, 32 | 0031 |
| 0032 | `audit_log.module` | Todos (auditoría) | 0032 |

**Invariantes que el spec `esquema-v2` vuelve a verificar con cada migración:**
- toda tabla tiene RLS;
- `acalud_app` tiene permisos sobre toda tabla;
- toda clave foránea de las tablas v2 tiene índice.

**Diferencias deliberadas con `acalud_schema_v2.sql`:**
- Los ids son `uuid`, no `BIGINT`.
- Hay índices en todas las claves foráneas.
- `updated_at` se mantiene con trigger.
- Los triggers devuelven `check_violation`, que la API traduce a 422.

**Orden de la Fase 3 (decisión del 2026-12-03):** por flujo de punta a punta — CU-30 → CU-17 → CU-33 → CU-18 → CU-37 → CU-31 → CU-34 → CU-22..29 — en vez de los bloques de la Biblia, porque CU-17 necesita los paquetes y niveles que carga CU-30.

**Pendiente (no aditivo), cada uno en la unidad de su CU:**

| Cambio | CU |
|---|---|
| ~~`institutional_teachers` → `institution_members`~~ — hecho en 0034 (CU-21). Quedan las columnas FK `institutional_teacher_id` de `game_sessions` / `institutional_assignments` | CU-23 a CU-26 |
| `levels` → `educational_levels` | CU-30 / CU-05 |
| ~~`users.role` `docente` → `buyer`~~ — hecho en 0050 (CU-01); la columna sigue llamándose `role`, solo cambió el valor del enum | — |
| ~~`users.is_active` e índice de `login_attempts` por IP~~ — hecho en 0051 (CU-02) | — |
| ~~`user_tokens` → `auth_tokens`~~ — hecho en 0052 (CU-04): `purpose` pasó a `token_type` y `payload` a `target_email` (lo usará CU-06) | — |
| ~~`teacher_profiles.email_notifications` → `notify_offers`; retirar `level_id`, `subject_id`, `school_name`~~ — hecho en 0053 (CU-05) | — |
| `products.stock` → `retail_stock`, `price` → `retail_price`, `name` → `title`; umbral mayorista ≥ 2; NOT NULL de la ficha | CU-10 / CU-30 |
| Retirar `external_url` y `external_website_url` | CU-08 |
| `game_sessions`: referencias NOT NULL; límites de v2 (1–200 alumnos, 1–480 minutos) | CU-26 |
| Valor `under_review` de `order_status` | CU-12 |
| `audit_log` → `audit_logs` | Al adaptar el código de auditoría |
| ~~Tablas de Fase 2 (encuestas, propuestas, demos, recursos, categorías, licencias)~~ — hecho en 0055 (V93), con la etiqueta `v1-final` | — |

---

## 7. APK «Acalud Ludoteca»: CU v2.5, RFM y RNFM → implementación

**Fuentes:**
- Los 36 CU v2.5 de `docs_2.0/Acalud_Apk/CUv2/`, del 08/12/2026. Cambian 11: CU-02, 03, 19, 21, 22, 23, 24, 26, 27, 28 y 31.
- Las definiciones de RFM-01 a RFM-10 y RNFM-01 a RNFM-08, en `docs_2.0/Definiciones de Arquitectura APK (actualizado 2026-12-07).docx`, secciones 3 y 4.
- El «Diseño de Arquitectura Beta2», con ADR-001 a ADR-008.

**En criollo:** la APK no repite la web. Es la misma aplicación del Módulo B, empaquetada con Capacitor 8 (ADR-001; el documento original decía 7, ver V95). Suma solo lo que un celular aporta:
- escanear la etiqueta de cada caja;
- guardar el token en el Keystore;
- bloquear préstamos y devoluciones sin conexión.

Las reglas siguen en el servidor (RNFM-07). Por eso la mayoría de los requisitos se cumplen con pantallas que ya existían y una sola ruta nueva de API (V97).

**Pruebas que se citan abajo:**
- `auth.it`: `apps/api/test/integration/auth.integration.spec.ts`.
- `catalogo.it`: `apps/api/test/integration/ludoteca-catalogo.integration.spec.ts`.
- `sesiones.it`: `apps/api/test/integration/sesiones-aulicas.integration.spec.ts`.
- `e2e-apk`: `apps/web/e2e/movil/06-apk-movil.spec.ts`, el build móvil en un navegador con tamaño de celular contra la API local.
- `podar`: `apps/web/scripts/podar-movil.test.mjs`.
- Unitarias: `apps/web/lib/{token-sesion,inicio-movil,escaner,conexion}.test.ts`.

### 7.1 Los 11 CU que cambian en v2.5

| CU | Flujo nuevo | Decisiones | Avance |
|---|---|---|---|
| CU-02 | A8: el ingreso por la APK es solo para Docentes y Encargados (cuenta con membresía `active` o `invited`, y que no sea admin). Si no cumple: 403 con el texto literal | V96, V99 | Hecho · `auth.it`, `e2e-apk` |
| CU-03 | A6: al cerrar sesión se borran el token del Keystore y el estado local, aunque falle la red, y también ante cualquier 401 | V100 | Hecho · `token-sesion.test.ts`, `e2e-apk` |
| CU-19 | Abrir tickets desde la APK, precargados desde el escaneo o desde una devolución con daño | V99, V103 | Hecho · `e2e-apk` (pantalla web incluida en el paquete) |
| CU-21 | A3: aceptar o rechazar invitaciones desde la APK | V99 | Hecho · `podar` (`/invitaciones` está en el paquete) |
| CU-22 | A7: escanear el `asset_code` (QR o Code 128), con alternativa manual | V97, V102 | Hecho · `catalogo.it`, `escaner.test.ts`, `e2e-apk` |
| CU-23 | A8: préstamo desde el escaneo, solo con conexión | V103 | Hecho · `e2e-apk` |
| CU-24 | A8: devolución desde el escaneo, solo con conexión, y derivación a CU-19 | V103 | Hecho · `e2e-apk` |
| CU-26 | A8: sesión precargada desde el escaneo; la `Idempotency-Key` se mantiene entre reintentos | 0041, V103 | Hecho · `sesiones.it`, `e2e-apk` (respuesta cortada después de que el servidor guardó: queda una sola sesión) |
| CU-27 | Consulta de Mis sesiones desde la APK | V99 | Hecho · `podar` |
| CU-28 | Vista operativa resumida en el celular (el tablero completo sigue en la web) | V101 | Hecho · `inicio-movil.test.ts`, `e2e-apk` |
| CU-31 | Paso 10: etiquetas con QR y Code 128 | V98 | Hecho · `apps/web/e2e/04-backoffice.spec.ts` |

### 7.2 Requisitos funcionales móviles (RFM)

| RFM | Qué pide | Cómo se cumple | Decisiones | Estado |
|---|---|---|---|---|
| RFM-01 | Ingreso seguro, contexto con varias escuelas y cierre de sesión | `POST /auth/sesion` con `cliente:'apk'`, token opaco revocable (ADR-004) guardado en el Keystore, selector de escuela que se recuerda, y purga al salir | V96, V99, V100, V101 | Cumplido |
| RFM-02 | Invitaciones pendientes | Pantalla `/invitaciones` de CU-21 dentro del paquete | V99 | Cumplido |
| RFM-03 | Catálogo de la ludoteca y ficha pedagógica, sin precios | `/institucion/ludoteca` dentro del paquete; la API no devuelve datos comerciales (RN-01) | V99 | Cumplido en línea. La copia del catálogo para usar sin red pasa a Fase 2 (ADR-007) |
| RFM-04 | Escaneo de `asset_code` con ingreso manual y acciones según rol | `GET /instituciones/{inst}/ludoteca/ejemplares/{codigo}`, etiquetas con QR, pantalla `/app/escanear` | V97, V98, V102 | Cumplido. Falta probarlo con una etiqueta impresa en un celular real |
| RFM-05 | Préstamo móvil, solo con conexión | Pantalla de préstamos con `?ejemplar=`; el servidor bloquea el ejemplar (RN-04) | V103 | Cumplido |
| RFM-06 | Devolución móvil, solo con conexión | Diálogo de devolución con `?devolver=`; derivación a CU-19 | V103 | Cumplido |
| RFM-07 | Tickets de mantenimiento o reposición | `/institucion/ludoteca/servicios/nueva` precargado | V99, V103 | Cumplido |
| RFM-08 | Carga de sesión con cola offline | `Idempotency-Key` estable entre reintentos y respuestas que quedan en pantalla | 0041, V103 | Cumplido en línea. La cola cifrada sin conexión pasa a Fase 2 (ADR-007) |
| RFM-09 | Mis sesiones y estado de sincronización | `/mis-sesiones` dentro del paquete | V99 | Cumplido. El estado de la cola llega con la cola, en Fase 2 |
| RFM-10 | Tablero operativo resumido del Encargado | Inicio `/app`: disponibles, prestados y dañados, préstamos más antiguos, tickets abiertos y KPI del período, armados con rutas existentes, sin ruta `summary` nueva | V101 | Cumplido |

### 7.3 Requisitos no funcionales móviles (RNFM)

| RNFM | Qué pide | Cómo se cumple | Decisiones | Estado |
|---|---|---|---|---|
| RNFM-01 | Una mano, 48 dp, contraste AA; préstamo por QR en menos de 20 s y sesión en menos de 90 s | Objetivos de 3 rem (48 px) o más, barra inferior, acciones abajo; auditoría Hallmark (solo informe) de las pantallas nuevas. `e2e-apk` pasa axe con WCAG 2.2 AA (incluye 2.5.8, el tamaño de los objetivos) y revisa que no haya scroll horizontal a 360 px en cada pantalla del paquete: inicio, escáner, catálogo, ficha, préstamos (también sin conexión), diálogo de devolución, servicio técnico, nuevo ticket, sesión precargada, Mis sesiones e invitaciones | V101–V103 | Cumplido en diseño. Los tiempos se miden con un celular |
| RNFM-02 | Token en el Keystore, HTTPS, purga al cerrar sesión o al revocarse | `@aparajita/capacitor-secure-storage`, purga ante 401, solo HTTPS, sin copia de seguridad ni traspaso entre teléfonos | V100, V104 | Cumplido. Desvío justificado: sesión opaca revocable de 7 días en vez de JWT de 15 minutos con refresh token (ADR-004) |
| RNFM-03 | Funcionar sin red e idempotencia; préstamos solo con conexión | Préstamo y devolución bloqueados sin red, con el texto literal; idempotencia en sesiones | V103 | Cumplido en línea. La operación sin red pasa a Fase 2 (ADR-007) |
| RNFM-04 | QR y Code 128 en menos de 1,5 s, linterna, ingreso manual | `@capacitor/barcode-scanner` 3.1.5 (ML Kit, linterna); los errores se distinguen por código | V102 | Cumplido. El tiempo de lectura se mide con un celular |
| RNFM-05 | Android 10+, menos de 35 MB, arranque en frío de menos de 3 s | minSdk 29; release de 15,6 MB | V102, V104 | Cumplido en tamaño y versión. El arranque se mide con un celular |
| RNFM-06 | Solo `INTERNET`, `ACCESS_NETWORK_STATE` y `CAMERA` bajo demanda; ningún dato de alumnos | Manifiesto final verificado en el APK; la cámara se pide al abrir el escáner; solo `course_group` (RN-02) | V102, V104 | Cumplido |
| RNFM-07 | Cliente liviano del mismo backend | Roles, bloqueo de préstamos, versionado del PI y auditoría siguen en la API y en PostgreSQL | V97 | Cumplido |
| RNFM-08 | APK firmada con R8, versión semántica y versión mínima soportada | Release firmado, R8, `versionName` 2.5.0 y `versionCode` 3 | V104 | Cumplido, salvo el endpoint de versión mínima, que el propio documento marca como opcional para el MVP (sección 8.4): pasa a Fase 2 |

**Pendiente sin dispositivo:** todas las mediciones en un celular real.
- Tiempos de RNFM-01.
- Lectura en menos de 1,5 s (RNFM-04).
- Arranque en frío (RNFM-05).
- Permiso de cámara aceptado y denegado, y modo avión.

La guía para instalarla está en `apps/web/APK.md`.

## 8. Cómo se mantiene esta matriz

1. Al cerrar cada unidad con el gate en verde, se cambia `Pendiente` por `Hecho · <ruta del test de integración>` en la fila del CU.
2. Si un CU v2 cambia (el equipo edita el `.docx`), se actualiza su fila y se anota la fecha en el encabezado.
3. Cada ruta nueva entra primero al contrato OpenAPI, y el chequeo de drift la vincula. Una ruta sin fila en esta matriz es una ruta sin respaldo.

---

## Cómo explicarlo en una entrevista

"Para pasar a la versión 2 armé una matriz de trazabilidad que conecta cada caso de uso con su requerimiento, las tablas que usa, el código de v1 que se reutiliza y el test que lo prueba. Me sirvió para tres cosas:
- planificar el orden de construcción;
- detectar lo que v2 deja afuera, que se oculta y después se retira;
- justificar las protecciones de v1 que el nuevo esquema no traía, porque cada una se apoya en un requisito de v2.

Así, cualquier línea de código se puede rastrear hasta un requisito escrito."
