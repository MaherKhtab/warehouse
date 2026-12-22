// ترحيل المحاسبة كما في الإنتاج: المالك warehouse_owner ليس Superuser (فتنطبق عليه FORCE RLS)،
// ومتاجر قائمة ببضاعة وتجربة منتهية قبل 0018. باقي الاختبارات تشغّل الترحيلات بـ Superuser فلا تغطي هذا المسار.
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadMigrations, runMigrations, type MigrationExecutor } from "../db/migrate";
import { createPgliteDatabase, createPgliteHub } from "../src/core/db/pglite-adapter";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { listAccounts } from "../src/core/services/accounting/accounts";
import { getEntry, listEntries } from "../src/core/services/accounting/journal";
import { postInvoice } from "../src/core/services/accounting/documents";
import { reconcileInventory, getItemCost } from "../src/core/services/accounting/valuation";
import { trialBalance, verifyAccounting } from "../src/core/services/accounting/reports";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { receiveStock } from "../src/core/services/inventory";
import { createLocation, listLocations } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";

let pg: PGlite;
let app: Database;

/** ينفّذ كل ترحيل بدور warehouse_owner (غير Superuser). */
function ownerExecutor(): MigrationExecutor {
  return {
    exec: async (sql) => {
      // المخططان app وauth أُنشئا مسبقاً للمالك؛ IF NOT EXISTS يفحص صلاحية القاعدة قبل الوجود، وPGlite لا يمنحها
      const body = sql.replace(/create schema if not exists "?(app|auth)"?\s*;/gi, "");
      await pg.exec(`SET ROLE warehouse_owner;\n${body}\n;RESET ROLE;`);
    },
    appliedNames: async () =>
      (await pg.query<{ name: string }>("SELECT name FROM app.schema_migrations")).rows.map((r) => r.name),
  };
}

async function addUser(id: string): Promise<void> {
  await pg.query(
    `INSERT INTO auth."user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, $1, $1 || '@example.test', false, now(), now())`,
    [id],
  );
}

let liveStore: string;
let liveDb: Database;
let liveItem: string;
let liveShelf: string;
let expiredStore: string;

beforeAll(async () => {
  pg = new PGlite();
  // الأدوار كما في db/bootstrap.sql
  await pg.exec(`
    CREATE ROLE warehouse_owner LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE;
    CREATE ROLE warehouse_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
    CREATE ROLE warehouse_auth NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
    GRANT CREATE ON SCHEMA public TO warehouse_owner;
    CREATE SCHEMA app AUTHORIZATION warehouse_owner;
    CREATE SCHEMA auth AUTHORIZATION warehouse_owner; -- (PGlite لا يقبل GRANT CREATE ON DATABASE)
  `);
  const all = loadMigrations();
  const before = all.filter((m) => !/^00(18|19|20|5\d)_/.test(m.name)); // كل شيء عدا المحاسبة (0018–0020 و005x)
  await runMigrations(ownerExecutor(), before);

  const hub = createPgliteHub(pg);
  app = createPgliteDatabase(hub, "warehouse_app");

  // متجر حيّ ببضاعة سبقت المحاسبة (تكلفة الكتالوج 250)
  await addUser("liveowner");
  liveStore = (await createTenant(app, { slug: "live", name: "حي", sectors: ["warehouse"], ownerUserId: "liveowner" })).id;
  liveDb = memberDatabase(app, "liveowner", liveStore);
  const wh = await createLocation(liveDb, liveStore, { code: "WH1", name: "رئيسي", kind: "warehouse" });
  liveShelf = (await createLocation(liveDb, liveStore, { code: "A", name: "A", kind: "shelf", parentId: wh.id })).id;
  const t = await createProductTemplate(liveDb, liveStore, { sector: "warehouse", name: "صنف", baseCost: 250 });
  liveItem = (await createProductVariant(liveDb, liveStore, { templateId: t.id, sku: "OLD-1" })).id;
  await receiveStock(liveDb, liveStore, { variantId: liveItem, locationId: liveShelf, quantity: 8 });

  // متجر انتهت تجربته وفيه بضاعة: الترحيل يجب ألا يتعطل عنده
  await addUser("expowner");
  expiredStore = (await createTenant(app, { slug: "expired", name: "منتهٍ", sectors: ["warehouse"], ownerUserId: "expowner" })).id;
  const expDb = memberDatabase(app, "expowner", expiredStore);
  const ewh = await createLocation(expDb, expiredStore, { code: "WH1", name: "رئيسي", kind: "warehouse" });
  const et = await createProductTemplate(expDb, expiredStore, { sector: "warehouse", name: "صنف", baseCost: 10 });
  const ev = await createProductVariant(expDb, expiredStore, { templateId: et.id, sku: "EXP-1" });
  await receiveStock(expDb, expiredStore, { variantId: ev.id, locationId: ewh.id, quantity: 5 });
  await pg.exec(`UPDATE tenants SET trial_ends_at = now() - interval '1 day' WHERE id = '${expiredStore}'`);

  // الآن: ترحيلات المحاسبة بدور المالك غير الـ Superuser
  await runMigrations(ownerExecutor(), all);
}, 120_000);

