# F7 — Matriz de trazabilidad v2 (CU v2 ↔ implementación)

**Proyecto:** Sistema Acalud.

**Alcance:**
- Los 36 CU de `docs_2.0/Acalud_Web/CUv2/`.
- El borrador del CU-37, en `docs_2.0/borradores/`.

**Reemplaza a:** la F6 (`F6-Matriz-Trazabilidad-CU-Implementacion.md`). La F6 queda como historia de v1 y no se borra.

**Regla que gobierna:** los CU v2 son la fuente de verdad.
- Todo lo que se construya tiene que estar respaldado por un CU v2 o por una decisión escrita (V1–V13).
- Todo lo que un CU v2 exige tiene que terminar existiendo.

**Última actualización:** 2026-12-02. Matriz inicial: todavía no se implementó ningún CU v2.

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
| 3.1 | CU-16 | Registrar Institución Educativa | RF-14 | Existe con cambios | `institutions`, `institution_levels`, `institution_members`, `pi_form_templates` | `POST /instituciones`, `GET /instituciones/mine` (pasa a devolver varias) | `/institucion/registrar`, `/institucion` | V9, V12 | Pendiente |
| 3.2 | CU-21 | Gestionar Plantel Docente | RF-20 | Nuevo | `institution_members` + invitaciones pendientes (V8) | — | `/institucion/docentes` (se rehace) | V8, V11 | Pendiente |
| 3.3 | CU-17 | Solicitar Cotización B2B | RF-15 | Nuevo | `b2b_quotes`, `b2b_quote_items`, `ludoteca_packages` | — | — | — | Pendiente |
| 3.4 | CU-18 | Aprobar Presupuesto y Registrar Pago | RF-17 | Nuevo | `b2b_quotes`, `subscriptions`, `subscription_payments` | Reutiliza el adaptador y el webhook de Mercado Pago | — | V1 | Pendiente |
| 3.5 | CU-37 | Ver Cotizaciones, Suscripción y Pagos *(borrador)* | RF-15, RF-17 | Nuevo | `subscriptions`, `b2b_quotes`, `subscription_payments` | — | — | V2 | Pendiente (requiere aprobar el borrador) |
| 3.6 | CU-19 | Solicitar Mantenimiento, Reposición o Jornada | RF-18 | Nuevo | `service_tickets`, `physical_copies` | — | — | V5 | Pendiente |
| 3.7 | CU-20 | Solicitar Cancelación de Suscripción | RF-19 | Nuevo | `subscriptions`, `service_tickets`, `retrieval_items` | — | — | V3 | Pendiente |
| 3.8 | CU-22 | Consultar Catálogo y Disponibilidad de Ludoteca | RF-21 | Reescritura | `physical_copies`, `products`, `subscriptions` | `GET /instituciones/{id}/inventario[/{producto_id}]` | `/institucion/inventario` | V13 | Pendiente |
| 3.9 | CU-23 | Registrar Préstamo Físico | RF-22 | Reescritura | `physical_loans`, `physical_copies` | `POST /instituciones/{id}/asignaciones` | `/institucion/docentes`, `/mis-juegos` | V13 | Pendiente |
| 3.10 | CU-24 | Registrar Devolución Física | RF-22 | Reescritura | `physical_loans`, `physical_copies` | `POST …/revocaciones`, `GET …/docentes/asignaciones[/{docente_id}]`, `GET /docentes/me/asignaciones` | `/institucion/docentes`, `/mis-juegos` | — | Pendiente |
| 3.11 | CU-25 | Parametrizar Cuestionario del PI | RF-23 | Nuevo | `pi_form_templates`, `pi_form_fields` | — | — | V9 | Pendiente |
| 3.12 | CU-26 | Cargar Sesión Áulica | RF-24 | Existe con cambios | `game_sessions`, `session_field_answers` | `POST /docentes/me/sesiones-juego` (agrega `Idempotency-Key` para la APK) | `/mis-sesiones` | V9 | Pendiente |
| 3.13 | CU-27 | Ver Mis Sesiones | RF-24 | Existe con cambios | `game_sessions`, `session_field_answers` | `GET /docentes/me/sesiones-juego[/{sesion_id}]` | `/mis-sesiones` | — | Pendiente |
| 3.14 | CU-28 | Ver Dashboard y Reportes del PI | RF-25 | Existe con cambios | `game_sessions`, `physical_loans`, `session_field_answers` | `GET …/reportes/uso*` y `GET …/dashboard` (se unifican) | `/institucion/dashboard`, `/institucion/reportes` | — | Pendiente |
| 3.15 | CU-29 | Exportar Reporte del PI | RF-25 | Existe con cambios | Igual que CU-28 | `GET …/reportes/uso/exportar`, `GET …/dashboard/exportar` (se unifican) | Igual que CU-28 | — | Pendiente |

