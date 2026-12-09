-- 0015: قراءة فقط لمالك الجداول (لوحة /admin لمالك المنصة) على العضويات وملخص نشاط كل متجر.
--   - بدون هذه السياسات يرى اتصال الإدارة (warehouse_owner غير Superuser، FORCE RLS) صفر أعضاء وصفر نشاط في الإنتاج.
--   - SELECT فقط: لا يستطيع مالك المنصة تعديل بيانات العملاء من هذا الاتصال.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['memberships', 'product_variants', 'stock_movements'] LOOP
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (current_user = %L)', t || '_platform_read', t, current_user);
  END LOOP;
END
$$;