afterAll(async () => {
  await pg.close();
});

describe("accounting migrations as a non-superuser owner (production path)", () => {
  it("the migration role is really not a superuser and owns the accounting tables", async () => {
    const { rows } = await pg.query<{ rolsuper: boolean; owner: string }>(
      `SELECT r.rolsuper, c.relowner::regrole::text AS owner FROM pg_class c, pg_roles r
        WHERE c.relname = 'acc_journal_entries' AND r.rolname = 'warehouse_owner'`,
    );
    expect(rows[0]).toEqual({ rolsuper: false, owner: "warehouse_owner" });
  });

  it("existing stores got their chart, scrap location and opening inventory at catalog cost", async () => {
    expect(await listAccounts(liveDb, liveStore)).toHaveLength(35);
    expect((await listLocations(liveDb, liveStore)).some((l) => l.code === "SCRAP" && l.kind === "adjustment")).toBe(true);
    const opening = (await listEntries(liveDb, liveStore, { source: "opening" }))[0]!;
    expect(opening.total).toBe("2000.0000"); // 8 × 250
    expect(await getItemCost(liveDb, liveStore, liveItem)).toMatchObject({ quantity: "8.0000", value: "2000.0000" });
    expect((await reconcileInventory(liveDb, liveStore)).ok).toBe(true);
  });

  it("an expired store was set up too, and stays read-only", async () => {
    const n = await withTenant(app, expiredStore, async (tx) =>
      (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM acc_journal_entries WHERE source_type = 'opening'")).rows[0]!.n);
    expect(n).toBe(1);
  });

  it("after migrating, movements and invoices post normally through the owner-run definer functions", async () => {
    const r = await receiveStock(liveDb, liveStore, { variantId: liveItem, locationId: liveShelf, quantity: 2, unitCost: "300" });
    const v = await listEntries(liveDb, liveStore, { source: "stock_movement", sourceId: r.movement.id });
    expect(v).toHaveLength(1);
    const acc = Object.fromEntries((await listAccounts(liveDb, liveStore)).filter((a) => a.systemKey).map((a) => [a.systemKey as string, a.id]));
    const inv = await postInvoice(liveDb, liveStore, {
      kind: "sale", paymentMode: "cash", cashAccountId: acc.cash, locationId: liveShelf, lines: [{ variantId: liveItem, quantity: 5, unitPrice: "500" }],
    });
    expect((await getEntry(liveDb, liveStore, inv.journalEntryId!))!.total).toBe("2500.0000");
    expect(await getItemCost(liveDb, liveStore, liveItem)).toMatchObject({ quantity: "5.0000", value: "1300.0000" }); // متوسط 260
    expect((await verifyAccounting(liveDb, liveStore)).ok).toBe(true);
    expect((await trialBalance(liveDb, liveStore)).balanced).toBe(true);
    expect((await reconcileInventory(liveDb, liveStore)).ok).toBe(true);
  });

  it("a store created after the migration is bootstrapped through the tenants trigger", async () => {
    await addUser("newowner");
    const id = (await createTenant(app, { slug: "fresh", name: "جديد", sectors: ["warehouse"], ownerUserId: "newowner" })).id;
    const db = memberDatabase(app, "newowner", id);
    expect(await listAccounts(db, id)).toHaveLength(35);
    expect((await listLocations(db, id)).filter((l) => l.kind === "adjustment").map((l) => l.code).sort()).toEqual(["ADJUST", "SCRAP"]);
  });
});
