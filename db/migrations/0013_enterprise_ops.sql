-- 0013: العمليات المؤسسية (Enterprise Ops) — ما يفصلنا عن أنظمة WMS الكبرى:
--   1) التجهيز بالموجات/الدفعات/المناطق        2) التغليف (كراتين SSCC) والشحن مع شركات النقل
--   3) الطبليات والكراتين بلوحة LPN               4) وحدات القياس (حبة/علبة/كرتون/طبلية)
--   5) إعادة التعبئة من الاحتياط لرف التجهيز      6) مفاتيح API وWebhooks (صندوق صادر بالمعاملة نفسها)
--   7) الأرصفة ومواعيد الشاحنات                   8) مهام العمال وإنتاجيتهم
--   9) عملاء 3PL وأسعار الفوترة وكشوفها (للإلحاق فقط)
-- كل جدول: tenant_id في المفاتيح، RLS + FORCE RLS، دور التطبيق بلا DELETE، وفرض الميزة في قاعدة البيانات.

-- ═══════════════ عدّادات المتجر (أرقام SSCC والمراجع) ═══════════════
CREATE TABLE tenant_counters (
  tenant_id uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  name      text NOT NULL CHECK (name ~ '^[a-z_]{2,40}$'),
  value     bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, name)
);

CREATE OR REPLACE FUNCTION app.next_counter(p_name text) RETURNS bigint
LANGUAGE sql VOLATILE
AS $$
  INSERT INTO tenant_counters (tenant_id, name, value) VALUES (app.current_tenant_id(), p_name, 1)
  ON CONFLICT (tenant_id, name) DO UPDATE SET value = tenant_counters.value + 1
  RETURNING value
$$;

-- ═══════════════ 1) الموجات والدفعات والمناطق ═══════════════
CREATE TABLE pick_waves (
  tenant_id    uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  reference    text NOT NULL CHECK (length(btrim(reference)) > 0),
  strategy     text NOT NULL CHECK (strategy IN ('wave', 'batch', 'zone')),
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'picked')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT pick_waves_ref_uk UNIQUE (tenant_id, reference)
);
ALTER TABLE pick_lists ADD COLUMN wave_id uuid;
ALTER TABLE pick_lists ADD CONSTRAINT pick_lists_wave_fk FOREIGN KEY (tenant_id, wave_id) REFERENCES pick_waves (tenant_id, id) ON DELETE RESTRICT;
-- خانة السلة (Tote) في التجهيز بالدفعة: كل طلب في خانة، والعامل يمشي مساراً واحداً لكل الطلبات
ALTER TABLE pick_lines ADD COLUMN tote int CHECK (tote IS NULL OR tote > 0);
CREATE INDEX pick_lists_wave_idx ON pick_lists (tenant_id, wave_id) WHERE wave_id IS NOT NULL;

-- ═══════════════ 2) التغليف والشحن ═══════════════
CREATE TABLE carriers (
  tenant_id       uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id              uuid NOT NULL DEFAULT gen_random_uuid(),
  code            text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{2,16}$'),
  name            text NOT NULL CHECK (length(btrim(name)) > 0),
  base_rate       numeric(12, 2) NOT NULL DEFAULT 0 CHECK (base_rate >= 0),
  per_kg          numeric(12, 2) NOT NULL DEFAULT 0 CHECK (per_kg >= 0),
  volumetric_divisor int NOT NULL DEFAULT 5000 CHECK (volumetric_divisor > 0),
  transit_days    int NOT NULL DEFAULT 2 CHECK (transit_days >= 0),
  tracking_url    text CHECK (tracking_url IS NULL OR tracking_url ~ '^https://'),
  is_active       boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT carriers_code_uk UNIQUE (tenant_id, code)
);

