-- 0017: سجل تغييرات الأسعار (للإلحاق فقط) — أساس «تعديل الأسعار جماعياً» وعرض السعر السابق مشطوباً.
--   - كل تغيير لسعر نسخة يُسجَّل تلقائياً بمشغّل في قاعدة البيانات (لا يعتمد على الواجهة): السعر الفعلي القديم
--     (سعر النسخة أو سعر القالب الموروث) والجديد، ومن غيّره، وسبب اختياري يمرَّر بـ set_config('app.price_reason').
--   - عزل المتجر بـ RLS + FORCE، ولا تعديل ولا حذف للسجل، وحارس الاشتراك/التجربة كبقية جداول العمل.

CREATE TABLE price_changes (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  variant_id uuid NOT NULL,
  old_price  numeric(14, 4) NOT NULL CHECK (old_price >= 0),
  new_price  numeric(14, 4) NOT NULL CHECK (new_price >= 0),
  reason     text CHECK (reason IS NULL OR length(reason) <= 200),
  changed_by text DEFAULT app.current_user_id(),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX price_changes_variant_idx ON price_changes (tenant_id, variant_id, changed_at DESC);

ALTER TABLE price_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_changes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON price_changes
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

-- للإلحاق فقط (نفس رمز خطأ الدفتر W0004)
CREATE OR REPLACE FUNCTION app.forbid_price_change_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'price_changes is append-only' USING ERRCODE = 'W0004';
END
$$;
CREATE TRIGGER price_changes_append_only BEFORE UPDATE OR DELETE ON price_changes
  FOR EACH ROW EXECUTE FUNCTION app.forbid_price_change_mutation();

-- متجر موقوف أو انتهت تجربته: لا كتابة (كبقية جداول العمل منذ 0014/0016)
CREATE TRIGGER a00_trial_price_changes BEFORE INSERT ON price_changes
  FOR EACH ROW EXECUTE FUNCTION app.require_active_trial();

-- التسجيل التلقائي: أي تغيير فعلي لسعر النسخة (بأي مسار) يكتب سطراً في السجل.
-- يعمل بصلاحية المستدعي (دور التطبيق) فتسري RLS على الإدراج نفسه.
CREATE OR REPLACE FUNCTION app.log_price_change() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  base numeric;
BEGIN
  SELECT t.base_price INTO base FROM product_templates t
   WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.template_id;
  IF coalesce(OLD.price, base) IS DISTINCT FROM coalesce(NEW.price, base) THEN
    INSERT INTO price_changes (tenant_id, variant_id, old_price, new_price, reason)
    VALUES (NEW.tenant_id, NEW.id, coalesce(OLD.price, base, 0), coalesce(NEW.price, base, 0),
            nullif(current_setting('app.price_reason', true), ''));
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER product_variants_price_log AFTER UPDATE OF price ON product_variants
  FOR EACH ROW EXECUTE FUNCTION app.log_price_change();

GRANT SELECT, INSERT ON price_changes TO warehouse_app;
