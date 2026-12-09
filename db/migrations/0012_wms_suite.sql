-- 0012: منظومة المستودعات الشاملة (Enterprise WMS Suite).
--   1) ميزات لكل متجر (مفعّلة افتراضياً؛ يغيّرها مالك المنصة فقط) + فرضها على جداول المستندات.
--   2) الحجر وسعة المواقع، الحجوزات، أوامر الاستلام، المرتجعات، التحويل بين المستودعات، قوائم التجهيز، الجرد الدوري.
--   3) ربط الحركات بمستنداتها، وحارس قيد يمنع صرف المحجور أو المحجوز لغير طلبه.
--   4) سجل تدقيق للإلحاق فقط تغذّيه المشغّلات.
-- كل الجداول: tenant_id في المفاتيح والمفاتيح الأجنبية المركبة، RLS + FORCE RLS، ودور التطبيق بلا DELETE.

-- ═══════════════ 1) الميزات لكل متجر ═══════════════
CREATE TABLE tenant_features (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  feature    text NOT NULL CHECK (feature ~ '^[a-z_]{2,40}$'),
  enabled    boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, feature)
);
ALTER TABLE tenant_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_features FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON tenant_features FOR SELECT USING (tenant_id = app.current_tenant_id());
DO $$
BEGIN
  -- مالك المنصة (مالك الجداول، غير Superuser في الإنتاج) هو وحده من يفتح ويقفل الميزات
  EXECUTE format('CREATE POLICY tenant_features_admin ON tenant_features FOR ALL USING (current_user = %L) WITH CHECK (current_user = %L)', current_user, current_user);
END
$$;

-- غياب السطر = مفعّلة (المتجر التجريبي يرى كل شيء دون إعداد)
CREATE OR REPLACE FUNCTION app.feature_enabled(p_feature text) RETURNS boolean
LANGUAGE sql STABLE
AS $$
  SELECT coalesce(
    (SELECT enabled FROM tenant_features WHERE tenant_id = app.current_tenant_id() AND feature = p_feature),
    true)
$$;

-- يُربط بجداول المستندات: إنشاء مستند لميزة مقفلة يُرفض في قاعدة البيانات نفسها
CREATE OR REPLACE FUNCTION app.require_feature() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT app.feature_enabled(TG_ARGV[0]) THEN
    RAISE EXCEPTION 'feature % is disabled for this store', TG_ARGV[0] USING ERRCODE = 'W0017';
  END IF;
  RETURN NEW;
END
$$;

-- ═══════════════ 2) الحجر والسعة ═══════════════
ALTER TABLE stock_locations
  ADD COLUMN on_hold     boolean NOT NULL DEFAULT false,
  ADD COLUMN hold_reason text,
  ADD COLUMN capacity    numeric(18, 4) CHECK (capacity IS NULL OR capacity > 0);

-- حجر صنف/دفعة (اختيارياً في موقع واحد) حتى يُرفع
CREATE TABLE stock_holds (
  tenant_id   uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id          uuid NOT NULL DEFAULT gen_random_uuid(),
  variant_id  uuid NOT NULL,
  lot_code    text,
  location_id uuid,
  reason      text NOT NULL CHECK (length(btrim(reason)) > 0),
  created_by  text DEFAULT app.current_user_id(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  released_by text,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX stock_holds_active_idx ON stock_holds (tenant_id, variant_id) WHERE released_at IS NULL;

-- ═══════════════ 3) الحجوزات ═══════════════
CREATE TABLE reservations (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  variant_id uuid NOT NULL,
  quantity   numeric(18, 4) NOT NULL CHECK (quantity > 0),
  order_ref  text NOT NULL CHECK (length(btrim(order_ref)) > 0),
  customer   text,
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'released', 'fulfilled')),
  created_by text DEFAULT app.current_user_id(),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at  timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX reservations_active_idx ON reservations (tenant_id, variant_id) WHERE status = 'active';
CREATE INDEX reservations_order_idx ON reservations (tenant_id, order_ref);

-- الرصيد الصالح للصرف (مواقع فعلية غير محجورة) والمحجوز النشط — أساس "المتاح" (ATP)
CREATE OR REPLACE FUNCTION app.sellable_on_hand(p_variant uuid) RETURNS numeric
LANGUAGE sql STABLE
AS $$
  SELECT coalesce(sum(s.quantity), 0)
    FROM stock_items s
    JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
   WHERE s.tenant_id = app.current_tenant_id() AND s.variant_id = p_variant
     AND NOT l.is_virtual AND NOT l.on_hold
     AND NOT EXISTS (
       SELECT 1 FROM stock_holds h
        WHERE h.tenant_id = s.tenant_id AND h.released_at IS NULL AND h.variant_id = s.variant_id
          AND (h.lot_code IS NULL OR h.lot_code IS NOT DISTINCT FROM s.lot_code)
          AND (h.location_id IS NULL OR h.location_id = s.location_id))
