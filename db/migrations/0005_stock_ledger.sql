-- 0005: دفتر المخزون بالقيد المزدوج.
--   stock_movements : سجل إلحاقي فقط (append-only). كل حركة = من موقع → إلى موقع بكمية موجبة.
--   stock_items     : البطاقة الفيزيائية (رصيد نسخة × موقع × تشغيلة × تسلسلي).
--                     لا تتغير إلا بواسطة trigger الحركة داخل نفس المعاملة.
-- النتيجة: لكل نسخة، مجموع الأرصدة عبر كل المواقع (فيزيائية + افتراضية) = صفر دائماً.

CREATE TABLE stock_items (
  tenant_id        uuid NOT NULL,
  id               uuid NOT NULL DEFAULT gen_random_uuid(),
  variant_id       uuid NOT NULL,
  location_id      uuid NOT NULL,
  lot_code         text,
  serial_number    text,
  expires_on       date,
  quantity         numeric(18, 4) NOT NULL DEFAULT 0,
  last_movement_id uuid,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, variant_id)  REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT stock_items_position_uk
    UNIQUE NULLS NOT DISTINCT (tenant_id, variant_id, location_id, lot_code, serial_number),
  -- القطعة التسلسلية لا تتجاوز 1 في أي موقع (يكشف تكرار الرقم التسلسلي)
  CONSTRAINT stock_items_serial_qty CHECK (serial_number IS NULL OR quantity BETWEEN -1 AND 1)
);

CREATE INDEX stock_items_location_idx ON stock_items (tenant_id, location_id);
CREATE INDEX stock_items_expiry_idx   ON stock_items (tenant_id, expires_on) WHERE expires_on IS NOT NULL;

CREATE TABLE stock_movements (
  tenant_id            uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  id                   uuid NOT NULL DEFAULT gen_random_uuid(),
  movement_type        text NOT NULL CHECK (movement_type IN (
                         'receipt', 'issue', 'transfer', 'adjustment', 'count',
                         'return_in', 'return_out', 'reversal'
                       )),
  variant_id           uuid NOT NULL,
  from_location_id     uuid NOT NULL,
  to_location_id       uuid NOT NULL,
  quantity             numeric(18, 4) NOT NULL CHECK (quantity > 0),
  lot_code             text,
  serial_number        text,
  expires_on           date,
  unit_cost            numeric(14, 4) CHECK (unit_cost IS NULL OR unit_cost >= 0),
  reference            text,
  note                 text,
  reverses_movement_id uuid,
  -- مفتاح منع التكرار لمزامنة الحركات المسجلة دون اتصال (Offline-First)
  idempotency_key      text,
  actor                text,
  occurred_at          timestamptz NOT NULL DEFAULT now(),
  recorded_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, variant_id)           REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, from_location_id)     REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, to_location_id)       REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, reverses_movement_id) REFERENCES stock_movements (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT stock_movements_distinct_locations CHECK (from_location_id <> to_location_id),
  CONSTRAINT stock_movements_idempotency_uk UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT stock_movements_single_reversal UNIQUE (tenant_id, reverses_movement_id),
  CONSTRAINT stock_movements_reversal_link CHECK ((movement_type = 'reversal') = (reverses_movement_id IS NOT NULL))
);

CREATE INDEX stock_movements_variant_time_idx ON stock_movements (tenant_id, variant_id, occurred_at DESC);
CREATE INDEX stock_movements_from_idx         ON stock_movements (tenant_id, from_location_id);
CREATE INDEX stock_movements_to_idx           ON stock_movements (tenant_id, to_location_id);
CREATE INDEX stock_movements_reference_idx    ON stock_movements (tenant_id, reference) WHERE reference IS NOT NULL;