CREATE TABLE outbound_shipments (
  tenant_id       uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id              uuid NOT NULL DEFAULT gen_random_uuid(),
  reference       text NOT NULL CHECK (length(btrim(reference)) > 0),
  order_ref       text NOT NULL CHECK (length(btrim(order_ref)) > 0),
  carrier_id      uuid,
  ship_to         jsonb NOT NULL DEFAULT '{}'::jsonb,
  tracking_number text,
  rate            numeric(12, 2),
  status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'labelled', 'dispatched')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  labelled_at     timestamptz,
  dispatched_at   timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, carrier_id) REFERENCES carriers (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT outbound_shipments_ref_uk UNIQUE (tenant_id, reference)
);

CREATE TABLE packages (
  tenant_id   uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id          uuid NOT NULL DEFAULT gen_random_uuid(),
  sscc        text NOT NULL CHECK (sscc ~ '^[0-9]{18}$'),
  order_ref   text NOT NULL CHECK (length(btrim(order_ref)) > 0),
  carton      text NOT NULL DEFAULT 'M',
  weight_kg   numeric(10, 3) CHECK (weight_kg IS NULL OR weight_kg > 0),
  length_cm   numeric(8, 1) CHECK (length_cm IS NULL OR length_cm > 0),
  width_cm    numeric(8, 1) CHECK (width_cm IS NULL OR width_cm > 0),
  height_cm   numeric(8, 1) CHECK (height_cm IS NULL OR height_cm > 0),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'sealed', 'shipped')),
  shipment_id uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  sealed_at   timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, shipment_id) REFERENCES outbound_shipments (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT packages_sscc_uk UNIQUE (tenant_id, sscc)
);
CREATE INDEX packages_order_idx ON packages (tenant_id, order_ref);

CREATE TABLE package_lines (
  tenant_id     uuid NOT NULL,
  id            uuid NOT NULL DEFAULT gen_random_uuid(),
  package_id    uuid NOT NULL,
  variant_id    uuid NOT NULL,
  quantity      numeric(18, 4) NOT NULL CHECK (quantity > 0),
  lot_code      text,
  serial_number text,
  packed_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, package_id) REFERENCES packages (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT
);

-- لا يُغلَّف أكثر مما جُهِّز للطلب، ولا في كرتونة مغلقة (محطة التغليف تتحقق في قاعدة البيانات)
CREATE OR REPLACE FUNCTION app.check_pack_quantity() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_order  text;
  v_status text;
  v_picked numeric;
  v_packed numeric;
BEGIN
  SELECT order_ref, status INTO v_order, v_status FROM packages WHERE tenant_id = NEW.tenant_id AND id = NEW.package_id;
  IF v_status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'package is sealed' USING ERRCODE = 'W0019';
  END IF;
  SELECT coalesce(sum(pl.quantity), 0) INTO v_picked
    FROM pick_lines pl JOIN pick_lists p ON p.tenant_id = pl.tenant_id AND p.id = pl.pick_id
   WHERE pl.tenant_id = NEW.tenant_id AND p.order_ref = v_order AND pl.variant_id = NEW.variant_id AND pl.picked_at IS NOT NULL;
  SELECT coalesce(sum(l.quantity), 0) INTO v_packed
    FROM package_lines l JOIN packages k ON k.tenant_id = l.tenant_id AND k.id = l.package_id
   WHERE l.tenant_id = NEW.tenant_id AND k.order_ref = v_order AND l.variant_id = NEW.variant_id;
  IF v_packed + NEW.quantity > v_picked THEN
    RAISE EXCEPTION 'cannot pack more than picked for order % (picked %, packed %)', v_order, v_picked, v_packed USING ERRCODE = 'W0019';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER package_lines_check BEFORE INSERT ON package_lines FOR EACH ROW EXECUTE FUNCTION app.check_pack_quantity();

