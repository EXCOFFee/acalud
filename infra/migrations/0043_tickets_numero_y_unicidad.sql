-- ════════════════════════════════════════════════════════════════════════════
--  0043 · Número de ticket y un solo ticket físico activo por ejemplar    (v2: CU-19; RN-19.3)
-- ════════════════════════════════════════════════════════════════════════════
-- Verificado en producción (solo lectura, 2026-12-05): 0 tickets.
--
--   · ticket_number: CU-19 confirma "¡Solicitud #N registrada!". Los id son uuid; igual que
--     quote_number (0037) y purchase_number (0040), la base asigna un número legible y creciente.
--   · RN-19.3: no puede haber más de un ticket ACTIVO de mantenimiento o reposición sobre el mismo
--     ejemplar. El índice único parcial es la última barrera ante dos envíos simultáneos (A4); el
--     caso de uso lo controla antes con el ejemplar bloqueado.

ALTER TABLE service_tickets ADD COLUMN ticket_number bigint GENERATED ALWAYS AS IDENTITY;
ALTER TABLE service_tickets ADD CONSTRAINT uq_service_tickets_number UNIQUE (ticket_number);

CREATE UNIQUE INDEX uq_service_tickets_copy_active ON service_tickets (physical_copy_id)
  WHERE ticket_type IN ('maintenance', 'replacement') AND status IN ('open', 'scheduled', 'in_progress');
