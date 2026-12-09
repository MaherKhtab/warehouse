-- 0010: خطة المتجر (trial / pro) وحدودها مفروضة داخل قاعدة البيانات، وطلبات الترقية.
--   - دور التطبيق لا يستطيع تغيير الخطة (صلاحية UPDATE على tenants لا تشمل عمود plan).
--   - تغييرها لمالك الجداول فقط (عملية الفوترة/الإدارة)، عبر سياسة RLS خاصة به.

ALTER TABLE tenants ADD COLUMN plan text NOT NULL DEFAULT 'trial' CHECK (plan IN ('trial', 'pro'));

-- مالك الجداول (عملية الإدارة/الفوترة) يرى ويعدّل المتاجر لتغيير الخطة.
-- الاسم يُلتقط وقت الترحيل (الترحيل يعمل بدور المالك)؛ في الإنتاج: warehouse_owner غير Superuser.
DO $$
BEGIN
  EXECUTE format(
    'CREATE POLICY tenants_admin ON tenants FOR ALL USING (current_user = %L) WITH CHECK (current_user = %L)',
    current_user, current_user
  );
END
$$;

-- خطة المتجر الحالي (NULL بلا سياق).
CREATE OR REPLACE FUNCTION app.current_plan() RETURNS text
LANGUAGE sql STABLE
AS $$
  SELECT plan FROM tenants WHERE id = app.current_tenant_id()
$$;

CREATE OR REPLACE FUNCTION app.plan_of(p_tenant_id uuid) RETURNS text
LANGUAGE sql STABLE
AS $$
  SELECT plan FROM tenants WHERE id = p_tenant_id
$$;

-- ── حد المستودعات الرئيسية: التجريبي = مستودع رئيسي واحد ──
CREATE OR REPLACE FUNCTION app.enforce_warehouse_limit() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.kind = 'warehouse'
     AND (TG_OP = 'INSERT' OR OLD.kind IS DISTINCT FROM 'warehouse')
     AND app.plan_of(NEW.tenant_id) = 'trial'
     AND EXISTS (SELECT 1 FROM stock_locations WHERE tenant_id = NEW.tenant_id AND kind = 'warehouse') THEN
    RAISE EXCEPTION 'plan limit: trial allows one main warehouse' USING ERRCODE = 'W0014';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER stock_locations_plan_limit
  BEFORE INSERT OR UPDATE OF kind ON stock_locations
  FOR EACH ROW EXECUTE FUNCTION app.enforce_warehouse_limit();

-- ── حد الفريق: التجريبي = المالك + عضو واحد ──
CREATE OR REPLACE FUNCTION app.enforce_member_limit() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- عضو موجود مسبقاً ليس "عضواً جديداً": يُترك لقيد المفتاح ليعطي رسالة "موجود مسبقاً" الدقيقة
  IF app.plan_of(NEW.tenant_id) = 'trial'
     AND NOT EXISTS (SELECT 1 FROM memberships WHERE tenant_id = NEW.tenant_id AND user_id = NEW.user_id)
     AND (SELECT count(*) FROM memberships WHERE tenant_id = NEW.tenant_id) >= 2 THEN
    RAISE EXCEPTION 'plan limit: trial allows two members' USING ERRCODE = 'W0014';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER memberships_plan_limit
  BEFORE INSERT ON memberships
  FOR EACH ROW EXECUTE FUNCTION app.enforce_member_limit();

-- ── تجميع/تفكيك الأطقم: ميزة Pro (stock_operations تُنشأ عبر app.run_kit_operation فقط) ──
CREATE OR REPLACE FUNCTION app.enforce_operation_plan() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF app.plan_of(NEW.tenant_id) = 'trial' THEN
    RAISE EXCEPTION 'plan limit: kit assembly requires pro' USING ERRCODE = 'W0014';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER stock_operations_plan_limit
  BEFORE INSERT ON stock_operations
  FOR EACH ROW EXECUTE FUNCTION app.enforce_operation_plan();

-- ── طلبات الترقية (يسجلها المستخدم من نافذة الترقية؛ يراها فريق المبيعات عبر المالك) ──
CREATE TABLE upgrade_requests (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id    text NOT NULL REFERENCES auth."user" (id) ON DELETE CASCADE,
  feature    text NOT NULL CHECK (feature ~ '^[a-z_]{2,40}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT upgrade_requests_once UNIQUE (tenant_id, user_id, feature)
);

ALTER TABLE upgrade_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE upgrade_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON upgrade_requests
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id() AND user_id = app.current_user_id());
DO $$
BEGIN
  EXECUTE format('CREATE POLICY upgrade_requests_admin ON upgrade_requests FOR SELECT USING (current_user = %L)', current_user);
END
$$;

-- ── الصلاحيات ──
REVOKE EXECUTE ON FUNCTION app.enforce_warehouse_limit() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION app.enforce_member_limit() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION app.enforce_operation_plan() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.current_plan() TO warehouse_app;
GRANT EXECUTE ON FUNCTION app.plan_of(uuid) TO warehouse_app;
GRANT SELECT, INSERT ON upgrade_requests TO warehouse_app;
-- ملاحظة: UPDATE على tenants لدور التطبيق يبقى (name, settings, sectors, primary_sector) — بلا plan.
