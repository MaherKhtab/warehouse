-- تهيئة الأدوار مرة واحدة (يشغّلها مدير قاعدة البيانات بصلاحية Superuser قبل الترحيلات).
--   warehouse_owner : يملك الجداول ويشغّل الترحيلات — ليس Superuser، فتنطبق عليه FORCE RLS.
--   warehouse_app   : (NOLOGIN) بيانات المتاجر تحت RLS.
--   warehouse_auth  : (NOLOGIN) مخطط auth فقط (Better Auth).
--   warehouse_api   : مستخدم دخول التطبيق — NOINHERIT: لا يملك أي صلاحية بنفسه،
--                     وكل pool في التطبيق يدخل بدور واحد صريح (-c role=...).
-- غيّر كلمات المرور قبل أي بيئة غير محلية.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'warehouse_owner') THEN
    CREATE ROLE warehouse_owner LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE PASSWORD 'owner_dev_password';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'warehouse_app') THEN
    CREATE ROLE warehouse_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'warehouse_auth') THEN
    CREATE ROLE warehouse_auth NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'warehouse_api') THEN
    CREATE ROLE warehouse_api LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT PASSWORD 'api_dev_password';
  END IF;
END
$$;

ALTER ROLE warehouse_api NOINHERIT;
GRANT warehouse_app TO warehouse_api;
GRANT warehouse_auth TO warehouse_api;

GRANT CONNECT, CREATE ON DATABASE warehouse TO warehouse_owner;
GRANT CONNECT ON DATABASE warehouse TO warehouse_api;
GRANT CREATE ON SCHEMA public TO warehouse_owner;