### Bloque 4 — Backoffice (Módulo C)

| Orden | CU | Nombre | RF | Estado vs v1 | Tablas v2 | Rutas v1 que se reutilizan o reemplazan | Pantalla v1 | Decisiones | Avance |
|---|---|---|---|---|---|---|---|---|---|
| 4.1 | CU-30 | Gestionar Catálogo, Editoriales y Descuentos | RF-26 | Existe con cambios | `products`, `product_levels`, `product_subjects`, `product_soft_skills`, `editorial_partners`, `soft_skills`, `subjects`, `educational_levels`, `ludoteca_packages`, `ludoteca_package_items` | `/admin/products*` (sin `/demo`) | `/admin/productos` | — | Pendiente |
| 4.2 | CU-31 | Compras Mayoristas e Inventario Segregado | RF-27 | Nuevo | `supplier_purchases`, `supplier_purchase_items`, `physical_copies`, `products.retail_stock` | — | — | V4 | Pendiente |
| 4.3 | CU-33 | Emitir Presupuesto Formal B2B (PDF) | RF-16 | Nuevo | `b2b_quotes`, `b2b_quote_items` | — | — | V1 | Pendiente |
| 4.4 | CU-34 | Suscripciones, Tickets y Acta de Recupero | RF-17/18/19 | Nuevo | `subscriptions`, `subscription_payments`, `physical_copies`, `service_tickets`, `retrieval_items` | — | — | V1, V3, V4, V5 | Pendiente |
| 4.5 | CU-32 | Órdenes B2C y Despachos | RF-28 | Nuevo | `orders`, `order_items` | — | — | V1 | Pendiente |
| 4.6 | CU-35 | Moderar Reseñas | RF-13 | Nuevo | `reviews` | — | — | V6, V7 | Pendiente |
| 4.7 | CU-36 | Métricas Comerciales Internas | RF-29 | Nuevo | `orders`, `order_items`, `supplier_purchase_items`, `subscriptions`, `b2b_quotes`, `physical_copies` | — | `/admin` (panel actual) | V3, V4 | Pendiente |

### Bloque 2 — B2C (Módulo A, Tienda)

