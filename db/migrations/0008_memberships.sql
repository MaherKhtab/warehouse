-- 0008: عضوية المستخدمين في المتاجر + ربط سياق الجلسة الموثّقة بـ RLS.
--   - Better Auth يملك الهوية فقط (مخطط auth). العضوية والصلاحيات هنا تحت RLS.
--   - app.enter_tenant يتحقق من العضوية داخل قاعدة البيانات قبل ضبط المتجر، في كل معاملة.
--   - الأدوار: owner (كل شيء) / manager (الكتالوج والمواقع والمخزون) / staff (الحركات المخزنية).

-- ── دور اتصال Better Auth: مخطط auth فقط، بلا أي وصول لبيانات المتاجر ──
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'warehouse_auth') THEN
    CREATE ROLE warehouse_auth NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

REVOKE ALL ON SCHEMA auth FROM PUBLIC;
GRANT USAGE ON SCHEMA auth TO warehouse_auth;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA auth TO warehouse_auth;

-- الدوال الجديدة في app لا تُنفَّذ افتراضياً من PUBLIC
ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- ── المستخدم الحالي (من الجلسة الموثّقة على الخادم) ──
CREATE OR REPLACE FUNCTION app.current_user_id() RETURNS text
LANGUAGE sql STABLE
AS $$
  SELECT nullif(current_setting('app.current_user_id', true), '')
$$;

-- ── العضوية ──
CREATE TABLE memberships (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  user_id    text NOT NULL REFERENCES auth."user" (id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('owner', 'manager', 'staff')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);

CREATE INDEX memberships_user_idx ON memberships (user_id, tenant_id);

-- دور المستخدم الحالي في المتجر الحالي (NULL إن لم يكن عضواً).
CREATE OR REPLACE FUNCTION app.current_member_role() RETURNS text
LANGUAGE sql STABLE
AS $$
  SELECT role FROM memberships
   WHERE tenant_id = app.current_tenant_id() AND user_id = app.current_user_id()
$$;

-- متجر بلا أعضاء: يُسمح فقط بإضافة أول مالك (أثناء إنشاء المتجر).
CREATE OR REPLACE FUNCTION app.tenant_has_no_members(p_tenant_id uuid) RETURNS boolean
LANGUAGE sql STABLE
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM memberships WHERE tenant_id = p_tenant_id)
$$;

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;

-- القراءة: أعضاء المتجر الحالي، أو عضويات المستخدم نفسه (لقائمة متاجره).
CREATE POLICY memberships_select ON memberships FOR SELECT
  USING (tenant_id = app.current_tenant_id() OR user_id = app.current_user_id());

-- الإضافة: المالك فقط، أو المستخدم نفسه كأول مالك لمتجر جديد بلا أعضاء.
CREATE POLICY memberships_insert ON memberships FOR INSERT
  WITH CHECK (
    tenant_id = app.current_tenant_id()
    AND (
      app.current_member_role() = 'owner'
      OR (role = 'owner' AND user_id = app.current_user_id() AND app.tenant_has_no_members(tenant_id))
    )
  );

CREATE POLICY memberships_update ON memberships FOR UPDATE
  USING (tenant_id = app.current_tenant_id() AND app.current_member_role() = 'owner')
  WITH CHECK (tenant_id = app.current_tenant_id());

-- الحذف: المالك، أو العضو يغادر المتجر بنفسه.
CREATE POLICY memberships_delete ON memberships FOR DELETE
  USING (
    tenant_id = app.current_tenant_id()
    AND (app.current_member_role() = 'owner' OR user_id = app.current_user_id())
  );

-- لا يبقى متجر بلا مالك.
CREATE OR REPLACE FUNCTION app.protect_last_owner() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.role = 'owner' AND (TG_OP = 'DELETE' OR NEW.role <> 'owner') THEN
    IF NOT EXISTS (
      SELECT 1 FROM memberships
       WHERE tenant_id = OLD.tenant_id AND role = 'owner' AND user_id <> OLD.user_id
    ) THEN
      RAISE EXCEPTION 'a store must keep at least one owner' USING ERRCODE = 'W0008';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER memberships_last_owner
  BEFORE UPDATE OF role OR DELETE ON memberships
  FOR EACH ROW EXECUTE FUNCTION app.protect_last_owner();

-- ── الدخول إلى متجر: يتحقق من العضوية ثم يضبط السياق (محلي للمعاملة) ──
CREATE OR REPLACE FUNCTION app.enter_tenant(p_tenant_id uuid, p_user_id text) RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  v_role text;
BEGIN
  IF p_tenant_id IS NULL OR p_user_id IS NULL OR p_user_id = '' THEN
    RAISE EXCEPTION 'tenant and user are required' USING ERRCODE = '22004';
  END IF;
  PERFORM set_config('app.current_user_id', p_user_id, true);
  SELECT role INTO v_role FROM memberships WHERE tenant_id = p_tenant_id AND user_id = p_user_id;
  IF NOT FOUND THEN
    PERFORM set_config('app.current_tenant_id', '', true);
    RAISE EXCEPTION 'user is not a member of this store' USING ERRCODE = 'W0009';
  END IF;
  PERFORM set_config('app.current_tenant_id', p_tenant_id::text, true);
  RETURN v_role;
