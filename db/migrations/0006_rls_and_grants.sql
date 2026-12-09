-- 0006: عزل المستأجرين (RLS + FORCE) وصلاحيات دور التطبيق وتهيئة المستأجر.

-- ── RLS ──
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenants
  USING (id = app.current_tenant_id())
  WITH CHECK (id = app.current_tenant_id());

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'product_templates', 'product_variants', 'kit_components',
    'stock_locations', 'stock_items', 'stock_movements'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (tenant_id = app.current_tenant_id())
         WITH CHECK (tenant_id = app.current_tenant_id())', t);
  END LOOP;
END
$$;

-- ── تهيئة متجر جديد مع مواقعه الافتراضية (أطراف القيد المزدوج) ──
-- SECURITY DEFINER لأن المتجر لا يملك سياقاً قبل إنشائه. تضبط سياق المستأجر الجديد للمعاملة.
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
  v_id uuid := gen_random_uuid();
BEGIN
  PERFORM set_config('app.current_tenant_id', v_id::text, true);
  INSERT INTO tenants (id, slug, name, sectors, primary_sector)
  VALUES (v_id, p_slug, p_name, p_sectors, coalesce(p_primary_sector, p_sectors[1]));
  INSERT INTO stock_locations (tenant_id, code, name, kind) VALUES
    (v_id, 'SUPPLIER', 'الموردون',        'supplier'),
    (v_id, 'CUSTOMER', 'العملاء',         'customer'),
    (v_id, 'ADJUST',   'تسويات الجرد',    'adjustment'),
    (v_id, 'TRANSIT',  'بضاعة في الطريق', 'transit');
  RETURN v_id;
END
$$;

-- ── الصلاحيات: الدور لا يملك الجداول، ولا يعدّل الأرصدة ولا الدفتر ──
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO warehouse_app;
GRANT USAGE ON SCHEMA public TO warehouse_app;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.current_tenant_id()   TO warehouse_app;
GRANT EXECUTE ON FUNCTION app.set_tenant(uuid)      TO warehouse_app;
GRANT EXECUTE ON FUNCTION app.create_tenant(text, text, text[], text) TO warehouse_app;
GRANT EXECUTE ON FUNCTION app.record_count(uuid, uuid, numeric, text, text, text, text, text) TO warehouse_app;
-- دوال الـ triggers تُنفَّذ ضمن trigger فقط؛ post_stock_delta غير متاحة للاستدعاء المباشر.

GRANT SELECT, UPDATE (name, settings, sectors, primary_sector) ON tenants TO warehouse_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON product_templates, product_variants, kit_components TO warehouse_app;
GRANT SELECT, INSERT, UPDATE ON stock_locations TO warehouse_app;
GRANT SELECT, INSERT ON stock_movements TO warehouse_app;   -- إلحاق فقط
GRANT SELECT ON stock_items TO warehouse_app;               -- قراءة فقط: الرصيد يتغير عبر الحركات
GRANT SELECT ON stock_ledger_discrepancies TO warehouse_app;
