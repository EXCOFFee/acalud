-- ════════════════════════════════════════════════════════════════════════════
--  0028 · Flota en comodato: ejemplares, préstamos, tickets y acta de recupero
--         (v2: CU-19, 20, 22, 23, 24, 31, 34; RN-03, RN-04, RN-11, RN-19.1; decisiones V3, V4, V5)
-- ════════════════════════════════════════════════════════════════════════════
-- Fase 2 v2, estrategia aditiva (ver 0022). Tablas y triggers del esquema v2 con:
--   · id uuid; índices en todas las FK; updated_at de tickets por trigger.
--   · "miembro" = institutional_teachers (ver 0027).
--   · V4: location_status suma 'lost' (perdido en el acta, CU-34 A5) y 'transferred_to_retail'
--     (pasado al stock B2C, CU-31 A5). Ambos sin suscripción y con condition_status 'retired'
--     (los dos CU lo marcan así: "baja patrimonial").
--   · V5: service_tickets.is_over_quota marca la jornada pedida fuera de cupo (CU-19 A5), en vez
--     de depender de un texto en description.
--   · V3: el control de cierre (RN-03/RN-11) también se aplica al pasar a 'cancelled'.
--   · Los RAISE usan ERRCODE check_violation para que la API los traduzca a 422.

CREATE TABLE physical_copies (
  id                        uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id                uuid        NOT NULL REFERENCES products(id)                ON DELETE RESTRICT,
  supplier_purchase_item_id uuid        REFERENCES supplier_purchase_items(id)          ON DELETE SET NULL,
  asset_code                varchar(60) NOT NULL UNIQUE,
  current_subscription_id   uuid        REFERENCES subscriptions(id)                    ON DELETE RESTRICT,
  condition_status          varchar(20) NOT NULL DEFAULT 'intact'
                            CHECK (condition_status IN ('intact', 'incomplete', 'damaged', 'retired')),
  location_status           varchar(25) NOT NULL DEFAULT 'warehouse'
                            CHECK (location_status IN ('warehouse', 'assigned_to_school', 'on_loan',
                                                       'in_maintenance', 'pending_retrieval',
                                                       'lost', 'transferred_to_retail')),
  acquired_at               date        NOT NULL DEFAULT CURRENT_DATE,
  -- RN-34.1: solo los ejemplares en la escuela (o en camino de vuelta) tienen suscripción.
  CONSTRAINT ck_copy_location_subscription CHECK (
    (location_status IN ('warehouse', 'in_maintenance', 'lost', 'transferred_to_retail')
       AND current_subscription_id IS NULL)
    OR (location_status IN ('assigned_to_school', 'on_loan', 'pending_retrieval')
       AND current_subscription_id IS NOT NULL)),
  -- V4: perdido o pasado a la tienda = baja definitiva de la flota.
  CONSTRAINT ck_copy_baja_retirada CHECK (
    location_status NOT IN ('lost', 'transferred_to_retail') OR condition_status = 'retired')
);
COMMENT ON TABLE physical_copies IS
  'Ejemplares físicos serializados propiedad de Acalud cedidos en comodato bajo suscripción B2B (RN-03).';
CREATE INDEX idx_physical_copies_subscription ON physical_copies (current_subscription_id, location_status);
CREATE INDEX idx_physical_copies_product ON physical_copies (product_id, location_status);
CREATE INDEX idx_physical_copies_purchase_item ON physical_copies (supplier_purchase_item_id);

CREATE TABLE physical_loans (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id      uuid        NOT NULL REFERENCES subscriptions(id)          ON DELETE RESTRICT,
  physical_copy_id     uuid        NOT NULL REFERENCES physical_copies(id)        ON DELETE RESTRICT,
  teacher_member_id    uuid        NOT NULL REFERENCES institutional_teachers(id) ON DELETE RESTRICT,
  handled_by_member_id uuid        NOT NULL REFERENCES institutional_teachers(id) ON DELETE RESTRICT,
  course_group         varchar(80) NOT NULL,
  loaned_at            timestamptz NOT NULL DEFAULT now(),
  returned_at          timestamptz,
  return_condition     varchar(20) CHECK (return_condition IN ('intact', 'incomplete', 'damaged')),
  return_notes         text,
  CONSTRAINT ck_loan_return_dates CHECK (returned_at IS NULL OR returned_at >= loaned_at),
  CONSTRAINT ck_loan_return_condition CHECK (
    (returned_at IS NULL AND return_condition IS NULL)
    OR (returned_at IS NOT NULL AND return_condition IS NOT NULL))
);
-- RN-23.1: un solo préstamo abierto por ejemplar.
CREATE UNIQUE INDEX uq_physical_loans_active_copy ON physical_loans (physical_copy_id) WHERE returned_at IS NULL;
CREATE INDEX idx_physical_loans_subscription ON physical_loans (subscription_id, loaned_at DESC);
CREATE INDEX idx_physical_loans_copy ON physical_loans (physical_copy_id);
CREATE INDEX idx_physical_loans_teacher ON physical_loans (teacher_member_id, loaned_at DESC);
CREATE INDEX idx_physical_loans_handled_by ON physical_loans (handled_by_member_id);

