-- 0019: محرك التقييم (Auto-Posting) — المرحلة الثانية من «كايروس للمحاسبة».
--   كل حركة مخزون (من أي مسار: النماذج، طابور الأوفلاين، /api/v1، المرتجعات، التحويل، الجرد، الأطقم) تُقيَّم
--   بالمتوسط المرجّح ويُرحَّل قيدها في المعاملة نفسها، فلا تنفصل الكمية عن القيمة أبداً.
--   acc_item_costs         : الكمية والقيمة المملوكة لكل صنف (المتوسط = القيمة ÷ الكمية) — يحدّثها المشغّل فقط.
--   acc_stock_valuations   : أثر كل حركة على التكلفة (للإلحاق فقط) — أساس العكس المطابق والتسوية.
--   acc_location_accounts  : ربط موقع بحساب (الإتلاف الآن؛ وحسابات مخزون لكل فرع في المستوى المتقدم لاحقاً).
--   موقع افتراضي «الإتلاف» لكل متجر، وأرصدة افتتاحية للمخزون القائم بتكلفة الكتالوج.
-- المبدأ: المحاسبة لا توقف المستودع — قيد حركة وقعت في فترة مقفلة يُنقل لأول يوم مفتوح بتاريخه الأصلي.

-- ═══════════════ 1) المنطقة الزمنية للمتجر (تاريخ القيد = يوم الحركة المحلي) ═══════════════
ALTER TABLE acc_settings ADD COLUMN timezone text NOT NULL DEFAULT 'Asia/Damascus'
  CHECK (length(timezone) BETWEEN 1 AND 64);

CREATE OR REPLACE FUNCTION app.acc_local_date(p_at timestamptz) RETURNS date
LANGUAGE sql STABLE
AS $$
  SELECT (p_at AT TIME ZONE coalesce(
            (SELECT timezone FROM acc_settings WHERE tenant_id = app.current_tenant_id()), 'Asia/Damascus'))::date
$$;

-- الإعدادات: + المنطقة الزمنية (توقيع جديد؛ القديم يُحذف).
DROP FUNCTION app.acc_update_settings(text, text, int, boolean);
CREATE OR REPLACE FUNCTION app.acc_update_settings(
  p_base_currency           text DEFAULT NULL,
  p_ui_level                text DEFAULT NULL,
  p_fiscal_year_start_month int DEFAULT NULL,
  p_activate                boolean DEFAULT false,
  p_timezone                text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  s        acc_settings%ROWTYPE;
  v_cur    text := nullif(upper(btrim(coalesce(p_base_currency, ''))), '');
  v_tz     text := nullif(btrim(coalesce(p_timezone, '')), '');
  v_dec    int;
BEGIN
  PERFORM app.acc_require_role('owner');
  SELECT * INTO s FROM acc_settings WHERE tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'إعدادات المحاسبة غير مهيأة لهذا المتجر' USING ERRCODE = 'W0024';
  END IF;
  IF p_ui_level IS NOT NULL AND p_ui_level NOT IN ('basic', 'standard', 'advanced') THEN
    RAISE EXCEPTION 'مستوى الواجهة غير معروف' USING ERRCODE = 'W0024';
  END IF;
  IF p_fiscal_year_start_month IS NOT NULL AND p_fiscal_year_start_month NOT BETWEEN 1 AND 12 THEN
    RAISE EXCEPTION 'شهر بداية السنة المالية بين 1 و12' USING ERRCODE = 'W0024';
  END IF;
  IF v_tz IS NOT NULL THEN
    BEGIN
      PERFORM now() AT TIME ZONE v_tz;
    EXCEPTION WHEN invalid_parameter_value THEN
      RAISE EXCEPTION 'المنطقة الزمنية «%» غير معروفة (مثال: Asia/Damascus)', v_tz USING ERRCODE = 'W0024';
    END;
  END IF;

  IF v_cur IS NOT NULL AND v_cur <> s.base_currency THEN
    IF v_cur !~ '^[A-Z]{3}$' THEN
      RAISE EXCEPTION 'رمز العملة «%» غير صالح', v_cur USING ERRCODE = 'W0024';
    END IF;
    IF EXISTS (SELECT 1 FROM acc_journal_entries WHERE tenant_id = v_tenant
                AND (source_type NOT IN ('opening', 'stock_movement') OR currency IS NOT NULL)) THEN
      RAISE EXCEPTION 'لا تتغير العملة الأساسية بعد تسجيل مستندات أو قيود يدوية' USING ERRCODE = 'W0024';
    END IF;
    v_dec := app.acc_currency_decimals(v_cur);
    IF EXISTS (SELECT 1 FROM acc_journal_lines WHERE tenant_id = v_tenant
                AND debit + credit <> round(debit + credit, v_dec)) THEN
      RAISE EXCEPTION 'في الدفاتر مبالغ بكسور لا تقبلها عملة %', v_cur USING ERRCODE = 'W0024';
    END IF;
  END IF;

  UPDATE acc_settings
     SET base_currency           = coalesce(v_cur, base_currency),
         ui_level                = coalesce(p_ui_level, ui_level),
         fiscal_year_start_month = coalesce(p_fiscal_year_start_month::smallint, fiscal_year_start_month),
         timezone                = coalesce(v_tz, timezone),
         activated_at            = CASE WHEN p_activate THEN coalesce(activated_at, now()) ELSE activated_at END
   WHERE tenant_id = v_tenant;
END
$$;

-- ═══════════════ 2) ربط المواقع بالحسابات ═══════════════
CREATE TABLE acc_location_accounts (
  tenant_id   uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  location_id uuid NOT NULL,
  account_id  uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, location_id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, account_id)  REFERENCES acc_accounts (tenant_id, id) ON DELETE RESTRICT
);