END
$$;

-- ── المتاجر: القراءة للأعضاء، والتعديل للمالك فقط ──
DROP POLICY tenant_isolation ON tenants;

CREATE POLICY tenants_select ON tenants FOR SELECT
  USING (
    id = app.current_tenant_id()
    OR EXISTS (SELECT 1 FROM memberships m WHERE m.tenant_id = tenants.id AND m.user_id = app.current_user_id())
  );

CREATE POLICY tenants_insert ON tenants FOR INSERT
  WITH CHECK (id = app.current_tenant_id());

CREATE POLICY tenants_update ON tenants FOR UPDATE
  USING (id = app.current_tenant_id() AND app.current_member_role() = 'owner')
  WITH CHECK (id = app.current_tenant_id());

-- ── إنشاء متجر: المستخدم الحالي (إن وُجد في السياق) يصبح مالكه ──
DROP FUNCTION app.create_tenant(text, text, text[], text);

CREATE OR REPLACE FUNCTION app.create_tenant(
  p_slug           text,
  p_name           text,
  p_sectors        text[],
  p_primary_sector text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_id    uuid := gen_random_uuid();
  v_owner text := app.current_user_id();
BEGIN
  PERFORM set_config('app.current_tenant_id', v_id::text, true);
  INSERT INTO tenants (id, slug, name, sectors, primary_sector)
  VALUES (v_id, p_slug, p_name, p_sectors, coalesce(p_primary_sector, p_sectors[1]));
  INSERT INTO stock_locations (tenant_id, code, name, kind) VALUES
    (v_id, 'SUPPLIER', 'الموردون',        'supplier'),
    (v_id, 'CUSTOMER', 'العملاء',         'customer'),
    (v_id, 'ADJUST',   'تسويات الجرد',    'adjustment'),
    (v_id, 'TRANSIT',  'بضاعة في الطريق', 'transit');
  IF v_owner IS NOT NULL THEN
    INSERT INTO memberships (tenant_id, user_id, role) VALUES (v_id, v_owner, 'owner');
  END IF;
  RETURN v_id;
END
$$;

-- ── دليل الأعضاء (الاسم والبريد من auth) لأعضاء المتجر الحالي فقط ──
CREATE OR REPLACE FUNCTION app.member_directory()
RETURNS TABLE (user_id text, name text, email text, role text, created_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
BEGIN
  IF app.current_member_role() IS NULL THEN
    RAISE EXCEPTION 'user is not a member of this store' USING ERRCODE = 'W0009';
  END IF;
  RETURN QUERY
    SELECT m.user_id, u.name, u.email, m.role, m.created_at
      FROM memberships m
      JOIN auth."user" u ON u.id = m.user_id
     WHERE m.tenant_id = app.current_tenant_id()
     ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, u.email;
END
$$;

-- ── إضافة عضو موجود بالبريد (للمالك فقط) ──
CREATE OR REPLACE FUNCTION app.add_member_by_email(p_email text, p_role text) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_user text;
BEGIN
  IF app.current_member_role() IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'only store owners can add members' USING ERRCODE = 'W0010';
  END IF;
  SELECT id INTO v_user FROM auth."user" WHERE lower(email) = lower(btrim(p_email));
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'no registered user with this email' USING ERRCODE = 'W0011';
  END IF;
  INSERT INTO memberships (tenant_id, user_id, role) VALUES (app.current_tenant_id(), v_user, p_role);
  RETURN v_user;
END
$$;

-- ── الصلاحيات ──
REVOKE EXECUTE ON FUNCTION app.protect_last_owner() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION app.create_tenant(text, text, text[], text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION app.member_directory() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION app.add_member_by_email(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION app.current_user_id()                        TO warehouse_app;
GRANT EXECUTE ON FUNCTION app.current_member_role()                    TO warehouse_app;
GRANT EXECUTE ON FUNCTION app.tenant_has_no_members(uuid)              TO warehouse_app;
GRANT EXECUTE ON FUNCTION app.enter_tenant(uuid, text)                 TO warehouse_app;
GRANT EXECUTE ON FUNCTION app.create_tenant(text, text, text[], text)  TO warehouse_app;
GRANT EXECUTE ON FUNCTION app.member_directory()                       TO warehouse_app;
GRANT EXECUTE ON FUNCTION app.add_member_by_email(text, text)          TO warehouse_app;

GRANT SELECT, INSERT, DELETE, UPDATE (role) ON memberships TO warehouse_app;