-- ═══════════════ 3) الطبليات والكراتين (LPN) ═══════════════
-- الحاوية موقع فيزيائي من نوع container: بضاعتها في الدفتر كأي موقع، ونقل الطبلية كاملة = تغيير أبيها
-- (الأرصدة لا تتحرك لأنها داخل الحاوية؛ التغيير يُسجَّل في سجل التدقيق).
ALTER TABLE stock_locations DROP CONSTRAINT stock_locations_kind_check;
ALTER TABLE stock_locations ADD CONSTRAINT stock_locations_kind_check CHECK (kind IN (
  'warehouse', 'zone', 'shelf', 'bin', 'container',
  'supplier', 'customer', 'adjustment', 'transit', 'production'));

CREATE OR REPLACE FUNCTION app.compute_location_path() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_parent stock_locations%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.parent_id IS DISTINCT FROM OLD.parent_id AND NEW.kind <> 'container' THEN
    RAISE EXCEPTION 'location parent is immutable' USING ERRCODE = 'W0007';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.code IS DISTINCT FROM OLD.code THEN
    RAISE EXCEPTION 'location code is immutable' USING ERRCODE = 'W0007';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.kind IS DISTINCT FROM OLD.kind AND 'container' IN (NEW.kind, OLD.kind) THEN
    RAISE EXCEPTION 'container kind is immutable' USING ERRCODE = 'W0007';
  END IF;

  IF NEW.parent_id IS NULL THEN
    IF NEW.kind = 'container' THEN
      RAISE EXCEPTION 'a container (LPN) must sit inside a location' USING ERRCODE = 'W0007';
    END IF;
    NEW.path := NEW.code;
    NEW.depth := 0;
  ELSE
    SELECT * INTO v_parent FROM stock_locations
     WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'parent location not found' USING ERRCODE = '23503';
    END IF;
    IF v_parent.is_virtual THEN
      RAISE EXCEPTION 'virtual locations cannot have children' USING ERRCODE = 'W0007';
    END IF;
    IF v_parent.kind = 'container' THEN
      RAISE EXCEPTION 'containers cannot be nested' USING ERRCODE = 'W0007';
    END IF;
    NEW.path := v_parent.path || '/' || NEW.code;
    NEW.depth := v_parent.depth + 1;
  END IF;
  RETURN NEW;
END
$$;

-- ═══════════════ 4) وحدات القياس ═══════════════
CREATE TABLE variant_uoms (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  variant_id uuid NOT NULL,
  uom        text NOT NULL CHECK (uom ~ '^[a-z_]{2,20}$'),
  label      text NOT NULL CHECK (length(btrim(label)) > 0),
  factor     numeric(18, 4) NOT NULL CHECK (factor > 1),
  barcode    text CHECK (barcode IS NULL OR barcode ~ '^[0-9A-Za-z-]{4,32}$'),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT variant_uoms_uk UNIQUE (tenant_id, variant_id, uom)
);
CREATE UNIQUE INDEX variant_uoms_barcode_uk ON variant_uoms (tenant_id, barcode) WHERE barcode IS NOT NULL;

-- ═══════════════ 5) إعادة التعبئة ═══════════════
CREATE TABLE replenishment_rules (
  tenant_id        uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id               uuid NOT NULL DEFAULT gen_random_uuid(),
  variant_id       uuid NOT NULL,
  pick_location_id uuid NOT NULL,
  min_qty          numeric(18, 4) NOT NULL CHECK (min_qty >= 0),
  max_qty          numeric(18, 4) NOT NULL,
  is_active        boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, pick_location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT replenishment_rules_uk UNIQUE (tenant_id, variant_id, pick_location_id),
  CONSTRAINT replenishment_rules_range CHECK (max_qty > min_qty)
);