-- حساب مربوط بموقع لا يتحول إلى تجميعي ولا يُوقف (وإلا تعطّل ترحيل حركات ذلك الموقع)
CREATE OR REPLACE FUNCTION app.acc_guard_mapped_account() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF ((NEW.is_group AND NOT OLD.is_group) OR (OLD.is_active AND NOT NEW.is_active))
     AND EXISTS (SELECT 1 FROM acc_location_accounts WHERE tenant_id = NEW.tenant_id AND account_id = NEW.id) THEN
    RAISE EXCEPTION 'الحساب «%» مربوط بموقع مخزني؛ فكّ الربط أولاً', OLD.name USING ERRCODE = 'W0024';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER acc_accounts_mapped_guard BEFORE UPDATE OF is_group, is_active ON acc_accounts
  FOR EACH ROW EXECUTE FUNCTION app.acc_guard_mapped_account();

-- حساب الطرف لموقع في حركة. p_incoming = الموقع يستقبل البضاعة (طرف الوجهة).
--   ربط صريح (الموقع نفسه، أو أقرب أب فعلي له) ← وإلا حسب النوع:
--   فعلي/تجميع: المخزون · في الطريق: بضاعة في الطريق · المورد: مستلمة لم تُفوتر · العميل: تكلفة المبيعات
--   التسويات: عجز الجرد إن استقبلت (خروج من المخزون)، وأرباح الجرد إن أرسلت (دخول للمخزون).
CREATE OR REPLACE FUNCTION app.acc_location_account(p_loc stock_locations, p_incoming boolean) RETURNS uuid
LANGUAGE plpgsql STABLE
AS $$
DECLARE
  v_account uuid;
  v_key     text;
BEGIN
  SELECT m.account_id INTO v_account
    FROM acc_location_accounts m
    JOIN stock_locations l ON l.tenant_id = m.tenant_id AND l.id = m.location_id
   WHERE m.tenant_id = p_loc.tenant_id
     AND (l.id = p_loc.id OR (NOT p_loc.is_virtual AND NOT l.is_virtual AND p_loc.path LIKE l.path || '/%'))
   ORDER BY l.depth DESC
   LIMIT 1;
  IF v_account IS NOT NULL THEN
    RETURN v_account;
  END IF;
  v_key := CASE
    WHEN NOT p_loc.is_virtual        THEN 'inventory'
    WHEN p_loc.kind = 'transit'      THEN 'inventory_transit'
    WHEN p_loc.kind = 'production'   THEN 'inventory'
    WHEN p_loc.kind = 'supplier'     THEN 'grni'
    WHEN p_loc.kind = 'customer'     THEN 'cogs'
    WHEN p_loc.kind = 'adjustment'   THEN CASE WHEN p_incoming THEN 'inventory_loss' ELSE 'inventory_gain' END
  END;
  SELECT id INTO v_account FROM acc_accounts WHERE tenant_id = p_loc.tenant_id AND system_key = v_key;
  IF v_account IS NULL THEN
    RAISE EXCEPTION 'حساب النظام «%» غير موجود', v_key USING ERRCODE = 'W0024';
  END IF;
  RETURN v_account;
END
$$;

-- بُعد الفرع: الموقع الجذري للموقع الفعلي (NULL للافتراضي).
CREATE OR REPLACE FUNCTION app.acc_branch_of(p_loc stock_locations) RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT CASE WHEN p_loc.is_virtual THEN NULL ELSE (
    SELECT l.id FROM stock_locations l
     WHERE l.tenant_id = p_loc.tenant_id AND l.path = split_part(p_loc.path, '/', 1) AND NOT l.is_virtual)
  END
$$;

