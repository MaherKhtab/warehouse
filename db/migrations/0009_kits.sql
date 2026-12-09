-- 0009: تجميع وتفكيك الأطقم كعملية مركّبة ذرية عبر دفتر القيد المزدوج.
--   stock_operations : رأس العملية (للإلحاق فقط) — كل حركات العملية تشير إليه بـ operation_id.
--   موقع افتراضي "production" : المكونات تدخله والطقم يخرج منه (والعكس في التفكيك)،
--   فيبقى مجموع رصيد كل نسخة عبر كل المواقع = صفر.

-- ── الموقع الافتراضي للتجميع ──
ALTER TABLE stock_locations DROP CONSTRAINT stock_locations_kind_check;
ALTER TABLE stock_locations ADD CONSTRAINT stock_locations_kind_check CHECK (kind IN (
  'warehouse', 'zone', 'shelf', 'bin',
  'supplier', 'customer', 'adjustment', 'transit', 'production'
));
ALTER TABLE stock_locations DROP COLUMN is_virtual;
ALTER TABLE stock_locations ADD COLUMN is_virtual boolean
  GENERATED ALWAYS AS (kind IN ('supplier', 'customer', 'adjustment', 'transit', 'production')) STORED;

-- ── رأس العملية ──
CREATE TABLE stock_operations (
  tenant_id          uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  id                 uuid NOT NULL DEFAULT gen_random_uuid(),
  kind               text NOT NULL CHECK (kind IN ('assembly', 'disassembly')),
  kit_variant_id     uuid NOT NULL,
  quantity           numeric(18, 4) NOT NULL CHECK (quantity > 0),
  source_location_id uuid NOT NULL,
  target_location_id uuid NOT NULL,
  reference          text,
  note               text,
  idempotency_key    text,
  actor              text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, kit_variant_id)     REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, source_location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, target_location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT stock_operations_idempotency_uk UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX stock_operations_kit_idx ON stock_operations (tenant_id, kit_variant_id, created_at DESC);

CREATE TRIGGER stock_operations_immutable
  BEFORE UPDATE OR DELETE ON stock_operations
  FOR EACH ROW EXECUTE FUNCTION app.forbid_ledger_mutation();
CREATE TRIGGER stock_operations_no_truncate
  BEFORE TRUNCATE ON stock_operations
  FOR EACH STATEMENT EXECUTE FUNCTION app.forbid_ledger_mutation();

ALTER TABLE stock_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_operations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON stock_operations
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

-- ── ربط الحركات بالعملية ──
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_movement_type_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_movement_type_check CHECK (movement_type IN (
  'receipt', 'issue', 'transfer', 'adjustment', 'count', 'return_in', 'return_out', 'reversal',
  'assembly', 'disassembly'
));
ALTER TABLE stock_movements ADD COLUMN operation_id uuid;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_operation_fk
  FOREIGN KEY (tenant_id, operation_id) REFERENCES stock_operations (tenant_id, id) ON DELETE RESTRICT;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_operation_link
  CHECK ((movement_type IN ('assembly', 'disassembly')) = (operation_id IS NOT NULL));
CREATE INDEX stock_movements_operation_idx ON stock_movements (tenant_id, operation_id) WHERE operation_id IS NOT NULL;

-- ── التحقق قبل إدراج حركة: + منع عكس ساق واحدة من عملية مركّبة ──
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
    IF FOUND AND v_orig.operation_id IS NOT NULL THEN
      RAISE EXCEPTION 'movement belongs to a kit operation; reverse the whole operation instead' USING ERRCODE = 'W0012';
    END IF;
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

  NEW.recorded_at := now();
  RETURN NEW;
END
$$;

-- ── قواعد مكونات الطقم ──
CREATE OR REPLACE FUNCTION app.check_kit_component() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_kit_is_kit   boolean;
  v_comp_is_kit  boolean;
  v_comp_frac    boolean;
BEGIN
  SELECT t.is_kit INTO v_kit_is_kit
    FROM product_variants v JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
   WHERE v.tenant_id = NEW.tenant_id AND v.id = NEW.kit_variant_id;
  IF NOT coalesce(v_kit_is_kit, false) THEN
    RAISE EXCEPTION 'variant is not a kit' USING ERRCODE = 'W0013';
  END IF;
  SELECT t.is_kit, t.allow_fractional INTO v_comp_is_kit, v_comp_frac
    FROM product_variants v JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
   WHERE v.tenant_id = NEW.tenant_id AND v.id = NEW.component_variant_id;
  IF v_comp_is_kit THEN
    RAISE EXCEPTION 'nested kits are not supported' USING ERRCODE = 'W0013';
  END IF;
  IF NOT coalesce(v_comp_frac, false) AND NEW.quantity <> trunc(NEW.quantity) THEN
    RAISE EXCEPTION 'fractional component quantity not allowed for this product' USING ERRCODE = 'W0002';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER kit_components_check
  BEFORE INSERT OR UPDATE ON kit_components
  FOR EACH ROW EXECUTE FUNCTION app.check_kit_component();

