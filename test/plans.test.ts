// خطط المتجر: التجريبية مفتوحة بالكامل (0011)، والتطبيق لا يستطيع تغيير خطته بنفسه.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { LIMITS } from "../src/core/plans";
import { getUsage } from "../src/core/services/billing";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { exportMovementsCsv, exportStockCsv, csvCell } from "../src/core/services/export";
import { receiveStock } from "../src/core/services/inventory";
import { assembleKit, setKitComponent } from "../src/core/services/kits";
import { createLocation } from "../src/core/services/locations";
import { addMemberByEmail, enterStore } from "../src/core/services/memberships";
import { createTenant, getTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, setPlan, type TestDb } from "./helpers/db";

let db: TestDb;
let owner: Awaited<ReturnType<typeof createTestUser>>;
let tenantId: string;
let mdb: Database;

const isCode = (code: DomainError["code"]) => (e: unknown) => e instanceof DomainError && e.code === code;

beforeAll(async () => {
  db = await createTestDb();
  owner = await createTestUser(db, "owner");
  tenantId = (await createTenant(db.app, { slug: "plans", name: "خطط", sectors: ["warehouse"], ownerUserId: owner.id })).id;
  mdb = memberDatabase(db.app, owner.id, tenantId);
});
afterAll(async () => {
  await db.close();
});

describe("store plans", () => {
  it("new stores start on trial, and the plan travels with the verified store context", async () => {
    expect((await getTenant(mdb, tenantId))?.plan).toBe("trial");
    expect((await enterStore(db.app, owner.id, tenantId))?.tenant.plan).toBe("trial");
    expect(LIMITS.trial).toEqual(LIMITS.pro);
  });

  it("the app role cannot upgrade itself, even as the store owner", async () => {
    await expect(
      withTenant(mdb, tenantId, (tx) => tx.query("UPDATE tenants SET plan = 'pro' WHERE id = $1", [tenantId])),
    ).rejects.toSatisfy(isCode("PERMISSION_DENIED"));
    expect((await getTenant(mdb, tenantId))?.plan).toBe("trial");
  });

  it("trial is fully open: several main warehouses and a whole team (no plan triggers)", async () => {
    await createLocation(mdb, tenantId, { code: "WH1", name: "رئيسي", kind: "warehouse" });
    await createLocation(mdb, tenantId, { code: "WH2", name: "ثانٍ", kind: "warehouse" });
    for (const label of ["first", "second", "third"]) {
      const u = await createTestUser(db, label);
      await addMemberByEmail(mdb, tenantId, u.email, "staff");
    }
    expect(await getUsage(mdb, tenantId)).toEqual({ warehouses: 2, members: 4 });
    expect((await getTenant(mdb, tenantId))?.plan).toBe("trial");
    const triggers = await db.owner.transaction(async (tx) =>
      (await tx.query("SELECT tgname FROM pg_trigger WHERE tgname LIKE '%plan_limit'")).rows,
    );
    expect(triggers).toEqual([]);
  });

  it("kit assembly works on trial", async () => {
    const z1 = (await createLocation(mdb, tenantId, { code: "S1", name: "رف", kind: "shelf" })).id;
    const kitT = await createProductTemplate(mdb, tenantId, { sector: "warehouse", name: "طقم", unit: "set", isKit: true });
    const kit = (await createProductVariant(mdb, tenantId, { templateId: kitT.id, sku: "KIT" })).id;
    const partT = await createProductTemplate(mdb, tenantId, { sector: "warehouse", name: "قطعة" });
    const part = (await createProductVariant(mdb, tenantId, { templateId: partT.id, sku: "PART" })).id;
    await setKitComponent(mdb, tenantId, kit, part, 2);
    await receiveStock(mdb, tenantId, { variantId: part, locationId: z1, quantity: 10 });
    const op = { kitVariantId: kit, quantity: 1, sourceLocationId: z1, targetLocationId: z1 };
    expect((await assembleKit(mdb, tenantId, op)).legs).toBe(2);
  });

  it("the plan can still be changed by the owner role only (billing infrastructure)", async () => {
    await setPlan(db, tenantId, "pro");
    expect((await getTenant(mdb, tenantId))?.plan).toBe("pro");
    await setPlan(db, tenantId, "trial");
  });

  it("keeps upgrade requests isolated per store (table kept for future billing)", async () => {
    const other = await createTestUser(db, "other");
    const otherTenant = (await createTenant(db.app, { slug: "plans-2", name: "آخر", sectors: ["warehouse"], ownerUserId: other.id })).id;
    const rows = await withTenant(memberDatabase(db.app, other.id, otherTenant), otherTenant, async (tx) => (await tx.query("SELECT 1 FROM upgrade_requests")).rows);
    expect(rows).toEqual([]);
  });
});

describe("CSV export", () => {
  it("exports stock and movements with a BOM for Excel, and neutralises formula injection", async () => {
    const stock = await exportStockCsv(mdb, tenantId);
    expect(stock.startsWith("﻿")).toBe(true);
    expect(stock).toContain("الموقع,رمز الصنف");
    expect(stock).toContain("PART");
    const movements = await exportMovementsCsv(mdb, tenantId);
    expect(movements).toContain("تجميع طقم");
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("-12.5")).toBe("-12.5");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
  });
});