-- ═══════════════ 6) المهام وإنتاجية العمال ═══════════════
CREATE TABLE warehouse_tasks (
  tenant_id        uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id               uuid NOT NULL DEFAULT gen_random_uuid(),
  kind             text NOT NULL CHECK (kind IN ('pick', 'putaway', 'replenish', 'move', 'count', 'pack', 'load')),
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'done', 'cancelled')),
  priority         int NOT NULL DEFAULT 5 CHECK (priority BETWEEN 1 AND 9),
  variant_id       uuid,
  from_location_id uuid,
  to_location_id   uuid,
  quantity         numeric(18, 4) CHECK (quantity IS NULL OR quantity > 0),
  lot_code         text,
  reference        text,
  note             text,
  assigned_to      text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  started_at       timestamptz,
  completed_at     timestamptz,
  completed_by     text,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, from_location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, to_location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX warehouse_tasks_open_idx ON warehouse_tasks (tenant_id, status, priority) WHERE status IN ('open', 'in_progress');
CREATE INDEX warehouse_tasks_done_idx ON warehouse_tasks (tenant_id, completed_by, completed_at) WHERE status = 'done';

ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_document_type_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_document_type_check
  CHECK (document_type IS NULL OR document_type IN ('receiving', 'rma', 'shipment', 'pick', 'cycle_count', 'task'));

-- ═══════════════ 7) الأرصفة ومواعيد الشاحنات ═══════════════
CREATE TABLE dock_doors (
  tenant_id uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id        uuid NOT NULL DEFAULT gen_random_uuid(),
  code      text NOT NULL CHECK (code ~ '^[A-Za-z0-9_-]{1,16}$'),
  name      text NOT NULL CHECK (length(btrim(name)) > 0),
  direction text NOT NULL DEFAULT 'both' CHECK (direction IN ('inbound', 'outbound', 'both')),
  is_active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT dock_doors_code_uk UNIQUE (tenant_id, code)
);

CREATE TABLE dock_appointments (
  tenant_id          uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id                 uuid NOT NULL DEFAULT gen_random_uuid(),
  reference          text NOT NULL CHECK (length(btrim(reference)) > 0),
  door_id            uuid NOT NULL,
  direction          text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  carrier            text,
  vehicle            text,
  starts_at          timestamptz NOT NULL,
  ends_at            timestamptz NOT NULL,
  status             text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'arrived', 'at_door', 'completed', 'no_show')),
  receiving_order_id uuid,
  shipment_id        uuid,
  arrived_at         timestamptz,
  completed_at       timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, door_id) REFERENCES dock_doors (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, receiving_order_id) REFERENCES receiving_orders (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, shipment_id) REFERENCES outbound_shipments (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT dock_appointments_ref_uk UNIQUE (tenant_id, reference),
  CONSTRAINT dock_appointments_window CHECK (ends_at > starts_at)
);
CREATE INDEX dock_appointments_door_idx ON dock_appointments (tenant_id, door_id, starts_at);

-- لا يُحجز رصيف واحد لشاحنتين في نفس النافذة الزمنية
CREATE OR REPLACE FUNCTION app.check_dock_slot() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status IN ('scheduled', 'arrived', 'at_door') AND EXISTS (
       SELECT 1 FROM dock_appointments a
        WHERE a.tenant_id = NEW.tenant_id AND a.door_id = NEW.door_id AND a.id <> NEW.id
          AND a.status IN ('scheduled', 'arrived', 'at_door')
          AND a.starts_at < NEW.ends_at AND NEW.starts_at < a.ends_at) THEN
    RAISE EXCEPTION 'dock door is already booked in this window' USING ERRCODE = 'W0018';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER dock_appointments_slot BEFORE INSERT OR UPDATE ON dock_appointments
  FOR EACH ROW EXECUTE FUNCTION app.check_dock_slot();

-- ═══════════════ 8) عملاء 3PL والفوترة ═══════════════
CREATE TABLE clients (
  tenant_id uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id        uuid NOT NULL DEFAULT gen_random_uuid(),
  code      text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{2,16}$'),
  name      text NOT NULL CHECK (length(btrim(name)) > 0),
  is_active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT clients_code_uk UNIQUE (tenant_id, code)
);
ALTER TABLE product_templates ADD COLUMN client_id uuid;
ALTER TABLE product_templates ADD CONSTRAINT product_templates_client_fk
  FOREIGN KEY (tenant_id, client_id) REFERENCES clients (tenant_id, id) ON DELETE RESTRICT;

