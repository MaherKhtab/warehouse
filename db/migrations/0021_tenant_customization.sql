-- 0021: تخصيص النماذج لكل متجر بيد مالك المنصة (Super Admin) — دون أي أثر على بقية المتاجر.
--   1) tenant_field_settings : إخفاء/إلزام/تسمية/ترتيب خانات النماذج الأساسية وخصائص القطاع لمتجر واحد.
--   2) tenant_custom_fields  : تعريف خانات مخصصة لمتجر واحد (نص، رقم، عدد صحيح، تاريخ، قائمة، نعم/لا).
--   3) custom_field_values   : قيم الخانات المخصصة في جدول مستقل مربوط بالسجل بمفاتيح أجنبية مركّبة؛
--      لا يُضاف أي عمود إلى جداول الكتالوج أو المواقع أو الدفتر أو المحاسبة.
-- العزل: tenant_id في كل مفتاح، RLS + FORCE، والتعريفات للقراءة فقط من دور التطبيق؛
-- الكتابة على التعريفات لمالك الجداول وحده (اتصال لوحة /admin)، كما في tenant_features.

-- ═══════════════ 1) إعدادات الخانات لكل متجر ═══════════════
CREATE TABLE tenant_field_settings (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  form       text NOT NULL CHECK (form IN ('template', 'variant', 'location')),
  -- core:<مفتاح> للخانات الأساسية، attr:<مفتاح> لخصائص القطاع (JSONB attributes)
  field_key  text NOT NULL CHECK (field_key ~ '^(core|attr):[a-z][a-z0-9_]{0,62}$'),
  hidden     boolean NOT NULL DEFAULT false,
  required   boolean,                  -- NULL = الافتراضي المعرّف في الكود
  label      text CHECK (label IS NULL OR length(btrim(label)) BETWEEN 1 AND 60),
  sort_order integer CHECK (sort_order IS NULL OR sort_order BETWEEN 0 AND 100000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, form, field_key),
  CONSTRAINT tenant_field_settings_hidden_not_required CHECK (NOT (hidden AND required IS TRUE))
);

-- ═══════════════ 2) تعريفات الخانات المخصصة ═══════════════
CREATE TABLE tenant_custom_fields (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  form       text NOT NULL CHECK (form IN ('template', 'variant', 'location')),
  key        text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  label      text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 60),
  type       text NOT NULL CHECK (type IN ('text', 'number', 'integer', 'date', 'select', 'boolean')),
  required   boolean NOT NULL DEFAULT false,
  -- خيارات القائمة: [{"value": "...", "label": "..."}]
  options    jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(options) = 'array'),
  sort_order integer NOT NULL DEFAULT 1000 CHECK (sort_order BETWEEN 0 AND 100000),
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT tenant_custom_fields_key_uk UNIQUE (tenant_id, form, key),
  CONSTRAINT tenant_custom_fields_select_options CHECK ((type = 'select') = (jsonb_array_length(options) > 0)),
  CONSTRAINT tenant_custom_fields_boolean_optional CHECK (NOT (type = 'boolean' AND required))
);

CREATE TRIGGER tenant_custom_fields_touch BEFORE UPDATE ON tenant_custom_fields
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- النوع والنموذج ثابتان بعد الإنشاء: تغييرهما يُفسد القيم المخزنة (الحل: خانة جديدة)
CREATE OR REPLACE FUNCTION app.custom_field_immutable() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.form <> OLD.form OR NEW.type <> OLD.type OR NEW.key <> OLD.key THEN
    RAISE EXCEPTION 'custom field form/type/key cannot change' USING ERRCODE = 'W0027';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER tenant_custom_fields_immutable BEFORE UPDATE ON tenant_custom_fields
  FOR EACH ROW EXECUTE FUNCTION app.custom_field_immutable();

