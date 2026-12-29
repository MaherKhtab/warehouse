-- 0071: غرفة التحكم تدير التطبيقات كما تدير المواقع.
--   app_licenses : رقم ثابت لكل زبون تطبيق، وميزاته، ورسالة تظهر داخل تطبيقه، وإصدار تطبيقه ونوع جهازه.
--                  control_rev يزيد مع كل تغيير، وapplied_rev ما أكد الجهاز أنه وصله (يصل عند اتصاله بالإنترنت).
--                  trial_hardware: هوية عتاد الجهاز، تبقى بعد إعادة ضبط المصنع وفي النسخ المكررة من التطبيق.
--   app_license_log : ما فعله مالك المنصة وما فعله التطبيق (تجربة، تفعيل…).
-- بيانات المحل نفسها (مبيعاته وزبائنه) تبقى على جهازه، ولا يُرسل منها شيء.
ALTER TABLE app_licenses
  ADD COLUMN no          integer GENERATED ALWAYS AS IDENTITY,
  ADD COLUMN features    jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(features) = 'object'),
  ADD COLUMN notice      text CHECK (length(btrim(notice)) BETWEEN 1 AND 500),
  ADD COLUMN notice_at   timestamptz,
  ADD COLUMN control_rev integer NOT NULL DEFAULT 0,
  ADD COLUMN applied_rev integer NOT NULL DEFAULT 0,
  ADD COLUMN app_version text CHECK (length(app_version) <= 20),
  ADD COLUMN platform    text CHECK (platform IN ('windows', 'android')),
  ADD COLUMN trial_hardware text CHECK (length(trial_hardware) BETWEEN 32 AND 128),
  ADD CONSTRAINT app_licenses_no_uk UNIQUE (no),
  ADD CONSTRAINT app_licenses_notice_dated CHECK ((notice IS NULL) = (notice_at IS NULL));

CREATE INDEX app_licenses_hardware_idx ON app_licenses (app, trial_hardware) WHERE trial_hardware IS NOT NULL;
CREATE INDEX app_licenses_whatsapp_idx ON app_licenses (app, whatsapp) WHERE whatsapp IS NOT NULL;

CREATE TABLE app_license_log (
  id         uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  license_id uuid NOT NULL REFERENCES app_licenses (id) ON DELETE CASCADE,
  text       text NOT NULL CHECK (length(text) BETWEEN 1 AND 600),
  -- فارغ = التطبيق نفسه
  actor      text CHECK (length(actor) <= 320),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX app_license_log_license_idx ON app_license_log (license_id, created_at DESC);

ALTER TABLE app_license_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_license_log FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  EXECUTE format('CREATE POLICY app_license_log_admin ON app_license_log FOR ALL USING (current_user = %L) WITH CHECK (current_user = %L)', current_user, current_user);
END
$$;
REVOKE ALL ON app_license_log FROM PUBLIC;
