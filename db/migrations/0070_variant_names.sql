-- 0070: اسم النسخة من خصائصها (اللون، المقاس، السعة) حين لا يكتبه المستخدم.
-- كانت النسخ المضافة من الواجهة بلا اسم، فيظهر لونان من الصنف نفسه بالاسم ذاته في الفواتير والقوائم والبحث.
-- النسخ القديمة تأخذ اسمها الآن، والجديدة عند الإضافة (src/core/presets/variant-name.ts بالقاعدة نفسها).
-- ما ورد في اسم الصنف لا يُكرَّر، وما له اسم مكتوب يبقى كما هو. الأسعار والأرصدة والرموز لا تُمس.

CREATE OR REPLACE FUNCTION app.variant_name_part(p_value text, p_template text) RETURNS text
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE
    WHEN nullif(btrim(p_value), '') IS NULL THEN NULL
    WHEN position(regexp_replace(btrim(p_value), '\s*(مم|سم|مل|لتر|كغ|غ|م|ميكرون)$', '') IN p_template) > 0 THEN NULL
    ELSE btrim(p_value)
  END
$$;

-- تهيئة آلية: بلا حارس الاشتراك (متجر انتهت تجربته تُصحَّح أسماؤه أيضاً) وبلا سطر تدقيق لكل نسخة.
ALTER TABLE product_variants DISABLE TRIGGER USER;
DO $$
DECLARE
  t uuid;
  v_prev text := current_setting('app.current_tenant_id', true);
BEGIN
  -- كل متجر في سياقه: مالك الجداول في الإنتاج ليس Superuser، والجدول تحت FORCE RLS
  FOR t IN SELECT id FROM tenants LOOP
    PERFORM set_config('app.current_tenant_id', t::text, true);
    UPDATE product_variants v
       SET name = left(x.name, 120)
      FROM (
        SELECT i.id, nullif(concat_ws(' ', app.variant_name_part(i.attributes ->> 'color', p.name), app.variant_name_part(i.attributes ->> 'size', p.name),
                                      app.variant_name_part(i.attributes ->> 'capacity', p.name)), '') AS name
          FROM product_variants i JOIN product_templates p ON p.tenant_id = i.tenant_id AND p.id = i.template_id
         WHERE i.tenant_id = t AND i.name IS NULL
      ) x
     WHERE v.tenant_id = t AND v.id = x.id AND x.name IS NOT NULL;
  END LOOP;
  PERFORM set_config('app.current_tenant_id', coalesce(v_prev, ''), true);
END
$$;
ALTER TABLE product_variants ENABLE TRIGGER USER;
DROP FUNCTION app.variant_name_part(text, text);