$$;

CREATE OR REPLACE FUNCTION app.reserved_quantity(p_variant uuid, p_except_ref text) RETURNS numeric
LANGUAGE sql STABLE
AS $$
  SELECT coalesce(sum(quantity), 0) FROM reservations
   WHERE tenant_id = app.current_tenant_id() AND variant_id = p_variant AND status = 'active'
     AND order_ref IS DISTINCT FROM p_except_ref
$$;

-- لا يُحجز أكثر من المتاح
CREATE OR REPLACE FUNCTION app.check_reservation() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_available numeric;
BEGIN
  IF NEW.status = 'active' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'active' OR NEW.quantity > OLD.quantity) THEN
    -- المتاح = الصالح للصرف − كل المحجوز النشط (+ حجز هذا السطر نفسه عند تعديله)
    v_available := app.sellable_on_hand(NEW.variant_id) - app.reserved_quantity(NEW.variant_id, NULL);
    IF TG_OP = 'UPDATE' AND OLD.status = 'active' THEN
      v_available := v_available + OLD.quantity;
    END IF;
    IF NEW.quantity > v_available THEN
      RAISE EXCEPTION 'not enough available stock to reserve' USING ERRCODE = 'W0016';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER reservations_check BEFORE INSERT OR UPDATE ON reservations
  FOR EACH ROW EXECUTE FUNCTION app.check_reservation();

-- ═══════════════ 4) المستندات التشغيلية ═══════════════
CREATE TABLE receiving_orders (
  tenant_id   uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id          uuid NOT NULL DEFAULT gen_random_uuid(),
  reference   text NOT NULL CHECK (length(btrim(reference)) > 0),
  supplier    text,
  expected_on date,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  closed_at   timestamptz,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT receiving_orders_ref_uk UNIQUE (tenant_id, reference)
);
CREATE TABLE receiving_lines (
  tenant_id    uuid NOT NULL,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  order_id     uuid NOT NULL,
  variant_id   uuid NOT NULL,
  expected_qty numeric(18, 4) NOT NULL CHECK (expected_qty > 0),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, order_id) REFERENCES receiving_orders (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT receiving_lines_uk UNIQUE (tenant_id, order_id, variant_id)
);

