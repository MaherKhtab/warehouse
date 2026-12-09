-- 0014: نافذة التجربة (10 أيام افتراضياً) مفروضة في قاعدة البيانات.
--   - كل متجر تجريبي جديد يحصل على trial_ends_at = الآن + عدد أيام التجربة (إعداد منصة يغيّره المالك فقط).
--   - بعد انتهائها: «قراءة فقط» — أي إدراج/تعديل/حذف في جداول العمل يُرفض (W0020)، والعرض والتقارير تعمل.
--   - مالك المنصة يلغي الحد لمتجر (plan = 'pro')، أو يمدده، أو ينهيه، أو يوقف فرض التجربة للجميع (trial_enforced).

-- ═══════════════ إعدادات المنصة (للمالك فقط) ═══════════════
CREATE TABLE platform_settings (
  key        text PRIMARY KEY CHECK (key ~ '^[a-z_]{2,40}$'),
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_settings FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  EXECUTE format('CREATE POLICY platform_settings_owner ON platform_settings FOR ALL USING (current_user = %L) WITH CHECK (current_user = %L)', current_user, current_user);
END
$$;
INSERT INTO platform_settings (key, value) VALUES ('trial_days', '10'), ('trial_enforced', 'true');

CREATE OR REPLACE FUNCTION app.platform_setting(p_key text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app, pg_temp
AS $$
  SELECT value FROM platform_settings WHERE key = p_key
$$;

-- ═══════════════ نهاية التجربة لكل متجر ═══════════════
ALTER TABLE tenants ADD COLUMN trial_ends_at timestamptz;
-- المتاجر التجريبية الموجودة تبدأ نافذة كاملة من الآن (لا يُفاجأ أحد بإغلاق فوري)
UPDATE tenants SET trial_ends_at = now() + make_interval(days => 10) WHERE plan = 'trial';

CREATE OR REPLACE FUNCTION app.default_trial_end() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app, pg_temp
AS $$
BEGIN
  IF NEW.plan = 'trial' AND NEW.trial_ends_at IS NULL THEN
    NEW.trial_ends_at := now() + make_interval(days => coalesce((app.platform_setting('trial_days'))::text::int, 10));
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER tenants_trial_default BEFORE INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.default_trial_end();

-- حالة التجربة للمتجر الحالي (للواجهة): الخطة، موعد الانتهاء، هل الفرض مفعّل، وهل انتهت
CREATE OR REPLACE FUNCTION app.trial_state()
RETURNS TABLE (plan text, ends_at timestamptz, enforced boolean, expired boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app, pg_temp
AS $$
  SELECT t.plan, t.trial_ends_at,
         coalesce((app.platform_setting('trial_enforced'))::text::boolean, true),
         coalesce((app.platform_setting('trial_enforced'))::text::boolean, true)
           AND t.plan = 'trial' AND t.trial_ends_at IS NOT NULL AND now() >= t.trial_ends_at
    FROM tenants t WHERE t.id = app.current_tenant_id()
$$;

-- حارس «قراءة فقط» بعد انتهاء التجربة
CREATE OR REPLACE FUNCTION app.require_active_trial() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF coalesce((SELECT expired FROM app.trial_state()), false) THEN
    RAISE EXCEPTION 'trial period has ended; store is read-only' USING ERRCODE = 'W0020';
  END IF;
  RETURN coalesce(NEW, OLD);
END
$$;

-- البادئة a00_ : يسبق فحص الميزات وكل فحص آخر (مشغّلات BEFORE تعمل بترتيب الأسماء)
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'stock_movements', 'stock_operations', 'product_templates', 'product_variants', 'kit_components', 'stock_locations',
    'stock_holds', 'reservations', 'receiving_orders', 'receiving_lines', 'rma_orders', 'rma_lines', 'shipments', 'shipment_lines',
    'pick_lists', 'pick_lines', 'cycle_counts', 'cycle_count_lines', 'pick_waves', 'carriers', 'outbound_shipments', 'packages',
    'package_lines', 'variant_uoms', 'replenishment_rules', 'warehouse_tasks', 'dock_doors', 'dock_appointments', 'clients',
    'billing_rates', 'billing_statements', 'webhook_endpoints'
  ] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app.require_active_trial()',
                   'a00_trial_' || t, t);
  END LOOP;
END
$$;
-- مفاتيح API: الإنشاء فقط (استخدام المفتاح للقراءة بعد الانتهاء مسموح؛ المحلّل يحدّث last_used_at)
CREATE TRIGGER a00_trial_api_keys BEFORE INSERT ON api_keys FOR EACH ROW EXECUTE FUNCTION app.require_active_trial();
-- إضافة أعضاء جدد للمتجر المنتهي
CREATE TRIGGER a00_trial_memberships BEFORE INSERT ON memberships FOR EACH ROW EXECUTE FUNCTION app.require_active_trial();

GRANT EXECUTE ON FUNCTION app.trial_state() TO warehouse_app;
REVOKE EXECUTE ON FUNCTION app.platform_setting(text) FROM PUBLIC;