-- ── التحقق قبل الإدراج: سياق المستأجر، أعلام التتبع، الكميات العشرية، اتساق العكس ──
CREATE OR REPLACE FUNCTION app.validate_stock_movement() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_fractional boolean;
  v_serial     boolean;
  v_lot        boolean;
  v_orig       stock_movements%ROWTYPE;
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM app.current_tenant_id() THEN
    RAISE EXCEPTION 'movement tenant does not match current tenant context' USING ERRCODE = 'W0005';
  END IF;

  SELECT t.allow_fractional, t.track_serial, t.track_lot
    INTO v_fractional, v_serial, v_lot
    FROM product_variants v
    JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
   WHERE v.tenant_id = NEW.tenant_id AND v.id = NEW.variant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'variant not found' USING ERRCODE = '23503';
  END IF;

  IF NOT v_fractional AND NEW.quantity <> trunc(NEW.quantity) THEN
    RAISE EXCEPTION 'fractional quantity not allowed for this product' USING ERRCODE = 'W0002';
  END IF;
  IF v_serial THEN
    IF NEW.serial_number IS NULL OR NEW.quantity <> 1 THEN
      RAISE EXCEPTION 'serial-tracked product requires serial_number and quantity = 1' USING ERRCODE = 'W0002';
    END IF;
  ELSIF NEW.serial_number IS NOT NULL THEN
    RAISE EXCEPTION 'product is not serial-tracked' USING ERRCODE = 'W0002';
  END IF;
  IF v_lot AND NEW.lot_code IS NULL THEN
    RAISE EXCEPTION 'lot-tracked product requires lot_code' USING ERRCODE = 'W0002';
  ELSIF NOT v_lot AND NEW.lot_code IS NOT NULL THEN
    RAISE EXCEPTION 'product is not lot-tracked' USING ERRCODE = 'W0002';
  END IF;

  IF NEW.reverses_movement_id IS NOT NULL THEN
    SELECT * INTO v_orig FROM stock_movements
     WHERE tenant_id = NEW.tenant_id AND id = NEW.reverses_movement_id;
    IF NOT FOUND
       OR v_orig.movement_type = 'reversal'
       OR v_orig.variant_id <> NEW.variant_id
       OR v_orig.quantity <> NEW.quantity
       OR v_orig.from_location_id <> NEW.to_location_id
       OR v_orig.to_location_id <> NEW.from_location_id
       OR v_orig.lot_code IS DISTINCT FROM NEW.lot_code
       OR v_orig.serial_number IS DISTINCT FROM NEW.serial_number THEN
      RAISE EXCEPTION 'reversal must mirror the original movement exactly' USING ERRCODE = 'W0002';
    END IF;
  END IF;

  NEW.recorded_at := now();  -- وقت التسجيل من الخادم دائماً
  RETURN NEW;
END
$$;

CREATE TRIGGER stock_movements_validate
  BEFORE INSERT ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION app.validate_stock_movement();

