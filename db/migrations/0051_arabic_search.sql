-- 0051: توحيد النص العربي للبحث (المساعد الصوتي والبحث الشامل) — مطابق لـ normalizeArabic في src/lib/voice/interpret.ts:
-- حذف التشكيل والتطويل، توحيد الألف والياء والتاء المربوطة والهمزات، الأرقام الهندية، والأحرف الصغيرة.
CREATE OR REPLACE FUNCTION app.ar_norm(p text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT lower(regexp_replace(
           translate(regexp_replace(coalesce(p, ''), '[\u064B-\u065F\u0670\u0640]', '', 'g'),
                     'أإآٱىةؤئ٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', 'اااايهوي01234567890123456789'),
           '\s+', ' ', 'g'))
$$;

GRANT EXECUTE ON FUNCTION app.ar_norm(text) TO warehouse_app;