-- ═══════════════ 3) قيم الخانات المخصصة ═══════════════
-- عمود واحد فقط من الثلاثة لكل قيمة، ومفتاح أجنبي مركّب لكلٍ منها: لا يمكن ربط قيمة بسجل متجر آخر
-- ولا بخانة متجر آخر، وتُحذف القيم مع سجلها أو خانتها تلقائياً.
CREATE TABLE custom_field_values (
  tenant_id   uuid NOT NULL,
  field_id    uuid NOT NULL,
  template_id uuid,
  variant_id  uuid,
  location_id uuid,
  value       jsonb NOT NULL CHECK (jsonb_typeof(value) IN ('string', 'number', 'boolean')),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, field_id) REFERENCES tenant_custom_fields (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, template_id) REFERENCES product_templates (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT custom_field_values_one_record CHECK (num_nonnulls(template_id, variant_id, location_id) = 1)
);
CREATE UNIQUE INDEX custom_field_values_template_uk ON custom_field_values (tenant_id, field_id, template_id) WHERE template_id IS NOT NULL;
CREATE UNIQUE INDEX custom_field_values_variant_uk  ON custom_field_values (tenant_id, field_id, variant_id)  WHERE variant_id IS NOT NULL;
CREATE UNIQUE INDEX custom_field_values_location_uk ON custom_field_values (tenant_id, field_id, location_id) WHERE location_id IS NOT NULL;
CREATE INDEX custom_field_values_template_idx ON custom_field_values (tenant_id, template_id) WHERE template_id IS NOT NULL;
CREATE INDEX custom_field_values_variant_idx  ON custom_field_values (tenant_id, variant_id)  WHERE variant_id IS NOT NULL;
CREATE INDEX custom_field_values_location_idx ON custom_field_values (tenant_id, location_id) WHERE location_id IS NOT NULL;

CREATE TRIGGER custom_field_values_touch BEFORE UPDATE ON custom_field_values
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- القيمة تُكتب فقط لخانة مفعّلة، وفي عمود السجل الذي يطابق نموذج الخانة
CREATE OR REPLACE FUNCTION app.check_custom_value() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_form   text;
  v_active boolean;
  v_type   text;
BEGIN
  SELECT form, active, type INTO v_form, v_active, v_type
    FROM tenant_custom_fields WHERE tenant_id = NEW.tenant_id AND id = NEW.field_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'custom field not found for this store' USING ERRCODE = 'W0027';
  END IF;
  IF NOT v_active THEN
    RAISE EXCEPTION 'custom field is archived' USING ERRCODE = 'W0027';
  END IF;
  IF (v_form = 'template' AND NEW.template_id IS NULL)
     OR (v_form = 'variant' AND NEW.variant_id IS NULL)
     OR (v_form = 'location' AND NEW.location_id IS NULL) THEN
    RAISE EXCEPTION 'custom field belongs to form %', v_form USING ERRCODE = 'W0027';
  END IF;
  -- حارس نوع أدنى في قاعدة البيانات (التحقق الكامل بالمدى والخيارات في طبقة الخدمة)
  IF (v_type IN ('number', 'integer') AND jsonb_typeof(NEW.value) <> 'number')
     OR (v_type = 'boolean' AND jsonb_typeof(NEW.value) <> 'boolean')
     OR (v_type IN ('text', 'date', 'select') AND jsonb_typeof(NEW.value) <> 'string') THEN
    RAISE EXCEPTION 'custom value type mismatch (%)', v_type USING ERRCODE = 'W0027';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER a1_custom_field_values_check BEFORE INSERT OR UPDATE ON custom_field_values
  FOR EACH ROW EXECUTE FUNCTION app.check_custom_value();
-- المتجر المنتهي للقراءة فقط (يسبق كل فحص آخر)
CREATE TRIGGER a00_trial_custom_field_values BEFORE INSERT OR UPDATE OR DELETE ON custom_field_values
  FOR EACH ROW EXECUTE FUNCTION app.require_active_trial();

-- ═══════════════ 4) RLS والتدقيق والصلاحيات ═══════════════
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tenant_field_settings', 'tenant_custom_fields', 'custom_field_values'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app.audit_row()',
                   t || '_audit', t);
  END LOOP;
  -- التعريفات: المتجر يقرأ ما يخصه فقط؛ مالك المنصة (مالك الجداول) وحده يكتب
  FOREACH t IN ARRAY ARRAY['tenant_field_settings', 'tenant_custom_fields'] LOOP
    EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING (tenant_id = app.current_tenant_id())', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (current_user = %L) WITH CHECK (current_user = %L)',
                   t || '_admin', t, current_user, current_user);
  END LOOP;
  -- القيم: يكتبها أعضاء المتجر داخل سياقه؛ مالك المنصة يقرأ فقط (عدد القيم قبل حذف خانة)
  EXECUTE 'CREATE POLICY tenant_isolation ON custom_field_values USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())';
  EXECUTE format('CREATE POLICY custom_field_values_platform_read ON custom_field_values FOR SELECT USING (current_user = %L)', current_user);
END
$$;

GRANT SELECT ON tenant_field_settings, tenant_custom_fields TO warehouse_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON custom_field_values TO warehouse_app;
