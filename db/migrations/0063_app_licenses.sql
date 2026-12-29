-- 0063: تطبيقات سطح المكتب (تعمل بلا إنترنت) والتجربة المجانية ثلاثة أيام.
--   1) app_licenses : سطر لكل نسخة تطبيق، بأحد طريقين:
--      • تجربة: يبدؤها التطبيق وحده عند أول تشغيل، بلا بريد (email فارغ). مرة واحدة لكل جهاز (trial_device لا يُمحى)،
--        فمسح البرنامج وتثبيته من جديد لا يعطي أياماً جديدة.
--      • مفعّلة: بريد وكلمة مرور ينشئهما مالك المنصة وحده، ومعهما قراره: مدة محددة أو دائمة (days فارغ).
--      كلمة المرور لا تُحفظ نصاً، وتعمل على أول جهاز يُدخلها. الجهاز نفسه يستطيع إعادة المحاولة.
--   2) المواقع     : مدة التجربة للمتاجر الجديدة 3 أيام. المتاجر الموجودة تبقى على موعدها.
-- العزل: لمالك الجداول وحده (RLS + FORCE، بلا أي صلاحية لدور التطبيق).

CREATE TABLE app_licenses (
  id             uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  app            text NOT NULL CHECK (app IN ('warehouse', 'accounting')),
  email          text CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 320),
  password_hash  text,
  customer_name  text NOT NULL CHECK (length(btrim(customer_name)) BETWEEN 1 AND 120),
  store_name     text NOT NULL CHECK (length(btrim(store_name)) BETWEEN 1 AND 120),
  whatsapp       text CHECK (whatsapp IS NULL OR whatsapp ~ '^[0-9]{7,15}$'),
  plan           text NOT NULL DEFAULT 'trial' CHECK (plan IN ('trial', 'pro')),
  suspended      boolean NOT NULL DEFAULT false,
  -- مدة ما لم يُفعَّل بعد: تبدأ من أول تفعيل. فارغ = دائمة
  days           integer CHECK (days BETWEEN 1 AND 3650),
  -- 9999-12-31 = دائمة
  expires_at     timestamptz,
  activated_at   timestamptz,
  device_id      text CHECK (length(device_id) BETWEEN 32 AND 128),
  device_name    text CHECK (length(device_name) <= 120),
  trial_device   text CHECK (length(trial_device) BETWEEN 32 AND 128),
  last_seen_at   timestamptz,
  actor          text CHECK (length(actor) <= 320),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT app_licenses_device_needs_activation CHECK (device_id IS NULL OR (activated_at IS NOT NULL AND expires_at IS NOT NULL)),
  CONSTRAINT app_licenses_login CHECK ((email IS NULL) = (password_hash IS NULL)),
  CONSTRAINT app_licenses_origin CHECK (email IS NOT NULL OR trial_device IS NOT NULL),
  CONSTRAINT app_licenses_email_uk UNIQUE (app, email),
  CONSTRAINT app_licenses_trial_uk UNIQUE (app, trial_device)
);
CREATE TRIGGER app_licenses_touch BEFORE UPDATE ON app_licenses
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE app_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_licenses FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  EXECUTE format('CREATE POLICY app_licenses_admin ON app_licenses FOR ALL USING (current_user = %L) WITH CHECK (current_user = %L)', current_user, current_user);
END
$$;
REVOKE ALL ON app_licenses FROM PUBLIC;

UPDATE platform_settings SET value = '3', updated_at = now() WHERE key = 'trial_days';
