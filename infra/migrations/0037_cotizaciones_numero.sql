-- ════════════════════════════════════════════════════════════════════════════
--  0037 · Número correlativo de cotización                         (v2: CU-17 paso 11, A5; CU-33)
-- ════════════════════════════════════════════════════════════════════════════
-- CU-17 muestra "¡Solicitud de cotización #N enviada!" y A5 cita "solicitud en curso #X". En el
-- esquema v2 el id es BIGINT y sirve como número; acá los id son uuid (decisión de la Fase 2),
-- así que hace falta un número legible aparte. IDENTITY: lo asigna la base, único y creciente
-- aun con dos altas simultáneas, y nadie puede escribirlo a mano. Puede tener huecos (si una
-- transacción se revierte, ese número no se reutiliza): es un identificador, no un conteo.

ALTER TABLE b2b_quotes ADD COLUMN quote_number bigint GENERATED ALWAYS AS IDENTITY;
ALTER TABLE b2b_quotes ADD CONSTRAINT uq_b2b_quotes_number UNIQUE (quote_number);
