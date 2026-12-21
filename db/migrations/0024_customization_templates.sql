-- 0024: قوالب تخصيص على مستوى المنصة (لوحة مالك المنصة): لقطة إعدادات جاهزة
-- (خانات + خانات مخصصة + ميزات) تُحفظ من متجر وتُطبَّق على غيره عبر مسودة تُراجع قبل النشر.
-- القالب لا يخص متجراً بعينه، ولا يقرؤه أي عميل: مالك الجداول وحده (RLS + FORCE).

CREATE TABLE customization_templates (
  id          uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  description text CHECK (description IS NULL OR length(description) <= 300),
  -- القطاعات التي أُخذ القالب منها (للعرض: يناسب المتاجر ذات القطاعات نفسها)
  sectors     text[] NOT NULL DEFAULT '{}',
  snapshot    jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  actor       text CHECK (actor IS NULL OR length(actor) <= 320),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX customization_templates_name_uk ON customization_templates (lower(btrim(name)));

CREATE TRIGGER customization_templates_touch BEFORE UPDATE ON customization_templates
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE customization_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE customization_templates FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  EXECUTE format('CREATE POLICY customization_templates_admin ON customization_templates FOR ALL USING (current_user = %L) WITH CHECK (current_user = %L)',
                 current_user, current_user);
END
$$;
REVOKE ALL ON customization_templates FROM PUBLIC;