| Orden | CU | Nombre | RF | Estado vs v1 | Tablas v2 | Rutas v1 que se reutilizan o reemplazan | Pantalla v1 | Decisiones | Avance |
|---|---|---|---|---|---|---|---|---|---|
| 2.1 | CU-07 | Explorar y Filtrar Catálogo | RF-04/05 | Existe con cambios | `products`, `product_levels`, `product_subjects`, `product_soft_skills`, `reviews`, `editorial_partners` | `GET /catalogo/juegos[/{juego_id}]` (sin demos) | `/catalogo`, `/catalogo/juego` | V7 | Pendiente |
| 2.2 | CU-08 | Explorar Editoriales Aliadas | RF-06 | Existe con cambios | `editorial_partners`, `products` | `GET /editorial-partners[/{id}]` (se retira `/click`) | `/editoriales` | — | Pendiente |
| 2.3 | CU-09 | Gestionar Favoritos | RF-11 | Existe con cambios | `favorites` | `/favorites` (sin recursos) | `/cuenta/favoritos` | — | Pendiente |
| 2.4 | CU-10 | Agregar al Carrito (desc. por volumen) | RF-08 | Existe con cambios | `carts`, `cart_items`, `products` | `/carrito`, `/carrito/lineas/{juego_id}` (sin `contexto` institucional) | `/carrito` | — | Pendiente |
| 2.5 | CU-11 | Calcular Costo de Envío | RF-09 | Existe con cambios | `products` (peso y medidas) | `POST /shipping/calculate` | `/carrito`, `/checkout` | — | Pendiente |
| 2.6 | CU-12 | Finalizar Compra B2C | RF-09 | Existe con cambios | `orders`, `order_items`, `products.retail_stock` | `POST /checkout`, `POST /webhooks/mercadopago` | `/checkout`, `/checkout/resultado` | V1 | Pendiente |
| 2.7 | CU-13 | Ver Historial de Compras | RF-10 | Existe con cambios | `orders`, `order_items` | `GET /pedidos[/{pedido_id}]` | `/cuenta/pedidos` | — | Pendiente |
| 2.8 | CU-14 | Seguir Pedido Logístico | RF-10 | Existe con cambios | `orders` (+ `order_tracking_events` de v1) | `GET /pedidos/{pedido_id}/tracking` | `/cuenta/pedidos` | — | Pendiente |
| 2.9 | CU-15 | Publicar Reseña Verificada | RF-12 | Nuevo | `reviews` | — | — | V6 | Pendiente |

### Bloque 1 — Identidad

| Orden | CU | Nombre | RF | Estado vs v1 | Tablas v2 | Rutas v1 que se reutilizan o reemplazan | Pantalla v1 | Decisiones | Avance |
|---|---|---|---|---|---|---|---|---|---|
| 1.1 | CU-01 | Registrar Usuario | RF-01 | Existe con cambios | `users`, `auth_tokens`, `carts`, `cart_items`, `audit_logs` | `POST /auth/registro`, `POST /auth/verificacion` | `/registro`, `/verificar` | V8 | Pendiente |
| 1.2 | CU-02 | Iniciar Sesión | RF-01/03 | Existe con cambios | `users`, `institution_members`, `carts` (+ `sessions` y `login_attempts` de v1) | `POST /auth/sesion` | `/login` | — | Pendiente |
| 1.3 | CU-03 | Cerrar Sesión | RF-01 | Existe con cambios | `sessions` (v1) | `DELETE /auth/sesion` | Cabecera | — | Pendiente |
| 1.4 | CU-04 | Recuperar Contraseña | RF-01 | Existe con cambios | `auth_tokens`, `users` | `POST /auth/recuperacion`, `POST /auth/recuperacion/restablecer` | `/recuperar`, `/restablecer` | — | Pendiente |
| 1.5 | CU-05 | Actualizar Perfil Pedagógico | RF-02 | Existe con cambios | `teacher_profiles`, `teacher_profile_levels`, `teacher_profile_subjects`, `educational_levels`, `subjects` | `GET/PUT /me`, `GET /levels`, `GET /subjects` | `/cuenta` | — | Pendiente |
| 1.6 | CU-06 | Cambiar Correo Electrónico | RF-01 | Existe con cambios | `auth_tokens` (`email_change`), `users` | `POST /me/cambio-correo`, `POST /auth/cambio-correo/confirmar` | `/cuenta`, `/confirmar-correo` | — | Pendiente |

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

Decisión: primero se **ocultan** y al final se **borran**, dejando una etiqueta en git, por ejemplo `v1-final`, para poder recuperarlas.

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
| V1 | Vencimiento automático de órdenes (transferencia a 48 h hábiles, Mercado Pago a 24 h) y de cotizaciones; el paso a `past_due` sigue siendo manual | 12, 18, 32, 33, 34 |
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

---

## 6. Cómo se mantiene esta matriz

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