CREATE TABLE billing_rates (
  tenant_id          uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  client_id          uuid NOT NULL,
  storage_unit_day   numeric(12, 4) NOT NULL DEFAULT 0 CHECK (storage_unit_day >= 0),
  per_receipt_line   numeric(12, 2) NOT NULL DEFAULT 0 CHECK (per_receipt_line >= 0),
  per_pick_line      numeric(12, 2) NOT NULL DEFAULT 0 CHECK (per_pick_line >= 0),
  per_package        numeric(12, 2) NOT NULL DEFAULT 0 CHECK (per_package >= 0),
  currency           text NOT NULL DEFAULT 'SAR' CHECK (currency ~ '^[A-Z]{3}$'),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, client_id),
  FOREIGN KEY (tenant_id, client_id) REFERENCES clients (tenant_id, id) ON DELETE CASCADE
);

-- كشف الفوترة يُحفظ لقطةً للإلحاق فقط (لا يُعدَّل بعد إصداره)
CREATE TABLE billing_statements (
  tenant_id    uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  client_id    uuid NOT NULL,
  period_start date NOT NULL,
  period_end   date NOT NULL,
  lines        jsonb NOT NULL,
  total        numeric(14, 2) NOT NULL CHECK (total >= 0),
  currency     text NOT NULL,
  issued_at    timestamptz NOT NULL DEFAULT now(),
  issued_by    text DEFAULT app.current_user_id(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, client_id) REFERENCES clients (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT billing_statements_period CHECK (period_end > period_start),
  CONSTRAINT billing_statements_uk UNIQUE (tenant_id, client_id, period_start, period_end)
);
CREATE TRIGGER billing_statements_append_only BEFORE UPDATE OR DELETE ON billing_statements
  FOR EACH ROW EXECUTE FUNCTION app.forbid_audit_mutation();

-- ═══════════════ 9) التكامل: مفاتيح API وWebhooks ═══════════════
CREATE TABLE api_keys (
  tenant_id    uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  name         text NOT NULL CHECK (length(btrim(name)) > 0),
  prefix       text NOT NULL CHECK (prefix ~ '^[a-z0-9]{10}$'),
  key_hash     text NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  can_write    boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at   timestamptz,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT api_keys_prefix_uk UNIQUE (prefix)
);