CREATE TABLE rma_orders (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  reference  text NOT NULL CHECK (length(btrim(reference)) > 0),
  customer   text,
  reason     text,
  status     text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at  timestamptz,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT rma_orders_ref_uk UNIQUE (tenant_id, reference)
);
CREATE TABLE rma_lines (
  tenant_id    uuid NOT NULL,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  rma_id       uuid NOT NULL,
  variant_id   uuid NOT NULL,
  quantity     numeric(18, 4) NOT NULL CHECK (quantity > 0),
  lot_code     text,
  serial_number text,
  disposition  text CHECK (disposition IS NULL OR disposition IN ('restock', 'quarantine', 'scrap')),
  location_id  uuid,
  processed_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, rma_id) REFERENCES rma_orders (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE shipments (
  tenant_id      uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id             uuid NOT NULL DEFAULT gen_random_uuid(),
  reference      text NOT NULL CHECK (length(btrim(reference)) > 0),
  to_location_id uuid NOT NULL,
  status         text NOT NULL DEFAULT 'in_transit' CHECK (status IN ('in_transit', 'received')),
  shipped_at     timestamptz NOT NULL DEFAULT now(),
  received_at    timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, to_location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT shipments_ref_uk UNIQUE (tenant_id, reference)
);
CREATE TABLE shipment_lines (
  tenant_id        uuid NOT NULL,
  id               uuid NOT NULL DEFAULT gen_random_uuid(),
  shipment_id      uuid NOT NULL,
  variant_id       uuid NOT NULL,
  from_location_id uuid NOT NULL,
  quantity         numeric(18, 4) NOT NULL CHECK (quantity > 0),
  lot_code         text,
  serial_number    text,
  expires_on       date,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, shipment_id) REFERENCES shipments (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, from_location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE pick_lists (
  tenant_id    uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  reference    text NOT NULL CHECK (length(btrim(reference)) > 0),
  order_ref    text NOT NULL,
  policy       text NOT NULL DEFAULT 'fefo' CHECK (policy IN ('fefo', 'fifo')),
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'picked')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT pick_lists_ref_uk UNIQUE (tenant_id, reference)
);
CREATE TABLE pick_lines (
  tenant_id     uuid NOT NULL,
  id            uuid NOT NULL DEFAULT gen_random_uuid(),
  pick_id       uuid NOT NULL,
  sequence      int NOT NULL,
  variant_id    uuid NOT NULL,
  location_id   uuid NOT NULL,
  lot_code      text,
  serial_number text,
  expires_on    date,
  quantity      numeric(18, 4) NOT NULL CHECK (quantity > 0),
  picked_at     timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, pick_id) REFERENCES pick_lists (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE cycle_counts (
  tenant_id    uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  reference    text NOT NULL CHECK (length(btrim(reference)) > 0),
  location_id  uuid,
  category     text,
  scheduled_on date NOT NULL DEFAULT current_date,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  closed_at    timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT cycle_counts_ref_uk UNIQUE (tenant_id, reference),
  CONSTRAINT cycle_counts_scope CHECK (location_id IS NOT NULL OR category IS NOT NULL)
);
CREATE TABLE cycle_count_lines (
  tenant_id     uuid NOT NULL,
  id            uuid NOT NULL DEFAULT gen_random_uuid(),
  count_id      uuid NOT NULL,
  variant_id    uuid NOT NULL,
  location_id   uuid NOT NULL,
  lot_code      text,
  serial_number text,
  expected      numeric(18, 4) NOT NULL,
  counted       numeric(18, 4) CHECK (counted IS NULL OR counted >= 0),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, count_id) REFERENCES cycle_counts (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT
);

-- ربط كل حركة بمستندها (الدفتر يبقى للإلحاق فقط؛ الأعمدة تُملأ لحظة الإدراج)
ALTER TABLE stock_movements
  ADD COLUMN document_type text CHECK (document_type IS NULL OR document_type IN ('receiving', 'rma', 'shipment', 'pick', 'cycle_count')),
  ADD COLUMN document_id   uuid;
CREATE INDEX stock_movements_document_idx ON stock_movements (tenant_id, document_type, document_id) WHERE document_id IS NOT NULL;

-- ═══════════════ 5) حارس القيد: الحجر والحجز ═══════════════
CREATE OR REPLACE FUNCTION app.guard_holds_and_reservations() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_from_virtual boolean;
  v_from_hold    boolean;
  v_available    numeric;
  v_reserved     numeric;
BEGIN
  -- التسويات والجرد والعكس تصحيحات دفترية، لا صرف
  IF NEW.movement_type IN ('adjustment', 'count', 'reversal') THEN
    RETURN NEW;
  END IF;
  SELECT is_virtual, on_hold INTO v_from_virtual, v_from_hold
    FROM stock_locations WHERE tenant_id = NEW.tenant_id AND id = NEW.from_location_id;
  IF NOT v_from_virtual THEN
    IF v_from_hold THEN
      RAISE EXCEPTION 'location is on hold (quarantine)' USING ERRCODE = 'W0015';
    END IF;
    IF EXISTS (
      SELECT 1 FROM stock_holds h
       WHERE h.tenant_id = NEW.tenant_id AND h.released_at IS NULL AND h.variant_id = NEW.variant_id
         AND (h.lot_code IS NULL OR h.lot_code IS NOT DISTINCT FROM NEW.lot_code)
         AND (h.location_id IS NULL OR h.location_id = NEW.from_location_id)) THEN
      RAISE EXCEPTION 'item or lot is on hold (quarantine)' USING ERRCODE = 'W0015';
    END IF;
  END IF;
  -- الصرف للعميل لا يمس كميات محجوزة لطلبات أخرى (المرجع = رقم الطلب يستهلك حجزه)
  -- نرفض فقط حين تكون الحجوزات هي السبب (الكمية موجودة لكنها محجوزة)؛ نقص الرصيد الفعلي يبلّغ عنه فحص الرصيد كالمعتاد
  IF NEW.movement_type = 'issue' THEN
    v_reserved := app.reserved_quantity(NEW.variant_id, NEW.reference);
    IF v_reserved > 0 THEN
      v_available := app.sellable_on_hand(NEW.variant_id) - v_reserved;
      IF NEW.quantity > v_available AND NEW.quantity <= v_available + v_reserved THEN
        RAISE EXCEPTION 'quantity is reserved for other orders (available %)', v_available USING ERRCODE = 'W0016';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER stock_movements_guard_holds BEFORE INSERT ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION app.guard_holds_and_reservations();

-- ═══════════════ 6) سجل التدقيق (للإلحاق فقط) ═══════════════
CREATE TABLE audit_events (
  tenant_id   uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id          uuid NOT NULL DEFAULT gen_random_uuid(),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor       text,
  entity      text NOT NULL,
  entity_id   uuid,
  action      text NOT NULL CHECK (action IN ('insert', 'update', 'delete')),
  summary     jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX audit_events_time_idx ON audit_events (tenant_id, occurred_at DESC);
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON audit_events FOR SELECT USING (tenant_id = app.current_tenant_id());
DO $$
BEGIN
  EXECUTE format('CREATE POLICY audit_events_writer ON audit_events FOR ALL USING (current_user = %L) WITH CHECK (current_user = %L)', current_user, current_user);
END
$$;

-- يكتب بصلاحية المالك (SECURITY DEFINER) حتى لا يحتاج دور التطبيق صلاحية كتابة على السجل
CREATE OR REPLACE FUNCTION app.audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app, pg_temp
AS $$
DECLARE
  r jsonb := to_jsonb(coalesce(NEW, OLD));
BEGIN
  INSERT INTO audit_events (tenant_id, actor, entity, entity_id, action, summary)
  VALUES ((r ->> 'tenant_id')::uuid, app.current_user_id(), TG_TABLE_NAME,
          nullif(r ->> 'id', '')::uuid, lower(TG_OP),
          r - 'tenant_id' - 'attributes' - 'settings');
  RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION app.forbid_audit_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only' USING ERRCODE = 'W0004';
END
$$;
CREATE TRIGGER audit_events_append_only BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION app.forbid_audit_mutation();

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'stock_movements', 'stock_locations', 'product_variants', 'stock_holds', 'reservations',
    'receiving_orders', 'rma_orders', 'rma_lines', 'shipments', 'pick_lists', 'pick_lines',
    'cycle_counts', 'memberships', 'tenant_features'
  ] LOOP
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app.audit_row()',
                   t || '_audit', t);
  END LOOP;