-- ═══════════════ 3) التكلفة المتوسطة وأثر كل حركة ═══════════════
CREATE TABLE acc_item_costs (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  variant_id uuid NOT NULL,
  -- الكمية المملوكة (المواقع الفعلية + بضاعة في الطريق) وقيمتها بالعملة الأساسية
  quantity   numeric(18, 4) NOT NULL DEFAULT 0,
  value      numeric(20, 4) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, variant_id),
  FOREIGN KEY (tenant_id, variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE acc_stock_valuations (
  tenant_id      uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  id             uuid NOT NULL DEFAULT gen_random_uuid(),
  -- NULL = رصيد افتتاحي لمخزون سبق تفعيل المحاسبة
  movement_id    uuid,
  operation_id   uuid,
  variant_id     uuid NOT NULL,
  -- الأثر على الكمية والقيمة المملوكة (موجب = دخول)
  quantity_delta numeric(18, 4) NOT NULL,
  value_delta    numeric(20, 4) NOT NULL,
  -- قيمة الحركة نفسها (موجبة)، وتكلفة الوحدة المستخدمة ومصدرها
  amount         numeric(20, 4) NOT NULL CHECK (amount >= 0),
  unit_cost      numeric(18, 4),
  cost_source    text NOT NULL CHECK (cost_source IN (
                   'movement', 'catalog', 'average', 'kit', 'reversal', 'opening', 'none')),
  entry_id       uuid,
  created_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, movement_id) REFERENCES stock_movements (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, variant_id)  REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, entry_id)    REFERENCES acc_journal_entries (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT acc_stock_valuations_movement_uk UNIQUE (tenant_id, movement_id)
);
CREATE INDEX acc_stock_valuations_variant_idx   ON acc_stock_valuations (tenant_id, variant_id, created_at);
CREATE INDEX acc_stock_valuations_operation_idx ON acc_stock_valuations (tenant_id, operation_id) WHERE operation_id IS NOT NULL;

CREATE TRIGGER acc_stock_valuations_immutable BEFORE UPDATE OR DELETE ON acc_stock_valuations
  FOR EACH ROW EXECUTE FUNCTION app.acc_forbid_journal_mutation();
CREATE TRIGGER acc_stock_valuations_no_truncate BEFORE TRUNCATE ON acc_stock_valuations
  FOR EACH STATEMENT EXECUTE FUNCTION app.acc_forbid_journal_mutation();

-- التكلفة تتغير بالحركات فقط (نفس حارس أرصدة الحسابات W0026)
CREATE OR REPLACE FUNCTION app.acc_guard_item_costs() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF coalesce(current_setting('app.acc_cost_apply', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'item costs change only through stock movements' USING ERRCODE = 'W0026';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER acc_item_costs_guard BEFORE INSERT OR UPDATE OR DELETE ON acc_item_costs
  FOR EACH ROW EXECUTE FUNCTION app.acc_guard_item_costs();
CREATE TRIGGER acc_item_costs_no_truncate BEFORE TRUNCATE ON acc_item_costs
  FOR EACH STATEMENT EXECUTE FUNCTION app.acc_guard_item_costs();

-- تطبيق أثر على التكلفة (داخلي)
CREATE OR REPLACE FUNCTION app.acc_apply_cost(p_tenant uuid, p_variant uuid, p_dq numeric, p_dv numeric) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
BEGIN
  PERFORM set_config('app.acc_cost_apply', 'on', true);
  INSERT INTO acc_item_costs AS c (tenant_id, variant_id, quantity, value)
  VALUES (p_tenant, p_variant, p_dq, p_dv)
  ON CONFLICT (tenant_id, variant_id) DO UPDATE
     SET quantity = c.quantity + EXCLUDED.quantity, value = c.value + EXCLUDED.value, updated_at = now();
  PERFORM set_config('app.acc_cost_apply', 'off', true);
END
$$;

-- قيمة خروج كمية بالمتوسط؛ خروج كل الكمية يأخذ كل القيمة (لا بواقي تقريب).
CREATE OR REPLACE FUNCTION app.acc_average_value(p_qty numeric, p_on_hand numeric, p_value numeric, p_dec int) RETURNS numeric
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_on_hand <= 0 THEN NULL
    WHEN p_qty >= p_on_hand THEN greatest(p_value, 0)
    ELSE greatest(round(p_value * p_qty / p_on_hand, p_dec), 0)
  END
$$;

-- ═══════════════ 4) موقع «الإتلاف» والتهيئة ═══════════════
-- موقع افتراضي من نوع adjustment مربوط بحساب «خسائر الإتلاف». جرد التسويات يبقى على موقع ADJUST (انظر record_count).
CREATE OR REPLACE FUNCTION app.acc_ensure_scrap_location(p_tenant uuid) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_loss uuid;
  v_loc  uuid;
  v_code text;
  i      int := 0;
BEGIN
  SELECT id INTO v_loss FROM acc_accounts WHERE tenant_id = p_tenant AND system_key = 'scrap_loss';
  SELECT m.location_id INTO v_loc FROM acc_location_accounts m
    JOIN stock_locations l ON l.tenant_id = m.tenant_id AND l.id = m.location_id
   WHERE m.tenant_id = p_tenant AND m.account_id = v_loss AND l.kind = 'adjustment';
  IF v_loc IS NOT NULL THEN
    RETURN v_loc;
  END IF;
  LOOP
    v_code := CASE WHEN i = 0 THEN 'SCRAP' ELSE 'SCRAP-' || i END;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM stock_locations WHERE tenant_id = p_tenant AND code = v_code);
    i := i + 1;
  END LOOP;
  INSERT INTO stock_locations (tenant_id, code, name, kind) VALUES (p_tenant, v_code, 'الإتلاف', 'adjustment')
  RETURNING id INTO v_loc;
  INSERT INTO acc_location_accounts (tenant_id, location_id, account_id) VALUES (p_tenant, v_loc, v_loss);
  RETURN v_loc;