-- ── العملية المركّبة الذرية ──
-- الطريق الوحيد لإنشاء عملية تجميع/تفكيك: دور التطبيق لا يملك INSERT على stock_operations،
-- وحركات assembly/disassembly تشترط operation_id، فلا يمكن تجاوز نسب المكونات يدوياً.
-- SECURITY DEFINER مع FORCE RLS: تعمل بسياق المتجر الموثّق (app.enter_tenant) ولا ترى غيره.
-- كل الحركات تُدرج عبر الدفتر نفسه (triggers القيد المزدوج تحدّث الأرصدة وتمنع السالب).
CREATE OR REPLACE FUNCTION app.run_kit_operation(
  p_kind            text,
  p_kit_variant_id  uuid,
  p_quantity        numeric,
  p_source_location uuid,
  p_target_location uuid,
  p_reference       text DEFAULT NULL,
  p_note            text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_actor           text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_op     uuid;
  v_prod   uuid;
  v_short  text;
  r        record;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'tenant context is not set' USING ERRCODE = 'W0005';
  END IF;
  IF p_kind NOT IN ('assembly', 'disassembly') OR p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'invalid kit operation' USING ERRCODE = '22023';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_op FROM stock_operations WHERE tenant_id = v_tenant AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_op; -- إعادة إرسال: لا أثر جديد
    END IF;
  END IF;

  PERFORM 1
     FROM product_variants v JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
    WHERE v.tenant_id = v_tenant AND v.id = p_kit_variant_id
      AND t.is_kit AND NOT t.track_serial AND NOT t.track_lot;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'variant is not an assemblable kit' USING ERRCODE = 'W0013';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM kit_components WHERE tenant_id = v_tenant AND kit_variant_id = p_kit_variant_id) THEN
    RAISE EXCEPTION 'kit has no components' USING ERRCODE = 'W0013';
  END IF;
  IF EXISTS (
    SELECT 1 FROM kit_components kc
      JOIN product_variants v ON v.tenant_id = kc.tenant_id AND v.id = kc.component_variant_id
      JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
     WHERE kc.tenant_id = v_tenant AND kc.kit_variant_id = p_kit_variant_id AND (t.track_serial OR t.track_lot)
  ) THEN
    RAISE EXCEPTION 'serial or lot tracked components are not supported in assembly yet' USING ERRCODE = 'W0013';
  END IF;

  -- فحص مسبق لكل النواقص لرسالة واضحة (والـ trigger يبقى الضامن ضد السباق).
  IF p_kind = 'assembly' THEN
    SELECT string_agg(format('%s (need %s, have %s)', v.sku, kc.quantity * p_quantity, coalesce(s.quantity, 0)), ', ' ORDER BY v.sku)
      INTO v_short
      FROM kit_components kc
      JOIN product_variants v ON v.tenant_id = kc.tenant_id AND v.id = kc.component_variant_id
      LEFT JOIN stock_items s ON s.tenant_id = kc.tenant_id AND s.variant_id = kc.component_variant_id
                             AND s.location_id = p_source_location AND s.lot_code IS NULL AND s.serial_number IS NULL
     WHERE kc.tenant_id = v_tenant AND kc.kit_variant_id = p_kit_variant_id
       AND coalesce(s.quantity, 0) < kc.quantity * p_quantity;
  ELSE
    SELECT format('%s (need %s, have %s)', v.sku, p_quantity, coalesce(s.quantity, 0))
      INTO v_short
      FROM product_variants v
      LEFT JOIN stock_items s ON s.tenant_id = v.tenant_id AND s.variant_id = v.id
                             AND s.location_id = p_source_location AND s.lot_code IS NULL AND s.serial_number IS NULL
     WHERE v.tenant_id = v_tenant AND v.id = p_kit_variant_id AND coalesce(s.quantity, 0) < p_quantity;
  END IF;
  IF v_short IS NOT NULL THEN
    RAISE EXCEPTION 'insufficient stock: %', v_short USING ERRCODE = 'W0001';
  END IF;

  -- موقع التجميع الافتراضي (يُنشأ عند أول استخدام للمتاجر القديمة)
  SELECT id INTO v_prod FROM stock_locations WHERE tenant_id = v_tenant AND kind = 'production' ORDER BY created_at LIMIT 1;
  IF v_prod IS NULL THEN
    INSERT INTO stock_locations (tenant_id, code, name, kind)
    VALUES (v_tenant, 'PRODUCTION', 'التجميع والتفكيك', 'production')
    RETURNING id INTO v_prod;
  END IF;

  INSERT INTO stock_operations (tenant_id, kind, kit_variant_id, quantity, source_location_id, target_location_id,
                                reference, note, idempotency_key, actor)
  VALUES (v_tenant, p_kind, p_kit_variant_id, p_quantity, p_source_location, p_target_location,
          p_reference, p_note, p_idempotency_key, p_actor)
  RETURNING id INTO v_op;

  IF p_kind = 'assembly' THEN
    FOR r IN SELECT component_variant_id, quantity FROM kit_components
              WHERE tenant_id = v_tenant AND kit_variant_id = p_kit_variant_id ORDER BY component_variant_id
    LOOP
      INSERT INTO stock_movements (tenant_id, movement_type, variant_id, from_location_id, to_location_id, quantity,
                                   reference, note, actor, operation_id)
      VALUES (v_tenant, 'assembly', r.component_variant_id, p_source_location, v_prod, r.quantity * p_quantity,
              p_reference, p_note, p_actor, v_op);
    END LOOP;
    INSERT INTO stock_movements (tenant_id, movement_type, variant_id, from_location_id, to_location_id, quantity,
                                 reference, note, actor, operation_id)
    VALUES (v_tenant, 'assembly', p_kit_variant_id, v_prod, p_target_location, p_quantity,
            p_reference, p_note, p_actor, v_op);
  ELSE
    INSERT INTO stock_movements (tenant_id, movement_type, variant_id, from_location_id, to_location_id, quantity,
                                 reference, note, actor, operation_id)
    VALUES (v_tenant, 'disassembly', p_kit_variant_id, p_source_location, v_prod, p_quantity,
            p_reference, p_note, p_actor, v_op);
    FOR r IN SELECT component_variant_id, quantity FROM kit_components
              WHERE tenant_id = v_tenant AND kit_variant_id = p_kit_variant_id ORDER BY component_variant_id
    LOOP
      INSERT INTO stock_movements (tenant_id, movement_type, variant_id, from_location_id, to_location_id, quantity,
                                   reference, note, actor, operation_id)
      VALUES (v_tenant, 'disassembly', r.component_variant_id, v_prod, p_target_location, r.quantity * p_quantity,
              p_reference, p_note, p_actor, v_op);
    END LOOP;
  END IF;
  RETURN v_op;