CREATE TABLE service_tickets (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id      uuid        NOT NULL REFERENCES subscriptions(id)   ON DELETE RESTRICT,
  created_by_member_id uuid        REFERENCES institutional_teachers(id)  ON DELETE SET NULL,
  physical_copy_id     uuid        REFERENCES physical_copies(id)         ON DELETE SET NULL,
  ticket_type          varchar(25) NOT NULL
                       CHECK (ticket_type IN ('maintenance', 'replacement', 'special_workshop', 'retrieval')),
  status               varchar(20) NOT NULL DEFAULT 'open'
                       CHECK (status IN ('open', 'scheduled', 'in_progress', 'resolved', 'closed')),
  description          text        NOT NULL,
  scheduled_date       date,
  resolution_notes     text,
  is_over_quota        boolean     NOT NULL DEFAULT false,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  -- RN-19.1: mantenimiento y reposición siempre sobre un ejemplar concreto.
  CONSTRAINT ck_ticket_copy_required CHECK (
    ticket_type NOT IN ('maintenance', 'replacement') OR physical_copy_id IS NOT NULL),
  -- V5: "fuera de cupo" solo aplica a jornadas especiales.
  CONSTRAINT ck_ticket_over_quota_workshop CHECK (NOT is_over_quota OR ticket_type = 'special_workshop')
);
CREATE INDEX idx_service_tickets_sub_status ON service_tickets (subscription_id, status);
CREATE INDEX idx_service_tickets_created_by ON service_tickets (created_by_member_id);
CREATE INDEX idx_service_tickets_copy ON service_tickets (physical_copy_id);

CREATE TABLE retrieval_items (
  id                        uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  service_ticket_id         uuid          NOT NULL REFERENCES service_tickets(id) ON DELETE CASCADE,
  physical_copy_id          uuid          NOT NULL REFERENCES physical_copies(id) ON DELETE RESTRICT,
  received_condition        varchar(20)   CHECK (received_condition IN ('intact', 'incomplete', 'damaged', 'missing')),
  replacement_charge_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (replacement_charge_amount >= 0),
  notes                     text,
  verified_at               timestamptz,
  CONSTRAINT uq_retrieval_ticket_copy UNIQUE (service_ticket_id, physical_copy_id),
  CONSTRAINT ck_retrieval_verified_condition CHECK (
    (verified_at IS NULL AND received_condition IS NULL)
    OR (verified_at IS NOT NULL AND received_condition IS NOT NULL))
);
COMMENT ON TABLE retrieval_items IS
  'Acta de recupero ejemplar por ejemplar al cancelar una suscripción B2B (RN-03 / RN-11).';
CREATE INDEX idx_retrieval_items_copy ON retrieval_items (physical_copy_id);

CREATE TRIGGER trg_service_tickets_updated BEFORE UPDATE ON service_tickets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE physical_copies ENABLE ROW LEVEL SECURITY;
ALTER TABLE physical_loans  ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE retrieval_items ENABLE ROW LEVEL SECURITY;

-- RN-04: no se presta un ejemplar ajeno a la suscripción, fuera de estantería, dañado o retirado.
CREATE FUNCTION fn_validate_copy_before_loan() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_copy record;
BEGIN
  SELECT current_subscription_id, location_status, condition_status
    INTO v_copy
    FROM physical_copies
   WHERE id = NEW.physical_copy_id
     FOR UPDATE;

  IF v_copy.current_subscription_id IS DISTINCT FROM NEW.subscription_id THEN
    RAISE EXCEPTION 'RN-04: El ejemplar % no pertenece a la suscripción %.', NEW.physical_copy_id, NEW.subscription_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF v_copy.location_status <> 'assigned_to_school' THEN
    RAISE EXCEPTION 'RN-04: El ejemplar % no está disponible en estantería (estado actual: %).', NEW.physical_copy_id, v_copy.location_status
      USING ERRCODE = 'check_violation';
  END IF;
  IF v_copy.condition_status IN ('damaged', 'retired') THEN
    RAISE EXCEPTION 'RN-04: No se puede prestar un ejemplar en estado %.', v_copy.condition_status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_physical_loans_validate_copy BEFORE INSERT ON physical_loans
  FOR EACH ROW EXECUTE FUNCTION fn_validate_copy_before_loan();

-- RN-03 / RN-11 (+ V3): no se cierra ni se cancela una suscripción con ejemplares vinculados
-- o con el acta de recupero sin conciliar.
CREATE FUNCTION fn_validate_subscription_close() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_assigned_copies integer;
  v_pending_items   integer;
BEGIN
  IF NEW.status IN ('closed', 'cancelled') AND OLD.status IS DISTINCT FROM NEW.status THEN
    SELECT count(*) INTO v_assigned_copies FROM physical_copies WHERE current_subscription_id = NEW.id;
    IF v_assigned_copies > 0 THEN
      RAISE EXCEPTION 'RN-03: No se puede cerrar la suscripción %; aún tiene % ejemplar(es) asignado(s).', NEW.id, v_assigned_copies
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT count(*) INTO v_pending_items
      FROM retrieval_items ri
      JOIN service_tickets st ON st.id = ri.service_ticket_id
     WHERE st.subscription_id = NEW.id
       AND st.ticket_type = 'retrieval'
       AND ri.verified_at IS NULL;
    IF v_pending_items > 0 THEN
      RAISE EXCEPTION 'RN-11: Existen % ítem(s) pendientes de verificación en el acta de recupero.', v_pending_items
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_subscriptions_validate_close BEFORE UPDATE ON subscriptions
  FOR EACH ROW EXECUTE FUNCTION fn_validate_subscription_close();