END
$$;

-- التهيئة تشمل الآن موقع الإتلاف (المتاجر الجديدة عبر مشغّل tenants_acc_bootstrap)
CREATE OR REPLACE FUNCTION app.acc_on_tenant_created() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_prev text := current_setting('app.current_tenant_id', true);
BEGIN
  PERFORM app.acc_bootstrap_tenant(NEW.id);
  PERFORM set_config('app.current_tenant_id', NEW.id::text, true);
  PERFORM app.acc_ensure_scrap_location(NEW.id);
  PERFORM set_config('app.current_tenant_id', coalesce(v_prev, ''), true);
  RETURN NULL;
END
$$;

-- الجرد: موقع التسويات بالرمز ADJUST أولاً (الإتلاف من النوع نفسه وقد يُنشأ في اللحظة نفسها).
-- مطابق لـ 0005 حرفياً عدا ترتيب اختيار موقع التسويات.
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
   ORDER BY (code = 'ADJUST') DESC, created_at LIMIT 1;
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

-- ═══════════════ 5) محرك التقييم: مشغّل على كل حركة ═══════════════
-- التصنيف: «مملوك» = موقع فعلي أو بضاعة في الطريق؛ غيره طرف خارجي (مورد، عميل، تسويات، تجميع).
--   خارجي ← مملوك (دخول): بتكلفة الحركة، وإلا المتوسط (للمرتجع والجرد)، وإلا تكلفة الكتالوج.
--   مملوك ← خارجي (خروج): بالمتوسط.         مملوك ← مملوك (نقل): بالمتوسط، والتكلفة لا تتغير.
--   الأطقم: الطقم المجمّع = مجموع قيم مكوناته؛ والتفكيك يوزّع قيمة الطقم على المكونات بأوزان تكلفة الكتالوج.
--   العكس: مرآة الحركة الأصلية بقيمتها وقيدها تماماً.
-- القيد: من ح/ حساب موقع الوجهة إلى ح/ حساب موقع المصدر، بقيمة الحركة؛ ولا قيد إن تطابق الحساب والفرع.
CREATE OR REPLACE FUNCTION app.acc_value_movement() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_dec        int;
  v_base       text;
  f            stock_locations%ROWTYPE;
  t            stock_locations%ROWTYPE;
  v_from_owned boolean;
  v_to_owned   boolean;
  v_client     uuid;
  v_catalog    numeric;
  v_sku        text;
  c            acc_item_costs%ROWTYPE;
  o            acc_stock_valuations%ROWTYPE;
  v_has_orig   boolean := false;
  v_amount     numeric;
  v_unit       numeric;
  v_source     text;
  v_dq         numeric := 0;
  v_dv         numeric := 0;
  v_debit_acc  uuid;
  v_credit_acc uuid;
  v_debit_br   uuid;
  v_credit_br  uuid;
  v_lines      jsonb;
  v_entry      uuid;
  v_label      text;
  v_kit        uuid;
  v_kit_value  numeric;
  v_weight     numeric;
  v_total_w    numeric;
  v_allocated  numeric;
  v_last       uuid;
  v_op_source  stock_locations%ROWTYPE;
  v_prod_br    uuid;