CREATE TABLE webhook_endpoints (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  url        text NOT NULL CHECK (url ~ '^https?://\S+$' AND length(url) <= 500),
  secret     text NOT NULL CHECK (length(secret) >= 24),
  events     text[] NOT NULL CHECK (cardinality(events) > 0),
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE webhook_deliveries (
  tenant_id    uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  endpoint_id  uuid NOT NULL,
  event        text NOT NULL,
  payload      jsonb NOT NULL,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed')),
  attempts     int NOT NULL DEFAULT 0,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
  delivered_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, endpoint_id) REFERENCES webhook_endpoints (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX webhook_deliveries_pending_idx ON webhook_deliveries (tenant_id, created_at) WHERE status = 'pending';

-- صندوق صادر بالمعاملة نفسها: الحدث يُكتب مع التغيير أو لا يُكتب أبداً (لا أحداث وهمية ولا مفقودة)
CREATE OR REPLACE FUNCTION app.enqueue_webhook(p_event text, p_payload jsonb) RETURNS void
LANGUAGE sql
AS $$
  INSERT INTO webhook_deliveries (tenant_id, endpoint_id, event, payload)
  SELECT e.tenant_id, e.id, p_event, p_payload
    FROM webhook_endpoints e
   WHERE e.tenant_id = app.current_tenant_id() AND e.is_active AND p_event = ANY (e.events)
$$;

CREATE OR REPLACE FUNCTION app.webhook_events() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM webhook_endpoints WHERE tenant_id = NEW.tenant_id AND is_active) THEN
    RETURN NULL;
  END IF;
  IF TG_TABLE_NAME = 'stock_movements' THEN
    PERFORM app.enqueue_webhook('stock.moved', jsonb_build_object(
      'id', NEW.id, 'type', NEW.movement_type, 'quantity', NEW.quantity, 'reference', NEW.reference,
      'sku', (SELECT sku FROM product_variants WHERE tenant_id = NEW.tenant_id AND id = NEW.variant_id),
      'from', (SELECT path FROM stock_locations WHERE tenant_id = NEW.tenant_id AND id = NEW.from_location_id),
      'to', (SELECT path FROM stock_locations WHERE tenant_id = NEW.tenant_id AND id = NEW.to_location_id),
      'lot', NEW.lot_code, 'occurredAt', NEW.occurred_at));
  ELSIF TG_TABLE_NAME = 'pick_lists' AND NEW.status = 'picked' AND OLD.status IS DISTINCT FROM 'picked' THEN
    PERFORM app.enqueue_webhook('order.picked', jsonb_build_object('orderRef', NEW.order_ref, 'pickList', NEW.reference));
  ELSIF TG_TABLE_NAME = 'outbound_shipments' AND NEW.status = 'dispatched' AND OLD.status IS DISTINCT FROM 'dispatched' THEN
    PERFORM app.enqueue_webhook('shipment.dispatched', jsonb_build_object(
      'orderRef', NEW.order_ref, 'reference', NEW.reference, 'trackingNumber', NEW.tracking_number));
  ELSIF TG_TABLE_NAME = 'receiving_orders' AND NEW.status = 'closed' AND OLD.status IS DISTINCT FROM 'closed' THEN
    PERFORM app.enqueue_webhook('receiving.closed', jsonb_build_object('reference', NEW.reference, 'supplier', NEW.supplier));
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER stock_movements_webhooks AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION app.webhook_events();
CREATE TRIGGER pick_lists_webhooks AFTER UPDATE ON pick_lists FOR EACH ROW EXECUTE FUNCTION app.webhook_events();
CREATE TRIGGER outbound_shipments_webhooks AFTER UPDATE ON outbound_shipments FOR EACH ROW EXECUTE FUNCTION app.webhook_events();
CREATE TRIGGER receiving_orders_webhooks AFTER UPDATE ON receiving_orders FOR EACH ROW EXECUTE FUNCTION app.webhook_events();

-- التحقق من مفتاح API قبل وجود سياق متجر: دالة بصلاحية المالك تعيد المتجر فقط لمفتاح صالح غير ملغى
CREATE OR REPLACE FUNCTION app.resolve_api_key(p_prefix text, p_hash text)
RETURNS TABLE (tenant_id uuid, key_id uuid, can_write boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = public, app, pg_temp
AS $$
  UPDATE api_keys k SET last_used_at = now()
   WHERE k.prefix = p_prefix AND k.key_hash = p_hash AND k.revoked_at IS NULL
  RETURNING k.tenant_id, k.id, k.can_write
$$;

-- ═══════════════ السجل: إخفاء الأسرار من التدقيق ═══════════════
CREATE OR REPLACE FUNCTION app.audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app, pg_temp
AS $$
DECLARE
  r jsonb := to_jsonb(coalesce(NEW, OLD));
BEGIN
  INSERT INTO audit_events (tenant_id, actor, entity, entity_id, action, summary)
  VALUES ((r ->> 'tenant_id')::uuid, app.current_user_id(), TG_TABLE_NAME,
          nullif(r ->> 'id', '')::uuid, lower(TG_OP),
          r - 'tenant_id' - 'attributes' - 'settings' - 'secret' - 'key_hash');
  RETURN NULL;
END
$$;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'pick_waves', 'carriers', 'outbound_shipments', 'packages', 'variant_uoms', 'replenishment_rules',
    'warehouse_tasks', 'dock_doors', 'dock_appointments', 'clients', 'billing_rates', 'billing_statements',
    'webhook_endpoints'
  ] LOOP
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app.audit_row()',
                   t || '_audit', t);
  END LOOP;
