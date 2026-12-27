// (بدور warehouse_owner كما في الإنتاج: ليس Superuser، فتنطبق عليه FORCE RLS)
// ترقية قاعدة منشورة فيها زبائن وبيانات (حال main قبل غرفة التحكم): 0060–0062 لا تغيّر شيئاً مما عندهم.
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import { loadMigrations, runMigrations, type MigrationExecutor } from "../db/migrate";
import { createPgliteDatabase, createPgliteHub } from "../src/core/db/pglite-adapter";
import { withTenant } from "../src/core/db/tenant-context";

it("upgrades a live database with stores, locked features and custom values", async () => {
  const pg = new PGlite();
  await pg.exec(`
    CREATE ROLE warehouse_owner LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE;
    CREATE ROLE warehouse_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
    CREATE ROLE warehouse_auth NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
    GRANT CREATE ON SCHEMA public TO warehouse_owner;
    CREATE SCHEMA app AUTHORIZATION warehouse_owner;
    CREATE SCHEMA auth AUTHORIZATION warehouse_owner;
  `);
  const asOwner: MigrationExecutor = {
    exec: async (sql) => void (await pg.exec(`SET ROLE warehouse_owner;\n${sql.replace(/create schema if not exists "?(app|auth)"?\s*;/gi, "")}\n;RESET ROLE;`)),
    appliedNames: async () => (await pg.query<{ name: string }>("SELECT name FROM app.schema_migrations")).rows.map((r) => r.name),
  };
  const all = loadMigrations();
  await runMigrations(asOwner, all.filter((m) => m.name < "0060"));
  const app = createPgliteDatabase(createPgliteHub(pg), "warehouse_app");
  const make = async (slug: string, at: string) => {
    const id = await app.transaction(async (tx) => (await tx.query<{ id: string }>("SELECT app.create_tenant($1, $1, ARRAY['tools'], 'tools') AS id", [slug])).rows[0]!.id);
    await pg.query("UPDATE tenants SET created_at = $2::timestamptz WHERE id = $1", [id, at]);
    return id;
  };
  const late = await make("late", "2026-12-10");
  const first = await make("first", "2026-10-01");
  await pg.query("INSERT INTO tenant_features (tenant_id, feature, enabled) VALUES ($1, 'shipping', false), ($1, 'accounting', true)", [first]);
  const field = (await pg.query<{ id: string }>("INSERT INTO tenant_custom_fields (tenant_id, form, key, label, type) VALUES ($1, 'template', 'origin', 'المنشأ', 'text') RETURNING id", [first])).rows[0]!.id;
  const item = await withTenant(app, first, async (tx) => {
    const id = (await tx.query<{ id: string }>("INSERT INTO product_templates (tenant_id, sector, name, unit) VALUES ($1, 'tools', 'مثقب', 'piece') RETURNING id", [first])).rows[0]!.id;
    await tx.query("INSERT INTO custom_field_values (tenant_id, field_id, template_id, value) VALUES ($1, $2, $3, '\"سوريا\"')", [first, field, id]);
    await tx.query("INSERT INTO product_variants (tenant_id, template_id, sku, attributes) VALUES ($1, $2, 'D-1', '{\"color\":\"أحمر\"}')", [first, id]);
    return id;
  });

  expect(await runMigrations(asOwner, all)).toEqual(all.filter((m) => m.name >= "0060").map((m) => m.name));

  const { rows } = await pg.query<{ id: string; customer_no: number }>("SELECT id, customer_no FROM tenants ORDER BY customer_no");
  expect(rows.map((r) => [r.id, r.customer_no])).toEqual([[first, 1], [late, 2]]); // الأقدم أولاً
  const now = await withTenant(app, first, async (tx) => ({
    features: (await tx.query("SELECT feature, enabled FROM tenant_features_now ORDER BY feature")).rows,
    values: (await tx.query("SELECT template_id, value FROM custom_field_values")).rows,
    shipping: (await tx.query<{ ok: boolean }>("SELECT app.feature_enabled('shipping') AS ok")).rows[0]!.ok,
  }));
  expect(now).toEqual({ features: [{ feature: "accounting", enabled: true }, { feature: "shipping", enabled: false }], values: [{ template_id: item, value: "سوريا" }], shipping: false });
  // 0070: النسخة القديمة بلا اسم تأخذه من لونها، بدور مالك ليس Superuser
  expect((await pg.query("SELECT name FROM product_variants WHERE sku = 'D-1'")).rows).toEqual([{ name: "أحمر" }]);
  expect((await pg.query<{ customer_no: number }>(`SELECT customer_no FROM tenants WHERE id = '${await make("new", "2026-12-25")}'`)).rows[0]!.customer_no).toBe(3);
  await pg.close();
}, 90_000);