BEGIN
  -- بضاعة عملاء 3PL ليست ملك المتجر: لا تُقيَّم
  SELECT tp.client_id, coalesce(v.cost, tp.base_cost, 0), v.sku INTO v_client, v_catalog, v_sku
    FROM product_variants v
    JOIN product_templates tp ON tp.tenant_id = v.tenant_id AND tp.id = v.template_id
   WHERE v.tenant_id = NEW.tenant_id AND v.id = NEW.variant_id;
  IF v_client IS NOT NULL THEN
    RETURN NULL;
  END IF;

  SELECT base_currency INTO v_base FROM acc_settings WHERE tenant_id = NEW.tenant_id;
  IF NOT FOUND THEN
    PERFORM app.acc_bootstrap_tenant(NEW.tenant_id);
    SELECT base_currency INTO v_base FROM acc_settings WHERE tenant_id = NEW.tenant_id;
  END IF;
  v_dec := app.acc_currency_decimals(v_base);

  SELECT * INTO f FROM stock_locations WHERE tenant_id = NEW.tenant_id AND id = NEW.from_location_id;
  SELECT * INTO t FROM stock_locations WHERE tenant_id = NEW.tenant_id AND id = NEW.to_location_id;
  v_from_owned := NOT f.is_virtual OR f.kind = 'transit';
  v_to_owned   := NOT t.is_virtual OR t.kind = 'transit';

  -- الأطقم: موقع التجميع يأخذ فرع مصدر العملية، فلا قيد إلا إن انتقلت القيمة فعلاً بين فرعين
  IF NEW.operation_id IS NOT NULL THEN
    SELECT op.kit_variant_id INTO v_kit FROM stock_operations op WHERE op.tenant_id = NEW.tenant_id AND op.id = NEW.operation_id;
    SELECT l.* INTO v_op_source FROM stock_operations op
      JOIN stock_locations l ON l.tenant_id = op.tenant_id AND l.id = op.source_location_id
     WHERE op.tenant_id = NEW.tenant_id AND op.id = NEW.operation_id;
    v_prod_br := app.acc_branch_of(v_op_source);
  END IF;

  -- قفل سطر التكلفة طوال المعاملة (حركتان متزامنتان للصنف نفسه تتسلسلان)
  PERFORM app.acc_apply_cost(NEW.tenant_id, NEW.variant_id, 0, 0);
  SELECT * INTO c FROM acc_item_costs WHERE tenant_id = NEW.tenant_id AND variant_id = NEW.variant_id FOR UPDATE;

  IF NEW.movement_type = 'reversal' THEN
    SELECT * INTO o FROM acc_stock_valuations WHERE tenant_id = NEW.tenant_id AND movement_id = NEW.reverses_movement_id;
    v_has_orig := FOUND;
  END IF;

  IF v_has_orig THEN
    -- ── العكس: مرآة القيمة والأثر والقيد ──
    v_amount := o.amount;
    v_unit   := o.unit_cost;
    v_source := 'reversal';
    v_dq     := -o.quantity_delta;
    v_dv     := -o.value_delta;
    IF o.entry_id IS NOT NULL THEN
      SELECT jsonb_agg(jsonb_build_object('account_id', account_id, 'debit', credit, 'credit', debit,
                                          'location_id', location_id) ORDER BY line_no)
        INTO v_lines FROM acc_journal_lines WHERE tenant_id = NEW.tenant_id AND entry_id = o.entry_id;
    END IF;

  ELSIF NEW.operation_id IS NOT NULL AND t.kind = 'production' THEN
    -- ── خروج إلى التجميع: مكونات تُستهلك (تجميع) أو طقم يُفك (تفكيك) — بالمتوسط ──
    v_amount := app.acc_average_value(NEW.quantity, c.quantity, c.value, v_dec);
    v_source := 'average';
    IF v_amount IS NULL THEN
      v_amount := round(NEW.quantity * v_catalog, v_dec);
      v_source := CASE WHEN v_catalog > 0 THEN 'catalog' ELSE 'none' END;
    END IF;
    v_dq := -NEW.quantity;
    v_dv := -v_amount;

  ELSIF NEW.operation_id IS NOT NULL AND f.kind = 'production' THEN
    -- ── خروج من التجميع: طقم مجمّع أو مكوّن مستعاد ──
    v_source := 'kit';
    IF NEW.variant_id = v_kit THEN
      -- الطقم = مجموع قيم المكونات المستهلكة في العملية نفسها
      SELECT coalesce(sum(amount), 0) INTO v_amount FROM acc_stock_valuations
       WHERE tenant_id = NEW.tenant_id AND operation_id = NEW.operation_id;
    ELSE
      -- المكوّن: نصيبه من قيمة الطقم المفكوك بأوزان تكلفة الكتالوج (وإلا بالكميات)؛ الأخير يأخذ الباقي
      SELECT coalesce(sum(amount), 0) INTO v_kit_value FROM acc_stock_valuations
       WHERE tenant_id = NEW.tenant_id AND operation_id = NEW.operation_id AND variant_id = v_kit;
      SELECT coalesce(sum(k.quantity * coalesce(cv.cost, ct.base_cost, 0)), 0),
             coalesce(sum(k.quantity * coalesce(cv.cost, ct.base_cost, 0)) FILTER (WHERE k.component_variant_id = NEW.variant_id), 0),
             max(k.component_variant_id::text)::uuid
        INTO v_total_w, v_weight, v_last
        FROM kit_components k
        JOIN product_variants cv ON cv.tenant_id = k.tenant_id AND cv.id = k.component_variant_id
        JOIN product_templates ct ON ct.tenant_id = cv.tenant_id AND ct.id = cv.template_id
       WHERE k.tenant_id = NEW.tenant_id AND k.kit_variant_id = v_kit;
      IF v_total_w = 0 THEN
        SELECT sum(quantity), sum(quantity) FILTER (WHERE component_variant_id = NEW.variant_id)
          INTO v_total_w, v_weight FROM kit_components WHERE tenant_id = NEW.tenant_id AND kit_variant_id = v_kit;
      END IF;
      IF NEW.variant_id = v_last THEN
        SELECT coalesce(sum(amount), 0) INTO v_allocated FROM acc_stock_valuations
         WHERE tenant_id = NEW.tenant_id AND operation_id = NEW.operation_id AND variant_id <> v_kit;
        v_amount := greatest(v_kit_value - v_allocated, 0);
      ELSE
        v_amount := round(v_kit_value * v_weight / nullif(v_total_w, 0), v_dec);
      END IF;
      v_amount := coalesce(v_amount, 0);
    END IF;
    v_dq := NEW.quantity;
    v_dv := v_amount;

  ELSIF NOT v_from_owned AND v_to_owned THEN
    -- ── دخول ──
    IF NEW.unit_cost IS NOT NULL THEN
      v_unit := NEW.unit_cost;
      v_source := 'movement';
    ELSIF (f.kind <> 'supplier' OR NEW.movement_type = 'reversal') AND c.quantity > 0 AND c.value > 0 THEN
      v_unit := round(c.value / c.quantity, 4);   -- مرتجع العميل والجرد بالزيادة: بالمتوسط الحالي
      v_source := 'average';
    ELSIF v_catalog > 0 THEN
      v_unit := v_catalog;
      v_source := 'catalog';
    ELSIF c.quantity > 0 AND c.value > 0 THEN
      v_unit := round(c.value / c.quantity, 4);
      v_source := 'average';
    ELSE
      v_unit := 0;
      v_source := 'none';
    END IF;
    v_amount := round(NEW.quantity * v_unit, v_dec);
    v_dq := NEW.quantity;
    v_dv := v_amount;

  ELSIF v_from_owned AND NOT v_to_owned THEN
    -- ── خروج ──
    v_amount := app.acc_average_value(NEW.quantity, c.quantity, c.value, v_dec);
    v_source := 'average';
    IF v_amount IS NULL THEN
      v_amount := round(NEW.quantity * v_catalog, v_dec);
      v_source := CASE WHEN v_catalog > 0 THEN 'catalog' ELSE 'none' END;
    END IF;
    v_dq := -NEW.quantity;
    v_dv := -v_amount;

  ELSIF v_from_owned AND v_to_owned THEN
    -- ── نقل بين مواقع مملوكة: القيمة تنتقل والتكلفة ثابتة ──
    v_amount := app.acc_average_value(NEW.quantity, c.quantity, c.value, v_dec);
    v_source := 'average';
    IF v_amount IS NULL THEN
      v_amount := round(NEW.quantity * v_catalog, v_dec);
      v_source := CASE WHEN v_catalog > 0 THEN 'catalog' ELSE 'none' END;
    END IF;

  ELSE
    -- ── خارجي ← خارجي (من المورد إلى العميل مباشرة): لا يمس المخزون ──
    v_unit := coalesce(NEW.unit_cost, v_catalog);
    v_amount := round(NEW.quantity * v_unit, v_dec);
    v_source := CASE WHEN NEW.unit_cost IS NOT NULL THEN 'movement' WHEN v_catalog > 0 THEN 'catalog' ELSE 'none' END;
  END IF;

  IF v_unit IS NULL AND NEW.quantity > 0 THEN
    v_unit := round(v_amount / NEW.quantity, 4);
  END IF;

  -- ── القيد ──
  IF v_lines IS NULL AND NOT v_has_orig AND v_amount > 0 THEN
    v_debit_acc  := app.acc_location_account(t, true);
    v_credit_acc := app.acc_location_account(f, false);
    -- عكس حركة سبقت المحاسبة: قيمتها كانت ضمن الأرصدة الافتتاحية، فالطرف المقابل هو «أرصدة افتتاحية»
    IF NEW.movement_type = 'reversal' THEN
      IF NOT v_to_owned THEN
        SELECT id INTO v_debit_acc FROM acc_accounts WHERE tenant_id = NEW.tenant_id AND system_key = 'opening_balance';
      END IF;
      IF NOT v_from_owned THEN
        SELECT id INTO v_credit_acc FROM acc_accounts WHERE tenant_id = NEW.tenant_id AND system_key = 'opening_balance';
      END IF;
    END IF;
    v_debit_br  := CASE WHEN NEW.operation_id IS NOT NULL AND t.kind = 'production' THEN v_prod_br ELSE app.acc_branch_of(t) END;
    v_credit_br := CASE WHEN NEW.operation_id IS NOT NULL AND f.kind = 'production' THEN v_prod_br ELSE app.acc_branch_of(f) END;
    IF v_debit_acc <> v_credit_acc OR v_debit_br IS DISTINCT FROM v_credit_br THEN
      v_lines := jsonb_build_array(
        jsonb_build_object('account_id', v_debit_acc, 'debit', v_amount, 'location_id', v_debit_br),
        jsonb_build_object('account_id', v_credit_acc, 'credit', v_amount, 'location_id', v_credit_br));
    END IF;
  END IF;

  IF v_lines IS NOT NULL THEN
    v_label := CASE
      WHEN EXISTS (SELECT 1 FROM acc_location_accounts m JOIN acc_accounts a ON a.tenant_id = m.tenant_id AND a.id = m.account_id
                    WHERE m.tenant_id = NEW.tenant_id AND m.location_id IN (NEW.to_location_id, NEW.from_location_id)
                      AND a.system_key = 'scrap_loss') THEN 'إتلاف'
      ELSE CASE NEW.movement_type
        WHEN 'receipt' THEN 'استلام' WHEN 'issue' THEN 'صرف' WHEN 'transfer' THEN 'نقل'
        WHEN 'adjustment' THEN 'تسوية' WHEN 'count' THEN 'جرد' WHEN 'return_in' THEN 'مرتجع وارد'
        WHEN 'return_out' THEN 'مرتجع صادر' WHEN 'reversal' THEN 'عكس حركة' WHEN 'assembly' THEN 'تجميع'
        WHEN 'disassembly' THEN 'تفكيك' ELSE NEW.movement_type END
    END;
    v_entry := app.acc_insert_entry(
      app.acc_local_date(NEW.occurred_at), 'stock_movement', NEW.id, NEW.reference,
      left(format('%s · %s × %s', v_label, v_sku, trim_scale(NEW.quantity)), 500),
      NULL, NULL, v_lines, NULL, NULL, 'shift', false);
  END IF;

  INSERT INTO acc_stock_valuations (tenant_id, movement_id, operation_id, variant_id, quantity_delta, value_delta,
                                    amount, unit_cost, cost_source, entry_id)
  VALUES (NEW.tenant_id, NEW.id, NEW.operation_id, NEW.variant_id, v_dq, v_dv, v_amount, v_unit, v_source, v_entry);

  IF v_dq <> 0 OR v_dv <> 0 THEN
    PERFORM app.acc_apply_cost(NEW.tenant_id, NEW.variant_id, v_dq, v_dv);
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER stock_movements_valuation AFTER INSERT ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION app.acc_value_movement();

