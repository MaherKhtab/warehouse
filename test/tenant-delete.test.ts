// حذف متجر نهائياً كما في الإنتاج: مالك الجداول ليس Superuser. يُمحى المتجر كله، وغيره لا يُمس، والحماية تعود.
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { runMigrations, type MigrationExecutor } from "../db/migrate";
import { createPgliteDatabase, createPgliteHub } from "../src/core/db/pglite-adapter";
import { memberDatabase } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { trialBalance, verifyAccounting } from "../src/core/services/accounting/reports";
import { seedDemoAccounting } from "../src/core/services/demo-seed-accounting";
import { seedDemoHomeware } from "../src/core/services/demo-seed-homeware";
import { adminDeletePreview, adminDeleteTenant } from "../src/core/services/tenant-delete";
import { createTenant } from "../src/core/services/tenants";

let pg: PGlite;
let owner: Database;
let app: Database;
let gone: string;
let gone2: string;
let kept: string;

const executor = (): MigrationExecutor => ({
  exec: async (sql) => {
    await pg.exec(`SET ROLE warehouse_owner;\n${sql.replace(/create schema if not exists "?(app|auth)"?\s*;/gi, "")}\n;RESET ROLE;`);
  },
  appliedNames: async () => (await pg.query<{ name: string }>("SELECT name FROM app.schema_migrations")).rows.map((r) => r.name),
});

/** عدد صفوف المتجر في كل جدول (بصلاحية المدير، فوق RLS). */
async function rowsOf(tenantId: string): Promise<Record<string, number>> {
  const { rows } = await pg.query<{ t: string }>(
    `SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped WHERE c.relkind = 'r' ORDER BY 1`,
  );
  const out: Record<string, number> = {};
  for (const { t } of rows) out[t] = (await pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${t}" WHERE tenant_id = $1`, [tenantId])).rows[0]!.n;
  return out;
}
const guards = async () =>
  (
    await pg.query<{ off: number; unforced: number }>(
      `SELECT (SELECT count(*)::int FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'D') AS off,
              (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
                WHERE c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity) AS unforced`,
    )
  ).rows[0]!;

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(`
    CREATE ROLE warehouse_owner LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE;
    CREATE ROLE warehouse_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
    CREATE ROLE warehouse_auth NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
    GRANT CREATE ON SCHEMA public TO warehouse_owner;
    CREATE SCHEMA app AUTHORIZATION warehouse_owner;
    CREATE SCHEMA auth AUTHORIZATION warehouse_owner;
  `);
  await runMigrations(executor());
  for (const id of ["u1", "u2"]) await pg.query(`INSERT INTO auth."user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, $1, $1 || '@example.test', false, now(), now())`, [id]);
  const hub = createPgliteHub(pg);
  app = createPgliteDatabase(hub, "warehouse_app");
  owner = createPgliteDatabase(hub, "warehouse_owner");
  gone = (await createTenant(app, { slug: "gone", name: "تت", sectors: ["warehouse"], ownerUserId: "u1" })).id;
  gone2 = (await createTenant(app, { slug: "gone-2", name: "بيت", sectors: ["homeware"], ownerUserId: "u1" })).id;
  kept = (await createTenant(app, { slug: "kept", name: "باقٍ", sectors: ["warehouse"], ownerUserId: "u2" })).id;
  await seedDemoAccounting(memberDatabase(app, "u1", gone), gone);
  await seedDemoHomeware(memberDatabase(app, "u1", gone2), gone2);
  await seedDemoAccounting(memberDatabase(app, "u2", kept), kept);
}, 240_000);
afterAll(async () => {
  await pg.close();
});

it("shows what will be lost, and refuses a wrong name without touching anything", async () => {
  const p = (await adminDeletePreview(owner, gone))!;
  expect(p.name).toBe("تت");
  for (const n of [p.products, p.movements, p.invoices, p.members]) expect(n).toBeGreaterThan(0);
  const before = await rowsOf(gone);
  await expect(adminDeleteTenant(owner, gone, "تتت")).rejects.toThrow("لا يطابق");
  expect(await rowsOf(gone)).toEqual(before);
});

it("the store's own database role cannot delete it", async () => {
  await expect(adminDeleteTenant(app, gone, "تت")).rejects.toThrow();
  expect((await rowsOf(gone)).stock_movements).toBeGreaterThan(0);
  expect(await guards()).toEqual({ off: 0, unforced: 0 });
});

it("removes every row of the store, leaves the others intact, and restores all guards", async () => {
  const before = await rowsOf(kept);
  expect(await adminDeleteTenant(owner, gone, " تت ")).toEqual({ name: "تت" });
  await adminDeleteTenant(owner, gone2, "بيت");
  for (const id of [gone, gone2]) expect(Object.entries(await rowsOf(id)).filter(([, n]) => n > 0)).toEqual([]);
  expect((await pg.query("SELECT id FROM tenants")).rows).toEqual([{ id: kept }]);
  expect(await rowsOf(kept)).toEqual(before);
  expect(await guards()).toEqual({ off: 0, unforced: 0 });
  expect((await pg.query(`SELECT id FROM auth."user" WHERE id = 'u1'`)).rows).toHaveLength(1);

  const keptDb = memberDatabase(app, "u2", kept);
  expect((await verifyAccounting(keptDb, kept)).ok).toBe(true);
  expect((await trialBalance(keptDb, kept)).balanced).toBe(true);
  // الدفاتر عادت محمية حتى من مالك الجداول
  await expect(
    owner.transaction(async (tx) => {
      await tx.query("SELECT set_config('app.current_tenant_id', $1, true)", [kept]);
      await tx.query("DELETE FROM stock_movements WHERE tenant_id = $1", [kept]);
    }),
  ).rejects.toThrow();
  await expect(adminDeleteTenant(owner, gone, "تت")).rejects.toThrow("غير موجود");
});