END
$$;

-- ── المتاجر الجديدة تحصل على موقع التجميع مع مواقعها الافتراضية ──
CREATE OR REPLACE FUNCTION app.create_tenant(
  p_slug           text,
  p_name           text,
  p_sectors        text[],
  p_primary_sector text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_id    uuid := gen_random_uuid();
  v_owner text := app.current_user_id();
BEGIN
  PERFORM set_config('app.current_tenant_id', v_id::text, true);
  INSERT INTO tenants (id, slug, name, sectors, primary_sector)
  VALUES (v_id, p_slug, p_name, p_sectors, coalesce(p_primary_sector, p_sectors[1]));
  INSERT INTO stock_locations (tenant_id, code, name, kind) VALUES
    (v_id, 'SUPPLIER',   'الموردون',         'supplier'),
    (v_id, 'CUSTOMER',   'العملاء',          'customer'),
    (v_id, 'ADJUST',     'تسويات الجرد',     'adjustment'),
    (v_id, 'TRANSIT',    'بضاعة في الطريق',  'transit'),
    (v_id, 'PRODUCTION', 'التجميع والتفكيك', 'production');
  IF v_owner IS NOT NULL THEN
    INSERT INTO memberships (tenant_id, user_id, role) VALUES (v_id, v_owner, 'owner');
  END IF;
  RETURN v_id;
END
$$;

-- ── الصلاحيات ──
REVOKE EXECUTE ON FUNCTION app.check_kit_component() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION app.run_kit_operation(text, uuid, numeric, uuid, uuid, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.run_kit_operation(text, uuid, numeric, uuid, uuid, text, text, text, text) TO warehouse_app;
GRANT SELECT ON stock_operations TO warehouse_app; -- الإنشاء عبر app.run_kit_operation فقط