-- ═══════════════ 6) الأرصدة الافتتاحية ═══════════════
-- يقيّم المخزون المملوك لكل صنف لم يُتتبَّع بعد (بلا سطر تكلفة) بتكلفة الكتالوج، في قيد افتتاحي واحد:
-- من ح/ المخزون (لكل فرع) وبضاعة في الطريق، إلى ح/ أرصدة افتتاحية. تكرار الاستدعاء لا يضيف شيئاً.
CREATE OR REPLACE FUNCTION app.acc_post_opening_balances(p_tenant uuid) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_prev  text := current_setting('app.current_tenant_id', true);
  v_dec   int;
  v_lines jsonb;
  v_total numeric;
  v_entry uuid;
  r       record;
BEGIN
  PERFORM set_config('app.current_tenant_id', p_tenant::text, true);
  SELECT app.acc_currency_decimals(base_currency) INTO v_dec FROM acc_settings WHERE tenant_id = p_tenant;

  CREATE TEMP TABLE IF NOT EXISTS acc_opening_positions (
    variant_id uuid, account_id uuid, branch_id uuid, quantity numeric, value numeric, unit_cost numeric
  ) ON COMMIT DROP;
  DELETE FROM acc_opening_positions;

  INSERT INTO acc_opening_positions
  SELECT s.variant_id,
         app.acc_location_account(l, true),
         app.acc_branch_of(l),
         s.quantity,
         round(s.quantity * coalesce(v.cost, tp.base_cost, 0), v_dec),
         coalesce(v.cost, tp.base_cost, 0)
    FROM stock_items s
    JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
    JOIN product_variants v ON v.tenant_id = s.tenant_id AND v.id = s.variant_id
    JOIN product_templates tp ON tp.tenant_id = v.tenant_id AND tp.id = v.template_id
   WHERE s.tenant_id = p_tenant AND s.quantity <> 0
     AND (NOT l.is_virtual OR l.kind = 'transit')
     AND tp.client_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM acc_item_costs c WHERE c.tenant_id = s.tenant_id AND c.variant_id = s.variant_id);

  SELECT coalesce(sum(value), 0) INTO v_total FROM acc_opening_positions;
  IF v_total > 0 THEN
    SELECT jsonb_agg(x.line) INTO v_lines FROM (
      SELECT jsonb_build_object('account_id', account_id, 'debit', sum(value), 'location_id', branch_id) AS line
        FROM acc_opening_positions GROUP BY account_id, branch_id HAVING sum(value) > 0
      UNION ALL
      SELECT jsonb_build_object('account_id', (SELECT id FROM acc_accounts WHERE tenant_id = p_tenant AND system_key = 'opening_balance'),
                                'credit', v_total)
    ) x;
    v_entry := app.acc_insert_entry(app.acc_local_date(now()), 'opening', p_tenant, NULL,
                                    'رصيد افتتاحي للمخزون بتكلفة الكتالوج', NULL, NULL, v_lines, NULL, NULL, 'shift', false);
  END IF;

  FOR r IN SELECT variant_id, sum(quantity) AS q, sum(value) AS v, max(unit_cost) AS u
             FROM acc_opening_positions GROUP BY variant_id LOOP
    INSERT INTO acc_stock_valuations (tenant_id, variant_id, quantity_delta, value_delta, amount, unit_cost, cost_source, entry_id)
    VALUES (p_tenant, r.variant_id, r.q, r.v, greatest(r.v, 0), r.u, CASE WHEN r.u > 0 THEN 'opening' ELSE 'none' END,
            CASE WHEN r.v > 0 THEN v_entry END);
    PERFORM app.acc_apply_cost(p_tenant, r.variant_id, r.q, r.v);
  END LOOP;

  DELETE FROM acc_opening_positions;
  PERFORM set_config('app.current_tenant_id', coalesce(v_prev, ''), true);
  RETURN v_entry;