-- ── تطبيق طرف واحد من القيد على البطاقة الفيزيائية ──
CREATE OR REPLACE FUNCTION app.post_stock_delta(m stock_movements, p_location uuid, p_delta numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_qty     numeric;
  v_virtual boolean;
BEGIN
  INSERT INTO stock_items AS s
         (tenant_id, variant_id, location_id, lot_code, serial_number, expires_on, quantity, last_movement_id)
  VALUES (m.tenant_id, m.variant_id, p_location, m.lot_code, m.serial_number, m.expires_on, p_delta, m.id)
  ON CONFLICT ON CONSTRAINT stock_items_position_uk DO UPDATE
     SET quantity         = s.quantity + EXCLUDED.quantity,
         expires_on       = coalesce(EXCLUDED.expires_on, s.expires_on),
         last_movement_id = EXCLUDED.last_movement_id,
         updated_at       = now()
  RETURNING s.quantity INTO v_qty;

  SELECT l.is_virtual INTO v_virtual
    FROM stock_locations l WHERE l.tenant_id = m.tenant_id AND l.id = p_location;

  IF NOT v_virtual AND v_qty < 0 THEN
    RAISE EXCEPTION 'insufficient stock at location % (would become %)', p_location, v_qty
      USING ERRCODE = 'W0001';
  END IF;
END
$$;

-- ── بعد الإدراج: تطبيق الطرفين ذرياً وبترتيب ثابت لتفادي الـ deadlock ──
CREATE OR REPLACE FUNCTION app.apply_stock_movement() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
BEGIN
  PERFORM set_config('app.ledger_apply', 'on', true);
  IF NEW.from_location_id < NEW.to_location_id THEN
    PERFORM app.post_stock_delta(NEW, NEW.from_location_id, -NEW.quantity);
    PERFORM app.post_stock_delta(NEW, NEW.to_location_id, NEW.quantity);
  ELSE
    PERFORM app.post_stock_delta(NEW, NEW.to_location_id, NEW.quantity);
    PERFORM app.post_stock_delta(NEW, NEW.from_location_id, -NEW.quantity);
  END IF;
  PERFORM set_config('app.ledger_apply', 'off', true);
  RETURN NULL;
END
$$;

-- AFTER (وليس BEFORE) حتى لا يُطبَّق القيد عند تخطي صف مكرر عبر ON CONFLICT DO NOTHING.
CREATE TRIGGER stock_movements_apply
  AFTER INSERT ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION app.apply_stock_movement();

-- ── الحماية: الدفتر غير قابل للتعديل أو الحذف؛ التصحيح بحركة عكسية ──
CREATE OR REPLACE FUNCTION app.forbid_ledger_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements is append-only; post a reversal instead' USING ERRCODE = 'W0004';
END
$$;

CREATE TRIGGER stock_movements_immutable
  BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION app.forbid_ledger_mutation();
CREATE TRIGGER stock_movements_no_truncate
  BEFORE TRUNCATE ON stock_movements
  FOR EACH STATEMENT EXECUTE FUNCTION app.forbid_ledger_mutation();

-- ── الحماية: لا تعديل مباشر للأرصدة كرقم نهائي ──
CREATE OR REPLACE FUNCTION app.guard_stock_items() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF coalesce(current_setting('app.ledger_apply', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'stock balances change only through stock_movements' USING ERRCODE = 'W0003';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER stock_items_guard
  BEFORE INSERT OR UPDATE OR DELETE ON stock_items
  FOR EACH ROW EXECUTE FUNCTION app.guard_stock_items();
CREATE TRIGGER stock_items_no_truncate
  BEFORE TRUNCATE ON stock_items
  FOR EACH STATEMENT EXECUTE FUNCTION app.guard_stock_items();

-- ── الجرد: يحسب الفرق تحت قفل الصف ثم يسجله كحركة count مقابل موقع التسويات ──
CREATE OR REPLACE FUNCTION app.record_count(
  p_variant_id      uuid,
  p_location_id     uuid,
  p_counted         numeric,
  p_lot_code        text DEFAULT NULL,
  p_serial_number   text DEFAULT NULL,
  p_reference       text DEFAULT NULL,
  p_actor           text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant  uuid := app.current_tenant_id();
  v_adjust  uuid;
  v_current numeric;
  v_diff    numeric;
  v_id      uuid;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'tenant context is not set' USING ERRCODE = 'W0005';
  END IF;
  IF p_counted IS NULL OR p_counted < 0 THEN
    RAISE EXCEPTION 'counted quantity must be >= 0' USING ERRCODE = '22023';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_id FROM stock_movements
     WHERE tenant_id = v_tenant AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_id;
    END IF;
  END IF;

  SELECT id INTO v_adjust FROM stock_locations
   WHERE tenant_id = v_tenant AND kind = 'adjustment'
   ORDER BY created_at LIMIT 1;
  IF v_adjust IS NULL THEN
    RAISE EXCEPTION 'tenant has no adjustment location' USING ERRCODE = 'W0007';
  END IF;

  SELECT quantity INTO v_current FROM stock_items
   WHERE tenant_id = v_tenant AND variant_id = p_variant_id AND location_id = p_location_id
     AND lot_code IS NOT DISTINCT FROM p_lot_code
     AND serial_number IS NOT DISTINCT FROM p_serial_number
   FOR UPDATE;
  v_current := coalesce(v_current, 0);
  v_diff := p_counted - v_current;
  IF v_diff = 0 THEN
    RETURN NULL;
  END IF;

  INSERT INTO stock_movements (
    tenant_id, movement_type, variant_id, from_location_id, to_location_id, quantity,
    lot_code, serial_number, reference, actor, idempotency_key, note
  ) VALUES (
    v_tenant, 'count', p_variant_id,
    CASE WHEN v_diff > 0 THEN v_adjust ELSE p_location_id END,
    CASE WHEN v_diff > 0 THEN p_location_id ELSE v_adjust END,
    abs(v_diff), p_lot_code, p_serial_number, p_reference, p_actor, p_idempotency_key,
    format('count: system=%s counted=%s', v_current, p_counted)
  ) RETURNING id INTO v_id;
  RETURN v_id;
END
$$;

-- ── تدقيق: أي فرق بين البطاقات ومجموع الحركات (يجب أن يكون فارغاً دائماً) ──
CREATE VIEW stock_ledger_discrepancies WITH (security_invoker = true) AS
WITH positions AS (
  SELECT tenant_id, variant_id, location_id, lot_code, serial_number,
         quantity AS card, 0::numeric AS ledger
    FROM stock_items
  UNION ALL
  SELECT tenant_id, variant_id, from_location_id, lot_code, serial_number, 0, -quantity
    FROM stock_movements
  UNION ALL
  SELECT tenant_id, variant_id, to_location_id, lot_code, serial_number, 0, quantity
    FROM stock_movements
)
SELECT tenant_id, variant_id, location_id, lot_code, serial_number,
       sum(card)   AS card_quantity,
       sum(ledger) AS ledger_quantity
  FROM positions
 GROUP BY tenant_id, variant_id, location_id, lot_code, serial_number
HAVING sum(card) <> sum(ledger);
