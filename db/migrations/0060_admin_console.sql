-- 0060: غرفة التحكم (لوحة مالك المنصة بالكلام):
--   1) customer_no        : رقم ثابت لكل زبون («زبون رقم 1»). يُعطى مرة واحدة ولا يُعاد استعماله بعد حذف متجر،
--                           فلا يصبح «زبون 3» متجراً آخر أبداً.
--   2) ميزة لفترة محدودة  : tenant_features.expires_at + revert_to. بعد الموعد تعود الميزة إلى حالتها السابقة
--                           وحدها، في الواجهة وفي مشغّلات قاعدة البيانات معاً.
--   3) مراجعات الأوامر    : نوع «command» ونص الجملة التي قيلت.
--   4) customer_requests  : دفتر طلبات الميزات غير الموجودة، باسم الزبون.
--   5) customer_log       : ما حدث مع الزبون خارج التخصيص (تجديد، إيقاف، تمديد تجربة، طلب، رسالة).
--   6) customer_contacts  : رقم واتساب لكل زبون (رسالة جاهزة بعد كل تغيير، يرسلها مالك المنصة بنفسه).
-- العزل: 4 و5 و6 لمالك الجداول وحده (RLS + FORCE، بلا أي صلاحية لدور التطبيق).

-- ═══════════════ 1) رقم الزبون ═══════════════
ALTER TABLE tenants ADD COLUMN customer_no integer;

-- المتاجر الموجودة تُرقَّم بترتيب إنشائها
UPDATE tenants t SET customer_no = n.no
  FROM (SELECT id, (row_number() OVER (ORDER BY created_at, id))::int AS no FROM tenants) n
 WHERE n.id = t.id;

ALTER TABLE tenants ALTER COLUMN customer_no SET NOT NULL;
ALTER TABLE tenants ADD CONSTRAINT tenants_customer_no_uk UNIQUE (customer_no);
DO $$
DECLARE
  v_next int;
BEGIN
  SELECT coalesce(max(customer_no), 0) + 1 INTO v_next FROM tenants;
  -- ALWAYS: لا يستطيع أي مسار إنشاء أن يختار الرقم بنفسه
  EXECUTE format('ALTER TABLE tenants ALTER COLUMN customer_no ADD GENERATED ALWAYS AS IDENTITY (START WITH %s)', v_next);
END
$$;

-- ═══════════════ 2) ميزة لفترة محدودة ═══════════════
ALTER TABLE tenant_features
  ADD COLUMN expires_at timestamptz,
  -- حالة الميزة بعد الموعد؛ NULL مع expires_at = تعود إلى افتراضيها (كأن السطر غير موجود)
  ADD COLUMN revert_to  boolean,
  ADD CONSTRAINT tenant_features_revert_needs_expiry CHECK (revert_to IS NULL OR expires_at IS NOT NULL);

-- الأسطر السارية الآن: ما انتهى موعده يظهر بحالته بعد الموعد، أو لا يظهر إن كان يعود إلى الافتراضي.
-- security_invoker: تُطبَّق سياسات tenant_features على من يقرأ (دور التطبيق يرى متجره فقط).
CREATE VIEW tenant_features_now WITH (security_invoker = true) AS
  SELECT tenant_id, feature,
         CASE WHEN expires_at IS NOT NULL AND expires_at <= now() THEN revert_to ELSE enabled END AS enabled,
         CASE WHEN expires_at > now() THEN expires_at END AS expires_at,
         CASE WHEN expires_at > now() THEN revert_to END AS revert_to
    FROM tenant_features
   WHERE NOT (expires_at IS NOT NULL AND expires_at <= now() AND revert_to IS NULL);
GRANT SELECT ON tenant_features_now TO warehouse_app;

-- الفرض في قاعدة البيانات (W0017) يقرأ الحالة السارية نفسها
CREATE OR REPLACE FUNCTION app.feature_enabled(p_feature text) RETURNS boolean
LANGUAGE sql STABLE
AS $$
  SELECT coalesce(
    (SELECT enabled FROM tenant_features_now WHERE tenant_id = app.current_tenant_id() AND feature = p_feature),
    true)
$$;

-- ═══════════════ 3) مراجعات الأوامر ═══════════════
ALTER TABLE tenant_customization_revisions DROP CONSTRAINT tenant_customization_revisions_kind_check;
ALTER TABLE tenant_customization_revisions
  ADD CONSTRAINT tenant_customization_revisions_kind_check
    CHECK (kind IN ('fields', 'custom_field', 'feature', 'restore', 'publish', 'template', 'copy', 'import', 'command', 'expiry')),
  ADD COLUMN command text CHECK (command IS NULL OR length(command) BETWEEN 1 AND 500);

-- ═══════════════ 4) دفتر الطلبات ═══════════════
CREATE TABLE customer_requests (
  id          uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  -- كما قالها مالك المنصة، ومفتاح موحَّد لتجميع الطلب نفسه من عدة زبائن
  title       text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  topic       text NOT NULL CHECK (length(topic) BETWEEN 1 AND 120),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'planned', 'done', 'declined')),
  command     text CHECK (command IS NULL OR length(command) <= 500),
  actor       text CHECK (actor IS NULL OR length(actor) <= 320),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
-- الطلب نفسه لا يتكرر للزبون ما دام مفتوحاً
CREATE UNIQUE INDEX customer_requests_open_uk ON customer_requests (tenant_id, topic) WHERE status IN ('open', 'planned');
CREATE INDEX customer_requests_topic_idx ON customer_requests (topic) WHERE status IN ('open', 'planned');
CREATE TRIGGER customer_requests_touch BEFORE UPDATE ON customer_requests
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- ═══════════════ 5) سجل الزبون ═══════════════
CREATE TABLE customer_log (
  id         uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('billing', 'request', 'message', 'note')),
  summary    text NOT NULL CHECK (length(summary) BETWEEN 1 AND 300),
  command    text CHECK (command IS NULL OR length(command) <= 500),
  data       jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(data) = 'object'),
  actor      text CHECK (actor IS NULL OR length(actor) <= 320),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_log_time_idx ON customer_log (tenant_id, created_at DESC);

CREATE OR REPLACE FUNCTION app.forbid_customer_log_update() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'customer_log is append-only' USING ERRCODE = 'W0004';
END
$$;
CREATE TRIGGER customer_log_append_only BEFORE UPDATE ON customer_log
  FOR EACH ROW EXECUTE FUNCTION app.forbid_customer_log_update();

-- ═══════════════ 6) تواصل الزبون ═══════════════
CREATE TABLE customer_contacts (
  tenant_id  uuid NOT NULL PRIMARY KEY REFERENCES tenants (id) ON DELETE CASCADE,
  whatsapp   text CHECK (whatsapp IS NULL OR whatsapp ~ '^[0-9]{10,15}$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER customer_contacts_touch BEFORE UPDATE ON customer_contacts
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- ═══════════════ RLS: مالك المنصة وحده ═══════════════
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customer_requests', 'customer_log', 'customer_contacts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (current_user = %L) WITH CHECK (current_user = %L)',
                   t || '_admin', t, current_user, current_user);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC', t);
  END LOOP;
END
$$;
