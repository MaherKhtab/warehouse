-- 0023: مسودة تخصيص لكل متجر (لوحة مالك المنصة): التعديلات تُجمع في مسودة لا يراها العميل،
-- ثم تُنشر دفعة واحدة (وتُسجَّل مراجعةً في tenant_customization_revisions) أو تُتجاهل.
--   snapshot : الإعدادات كما ستصبح بعد النشر.
--   base     : الإعدادات الحية عند بدء المسودة (لكشف تغيّر الحي في الأثناء).
-- العزل: مسودة واحدة لكل متجر، RLS + FORCE، ومالك الجداول وحده يقرأ ويكتب.

CREATE TABLE tenant_customization_drafts (
  tenant_id  uuid NOT NULL PRIMARY KEY REFERENCES tenants (id) ON DELETE CASCADE,
  snapshot   jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  base       jsonb NOT NULL CHECK (jsonb_typeof(base) = 'object'),
  actor      text CHECK (actor IS NULL OR length(actor) <= 320),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER tenant_customization_drafts_touch BEFORE UPDATE ON tenant_customization_drafts
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE tenant_customization_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_customization_drafts FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  EXECUTE format('CREATE POLICY tenant_customization_drafts_admin ON tenant_customization_drafts FOR ALL USING (current_user = %L) WITH CHECK (current_user = %L)',
                 current_user, current_user);
END
$$;
REVOKE ALL ON tenant_customization_drafts FROM PUBLIC;