END
$$;

-- ═══════════════ 7) عزل المتاجر ═══════════════
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['acc_location_accounts', 'acc_item_costs', 'acc_stock_valuations'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
  END LOOP;
END
$$;

-- ═══════════════ 8) تهيئة المتاجر القائمة: موقع الإتلاف والأرصدة الافتتاحية ═══════════════
-- تهيئة آلية: بلا حارس القراءة فقط (المتجر المنتهي يحصل على دفاتر صحيحة تُستأنف عند التجديد)،
-- وبلا سجل تدقيق (لا أثر لوحدة مخفية في سجل العميل).
ALTER TABLE stock_locations     DISABLE TRIGGER a00_trial_stock_locations;
ALTER TABLE stock_locations     DISABLE TRIGGER stock_locations_audit;
ALTER TABLE acc_periods         DISABLE TRIGGER a00_trial_acc_periods;
ALTER TABLE acc_journal_entries DISABLE TRIGGER a00_trial_acc_journal_entries;
DO $$
DECLARE
  t uuid;
BEGIN
  FOR t IN SELECT id FROM tenants LOOP
    PERFORM set_config('app.current_tenant_id', t::text, true);
    PERFORM app.acc_ensure_scrap_location(t);
    PERFORM app.acc_post_opening_balances(t);
  END LOOP;
  PERFORM set_config('app.current_tenant_id', '', true);
