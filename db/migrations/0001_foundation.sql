-- 0001: الأساس — مخطط app، دور التطبيق غير المميز، ودوال سياق المستأجر.

CREATE SCHEMA IF NOT EXISTS app;

-- دور التطبيق في التشغيل: ليس Superuser ولا يتجاوز RLS.
-- مستخدم الدخول الفعلي في الإنتاج يُمنح عضوية هذا الدور (GRANT warehouse_app TO <login>).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'warehouse_app') THEN
    CREATE ROLE warehouse_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

-- المستأجر الحالي من إعداد المعاملة؛ NULL إن لم يُضبط (فلا تظهر أي صفوف).
CREATE OR REPLACE FUNCTION app.current_tenant_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT nullif(current_setting('app.current_tenant_id', true), '')::uuid
$$;

-- ضبط المستأجر محلياً للمعاملة الحالية فقط (is_local = true).
CREATE OR REPLACE FUNCTION app.set_tenant(p_tenant_id uuid) RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant id is required' USING ERRCODE = '22004';
  END IF;
  PERFORM set_config('app.current_tenant_id', p_tenant_id::text, true);
END
$$;

-- updated_at تلقائي.
CREATE OR REPLACE FUNCTION app.touch_updated_at() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