END
$$;

-- ═══════════════ 7) RLS، فرض الميزات، والصلاحيات ═══════════════
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'stock_holds', 'reservations', 'receiving_orders', 'receiving_lines', 'rma_orders', 'rma_lines',
    'shipments', 'shipment_lines', 'pick_lists', 'pick_lines', 'cycle_counts', 'cycle_count_lines'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO warehouse_app', t);
  END LOOP;
END
$$;

-- البادئة a0_ : مشغّلات BEFORE تعمل بترتيب الأسماء، وفحص الميزة يجب أن يسبق أي فحص آخر
CREATE TRIGGER a0_feature_receiving_orders BEFORE INSERT ON receiving_orders FOR EACH ROW EXECUTE FUNCTION app.require_feature('inbound');
CREATE TRIGGER a0_feature_rma_orders BEFORE INSERT ON rma_orders FOR EACH ROW EXECUTE FUNCTION app.require_feature('returns');
CREATE TRIGGER a0_feature_stock_holds BEFORE INSERT ON stock_holds FOR EACH ROW EXECUTE FUNCTION app.require_feature('quarantine');
CREATE TRIGGER a0_feature_reservations BEFORE INSERT ON reservations FOR EACH ROW EXECUTE FUNCTION app.require_feature('reservations');
CREATE TRIGGER a0_feature_shipments BEFORE INSERT ON shipments FOR EACH ROW EXECUTE FUNCTION app.require_feature('transfers');
CREATE TRIGGER a0_feature_pick_lists BEFORE INSERT ON pick_lists FOR EACH ROW EXECUTE FUNCTION app.require_feature('picking');
CREATE TRIGGER a0_feature_cycle_counts BEFORE INSERT ON cycle_counts FOR EACH ROW EXECUTE FUNCTION app.require_feature('cycle_counts');
CREATE TRIGGER a0_feature_stock_operations BEFORE INSERT ON stock_operations FOR EACH ROW EXECUTE FUNCTION app.require_feature('kits');

GRANT SELECT ON tenant_features, audit_events TO warehouse_app;
GRANT EXECUTE ON FUNCTION app.feature_enabled(text), app.sellable_on_hand(uuid), app.reserved_quantity(uuid, text) TO warehouse_app;
REVOKE EXECUTE ON FUNCTION app.audit_row() FROM PUBLIC;
