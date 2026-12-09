// عزل المستأجرين عبر RLS: لا رؤية ولا كتابة ولا ربط عبر المتاجر، ولا بيانات بدون سياق.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { withTenant, withoutTenant } from "../src/core/db/tenant-context";
import { findVariantsByAttributes, getVariantBySku } from "../src/core/services/catalog";
import { getStockOnHand, receiveStock, recordMovement } from "../src/core/services/inventory";
import { listLocations } from "../src/core/services/locations";
import { getTenant } from "../src/core/services/tenants";
import { createTestDb, type TestDb } from "./helpers/db";
import { seedProduct, seedStore, toolTemplate } from "./helpers/fixtures";

let db: TestDb;
let a: Awaited<ReturnType<typeof seedStore>>;
let b: Awaited<ReturnType<typeof seedStore>>;
let variantA: string;
let variantB: string;

beforeAll(async () => {
  db = await createTestDb();
  a = await seedStore(db.app);
  b = await seedStore(db.app);
  variantA = (await seedProduct(db.app, a.tenant.id, toolTemplate, { sku: "SAME-SKU" })).variant.id;
  // نفس الـ SKU مسموح لمتجر آخر: الفريد هو (tenant_id, sku)
  variantB = (await seedProduct(db.app, b.tenant.id, toolTemplate, { sku: "SAME-SKU" })).variant.id;
  await receiveStock(db.app, a.tenant.id, { variantId: variantA, locationId: a.shelfA.id, quantity: 5 });
});
afterAll(async () => {
  await db.close();
});

const SENSITIVE_TABLES = [
  "tenants",
  "product_templates",
  "product_variants",
  "kit_components",
  "stock_locations",
  "stock_items",
  "stock_movements",
  "memberships",
];

describe("row level security", () => {
  it("has RLS enabled and forced on every tenant table", async () => {
    const { rows } = await db.pg.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
        WHERE relname = ANY($1::text[]) ORDER BY relname`,
      [SENSITIVE_TABLES],
    );
    expect(rows).toHaveLength(SENSITIVE_TABLES.length);
    for (const r of rows) {
      expect(r.relrowsecurity, r.relname).toBe(true);
      expect(r.relforcerowsecurity, r.relname).toBe(true);
    }
  });

  it("app role is not superuser and cannot bypass RLS", async () => {
    const { rows } = await db.pg.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'warehouse_app'",
    );
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it("each tenant sees only its own rows", async () => {
    expect((await getTenant(db.app, a.tenant.id))?.id).toBe(a.tenant.id);
    expect((await getVariantBySku(db.app, a.tenant.id, "SAME-SKU"))?.id).toBe(variantA);
    expect((await getVariantBySku(db.app, b.tenant.id, "SAME-SKU"))?.id).toBe(variantB);

    expect(await getStockOnHand(db.app, b.tenant.id)).toEqual([]);
    expect(await getStockOnHand(db.app, a.tenant.id, { variantId: variantB })).toEqual([]);
    const bLocations = await listLocations(db.app, b.tenant.id);
    expect(bLocations.some((l) => l.id === a.shelfA.id)).toBe(false);
    expect(await findVariantsByAttributes(db.app, b.tenant.id, {})).toHaveLength(1);
  });

  it("returns nothing without a tenant context", async () => {
    const counts = await withoutTenant(db.app, async (tx) => {
      await tx.query("SET LOCAL ROLE warehouse_app");
      const out: Record<string, number> = {};
      for (const t of SENSITIVE_TABLES) {
        out[t] = (await tx.query(`SELECT 1 FROM ${t}`)).rows.length;
      }
      return out;
    });
    expect(Object.values(counts).every((n) => n === 0)).toBe(true);
  });

  it("tenant context does not leak to the next transaction", async () => {
    await withTenant(db.app, a.tenant.id, async () => undefined);
    const rows = await withoutTenant(db.app, async (tx) =>
      (await tx.query<{ t: string | null }>("SELECT app.current_tenant_id()::text AS t")).rows,
    );
    expect(rows[0]?.t).toBeNull();
  });

  it("cannot write rows for another tenant", async () => {
    await expect(
      withTenant(db.app, a.tenant.id, (tx) =>
        tx.query("INSERT INTO stock_locations (tenant_id, code, name, kind) VALUES ($1, 'X1', 'دخيل', 'bin')", [b.tenant.id]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("cannot update or delete another tenant's rows (silently zero rows)", async () => {
    const affected = await withTenant(db.app, b.tenant.id, async (tx) => {
      const u = await tx.query("UPDATE product_variants SET name = 'hacked' WHERE id = $1 RETURNING id", [variantA]);
      const d = await tx.query("DELETE FROM product_variants WHERE id = $1 RETURNING id", [variantA]);
      return u.rows.length + d.rows.length;
    });
    expect(affected).toBe(0);
    expect((await getVariantBySku(db.app, a.tenant.id, "SAME-SKU"))?.name).toBeNull();
  });

  it("cannot move another tenant's variant or use its locations (composite FKs)", async () => {
    await expect(
      recordMovement(db.app, b.tenant.id, {
        type: "transfer",
        variantId: variantA,
        fromLocationId: b.shelfA.id,
        toLocationId: b.shelfB.id,
        quantity: 1,
      }),
    ).rejects.toSatisfy((e: unknown) => e instanceof DomainError && e.code === "NOT_FOUND");

    await expect(
      recordMovement(db.app, b.tenant.id, {
        type: "transfer",
        variantId: variantB,
        fromLocationId: a.shelfA.id,
        toLocationId: b.shelfB.id,
        quantity: 1,
      }),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it("rejects a movement whose tenant_id differs from the context even for the owner", async () => {
    await expect(
      withTenant(db.owner, b.tenant.id, (tx) =>
        tx.query(
          `INSERT INTO stock_movements (tenant_id, movement_type, variant_id, from_location_id, to_location_id, quantity)
           VALUES ($1, 'transfer', $2, $3, $4, 1)`,
          [a.tenant.id, variantA, a.shelfA.id, a.shelfB.id],
        ),
      ),
    ).rejects.toSatisfy((e: unknown) => e instanceof DomainError && e.code === "TENANT_MISMATCH");
  });

  it("rejects malformed tenant ids before reaching the database", async () => {
    await expect(getTenant(db.app, "1 OR 1=1")).rejects.toSatisfy(
      (e: unknown) => e instanceof DomainError && e.code === "VALIDATION",
    );
  });
});
