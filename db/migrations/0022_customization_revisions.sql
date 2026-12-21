-- 0022: سجل تغييرات تخصيص كل متجر (لوحة مالك المنصة) مع التراجع.
--   كل تعديل إداري على خانات المتجر أو خاناته المخصصة أو ميزاته يُسجَّل كمراجعة واحدة:
--   لقطة الإعدادات قبل التغيير وبعده (before/after) ووصف عربي للتغييرات ومن قام بها.
--   التراجع = تطبيق لقطة before لمراجعة ما، ويُسجَّل هو أيضاً كمراجعة جديدة (لا يُمحى التاريخ).
-- العزل: tenant_id في كل صف، RLS + FORCE، ومالك الجداول (اتصال /admin) وحده يقرأ ويكتب؛
-- لا صلاحية لدور التطبيق على الجدول إطلاقاً.

CREATE TABLE tenant_customization_revisions (
  id         uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  seq        integer NOT NULL CHECK (seq > 0),
  kind       text NOT NULL CHECK (kind IN ('fields', 'custom_field', 'feature', 'restore', 'publish', 'template', 'copy', 'import')),
  summary    text NOT NULL CHECK (length(summary) BETWEEN 1 AND 300),
  changes    jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(changes) = 'array'),
  before     jsonb NOT NULL CHECK (jsonb_typeof(before) = 'object'),
  after      jsonb NOT NULL CHECK (jsonb_typeof(after) = 'object'),
  actor      text CHECK (actor IS NULL OR length(actor) <= 320),
  -- للاستعادة: المراجعة التي أُعيدت حالتها
  restored_from uuid REFERENCES tenant_customization_revisions (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_customization_revisions_seq_uk UNIQUE (tenant_id, seq)
);
CREATE INDEX tenant_customization_revisions_time_idx ON tenant_customization_revisions (tenant_id, created_at DESC);

-- السجل للإلحاق فقط: لا تعديل لمراجعة بعد كتابتها (الحذف يحدث فقط مع حذف المتجر نفسه)
CREATE OR REPLACE FUNCTION app.forbid_revision_update() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- ON DELETE SET NULL على restored_from هو التعديل الوحيد المسموح
  IF NEW.restored_from IS NULL AND OLD.restored_from IS NOT NULL
     AND (to_jsonb(NEW) - 'restored_from') = (to_jsonb(OLD) - 'restored_from') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'customization revisions are append-only' USING ERRCODE = 'W0004';
END
$$;
CREATE TRIGGER tenant_customization_revisions_append_only BEFORE UPDATE ON tenant_customization_revisions
  FOR EACH ROW EXECUTE FUNCTION app.forbid_revision_update();

ALTER TABLE tenant_customization_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_customization_revisions FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  EXECUTE format('CREATE POLICY tenant_customization_revisions_admin ON tenant_customization_revisions FOR ALL USING (current_user = %L) WITH CHECK (current_user = %L)',
                 current_user, current_user);
END
$$;
REVOKE ALL ON tenant_customization_revisions FROM PUBLIC;
