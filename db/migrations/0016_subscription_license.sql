-- 0016: الاشتراك الشهري وترخيص الأوفلاين الدوري (35 يوماً).
--   - لكل متجر حالة اشتراك (active | trial | suspended | expired) وتاريخ انتهاء ترخيص (افتراضياً الآن + 35 يوماً).
--   - دور التطبيق لا يستطيع تعديل العمودين (منحة UPDATE على tenants محصورة بأعمدة أخرى منذ 0006):
--     التجديد والإيقاف لمالك المنصة فقط عبر اتصال مالك الجداول (سياسة tenants_admin من 0010).
--   - المتجر الموقوف أو منتهي الترخيص يصبح «قراءة فقط» داخل قاعدة البيانات (W0021) — فحتى مزامنة
--     طابور الأوفلاين لا تتجاوزه — والبيانات تبقى كما هي.

ALTER TABLE tenants
  ADD COLUMN subscription_status text NOT NULL DEFAULT 'trial'
    CHECK (subscription_status IN ('active', 'trial', 'suspended', 'expired')),
  ADD COLUMN license_expires_at timestamptz NOT NULL DEFAULT now() + interval '35 days';

-- المتاجر الحالية: المفعّلة (pro) مشتركة نشطة، والبقية في التجربة؛ والكل يبدأ دورة 35 يوماً كاملة من الآن.
UPDATE tenants SET subscription_status = CASE WHEN plan = 'pro' THEN 'active' ELSE 'trial' END;

-- حالة الترخيص الفعلية للمتجر الحالي: الحالة المخزنة، إلا أن تجاوز الموعد يجعلها 'expired' تلقائياً.
-- active = يُسمح بالكتابة وبإصدار شهادة أوفلاين جديدة.
CREATE OR REPLACE FUNCTION app.license_state()
RETURNS TABLE (status text, expires_at timestamptz, active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, app, pg_temp
AS $$
  SELECT CASE WHEN t.subscription_status IN ('active', 'trial') AND now() >= t.license_expires_at
              THEN 'expired' ELSE t.subscription_status END,
         t.license_expires_at,
         t.subscription_status IN ('active', 'trial') AND now() < t.license_expires_at
    FROM tenants t WHERE t.id = app.current_tenant_id()
$$;

-- حارس الكتابة نفسه (مشغّلات a00_trial_* على كل جداول العمل من 0014) يفحص الاشتراك أولاً ثم التجربة.
-- بلا سياق متجر (اتصال الإدارة/الترحيل) لا توجد صفوف → لا قفل.
CREATE OR REPLACE FUNCTION app.require_active_trial() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT coalesce((SELECT active FROM app.license_state()), true) THEN
    RAISE EXCEPTION 'subscription is suspended or expired; store is read-only' USING ERRCODE = 'W0021';
  END IF;
  IF coalesce((SELECT expired FROM app.trial_state()), false) THEN
    RAISE EXCEPTION 'trial period has ended; store is read-only' USING ERRCODE = 'W0020';
  END IF;
  RETURN coalesce(NEW, OLD);
END
$$;

GRANT EXECUTE ON FUNCTION app.license_state() TO warehouse_app;
-- تذكير: لا منحة UPDATE (subscription_status, license_expires_at) لدور التطبيق — مقصود.
