-- ════════════════════════════════════════════════════════════════════════════
--  0057 · Reply-To en el outbox de emails                                  (V140)
-- ════════════════════════════════════════════════════════════════════════════
-- Code review de V134–V139: el mail del formulario de contacto (V136) llega a la casilla de Acalud,
-- pero «Responder» le contestaba al remitente de la app. Con `reply_to` el worker manda el email con
-- la cabecera Reply-To del visitante. Nullable: el resto de los emails no la usa.
-- Agregar una columna nullable sin DEFAULT no reescribe la tabla (solo toca el catálogo).
ALTER TABLE outbox_emails ADD COLUMN IF NOT EXISTS reply_to varchar(254);
