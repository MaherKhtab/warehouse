// لقطة الرصيف في الصفحة العامة = نفس ما ينتجه المستودع التجريبي فعلاً (لا أرقام مختلقة).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_DOCK } from "../src/core/dashboard/demo-dock";
import { memberDatabase } from "../src/core/db/tenant-context";
import { showcaseData } from "../src/components/marketing/showcase-data";
import { getDockData } from "../src/core/services/dashboard";
import { listLowStock } from "../src/core/services/inventory";
import { seedDemoWarehouse } from "../src/core/services/demo-seed";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

describe("landing dock snapshot", () => {
  it("equals the dock of a freshly seeded demo warehouse", async () => {
    const user = await createTestUser(db, "dock");
    const tenantId = (await createTenant(db.app, { slug: "dock-demo", name: "عرض", sectors: ["warehouse"], ownerUserId: user.id })).id;
    const mdb = memberDatabase(db.app, user.id, tenantId);
    await seedDemoWarehouse(mdb, tenantId);
    const actual = await getDockData(mdb, tenantId, 30);
    if (process.env.PRINT_DOCK) console.log(JSON.stringify(actual));
    const byKind = (a: { kind: string }, b: { kind: string }) => a.kind.localeCompare(b.kind);
    expect({ ...actual, lanes: [...actual.lanes].sort(byKind) }).toEqual(DEMO_DOCK);

    // عرض "تنبيه النقص" في الصفحة العامة = نفس صف المستودع التجريبي
    const shown = showcaseData().lowStock;
    const row = (await listLowStock(mdb, tenantId)).find((r) => r.sku === shown.sku);
    expect(row && Number(row.onHand)).toBe(shown.onHand);
    expect(row && Number(row.reorderPoint)).toBe(shown.reorderPoint);
  });
});