END
$$;
-- فحص التوازن المؤجل للقيود الافتتاحية الآن: ALTER TABLE يُرفض وعلى الجدول أحداث مشغّلات معلّقة
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE stock_locations     ENABLE TRIGGER a00_trial_stock_locations;
ALTER TABLE stock_locations     ENABLE TRIGGER stock_locations_audit;
ALTER TABLE acc_periods         ENABLE TRIGGER a00_trial_acc_periods;
ALTER TABLE acc_journal_entries ENABLE TRIGGER a00_trial_acc_journal_entries;

-- ═══════════════ 9) الصلاحيات ═══════════════
REVOKE EXECUTE ON FUNCTION
  app.acc_value_movement(), app.acc_apply_cost(uuid, uuid, numeric, numeric), app.acc_guard_item_costs(),
  app.acc_guard_mapped_account(), app.acc_ensure_scrap_location(uuid), app.acc_post_opening_balances(uuid),
  app.acc_location_account(stock_locations, boolean), app.acc_branch_of(stock_locations)
FROM PUBLIC;

GRANT SELECT ON acc_location_accounts, acc_item_costs, acc_stock_valuations TO warehouse_app;
GRANT EXECUTE ON FUNCTION
  app.acc_local_date(timestamptz),
  app.acc_average_value(numeric, numeric, numeric, int),
  app.acc_update_settings(text, text, int, boolean, text)
TO warehouse_app;