END
$$;
-- مفاتيح API: لا نسجّل كل استخدام (last_used_at) — فقط الإنشاء والتعديل والإلغاء
CREATE TRIGGER api_keys_audit AFTER INSERT OR UPDATE OF name, can_write, revoked_at OR DELETE ON api_keys
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();

-- ═══════════════ RLS، فرض الميزات، والصلاحيات ═══════════════
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'tenant_counters', 'pick_waves', 'carriers', 'outbound_shipments', 'packages', 'package_lines',
    'variant_uoms', 'replenishment_rules', 'warehouse_tasks', 'dock_doors', 'dock_appointments',
    'clients', 'billing_rates', 'billing_statements', 'api_keys', 'webhook_endpoints', 'webhook_deliveries'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
  END LOOP;
  -- محلّل مفاتيح API (SECURITY DEFINER) يعمل بهوية المالك قبل وجود سياق متجر
  EXECUTE format('CREATE POLICY api_keys_resolver ON api_keys FOR ALL USING (current_user = %L) WITH CHECK (current_user = %L)', current_user, current_user);
END
$$;

GRANT SELECT, INSERT, UPDATE ON
  tenant_counters, pick_waves, carriers, outbound_shipments, packages, package_lines, variant_uoms,
  replenishment_rules, warehouse_tasks, dock_doors, dock_appointments, clients, billing_rates,
  webhook_endpoints, webhook_deliveries
  TO warehouse_app;
GRANT SELECT, INSERT ON billing_statements TO warehouse_app;              -- إلحاق فقط
GRANT SELECT, INSERT, UPDATE (name, can_write, revoked_at) ON api_keys TO warehouse_app; -- لا تعديل للتجزئة
GRANT UPDATE (client_id) ON product_templates TO warehouse_app;
GRANT EXECUTE ON FUNCTION app.next_counter(text), app.resolve_api_key(text, text) TO warehouse_app;

CREATE TRIGGER a0_feature_pick_waves BEFORE INSERT ON pick_waves FOR EACH ROW EXECUTE FUNCTION app.require_feature('waves');
CREATE TRIGGER a0_feature_packages BEFORE INSERT ON packages FOR EACH ROW EXECUTE FUNCTION app.require_feature('packing');
CREATE TRIGGER a0_feature_outbound_shipments BEFORE INSERT ON outbound_shipments FOR EACH ROW EXECUTE FUNCTION app.require_feature('shipping');
CREATE TRIGGER a0_feature_lpn BEFORE INSERT ON stock_locations FOR EACH ROW WHEN (NEW.kind = 'container') EXECUTE FUNCTION app.require_feature('lpn');
CREATE TRIGGER a0_feature_variant_uoms BEFORE INSERT ON variant_uoms FOR EACH ROW EXECUTE FUNCTION app.require_feature('uom');
CREATE TRIGGER a0_feature_replenishment BEFORE INSERT ON replenishment_rules FOR EACH ROW EXECUTE FUNCTION app.require_feature('replenishment');
CREATE TRIGGER a0_feature_api_keys BEFORE INSERT ON api_keys FOR EACH ROW EXECUTE FUNCTION app.require_feature('api');
CREATE TRIGGER a0_feature_webhooks BEFORE INSERT ON webhook_endpoints FOR EACH ROW EXECUTE FUNCTION app.require_feature('api');
CREATE TRIGGER a0_feature_dock BEFORE INSERT ON dock_appointments FOR EACH ROW EXECUTE FUNCTION app.require_feature('dock');
CREATE TRIGGER a0_feature_billing BEFORE INSERT ON billing_statements FOR EACH ROW EXECUTE FUNCTION app.require_feature('billing');
