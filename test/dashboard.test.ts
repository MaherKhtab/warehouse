// أرقام رصيف المستودع من الدفتر الحقيقي: كل نوع حركة في ممره واتجاهه الصحيحين، ومعزولة لكل متجر.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { memberDatabase } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { layoutDock } from "../src/core/dashboard/dock-layout";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { getDockData } from "../src/core/services/dashboard";
import { issueStock, receiveStock, recordCount, returnFromCustomer, transferStock } from "../src/core/services/inventory";
import { assembleKit, setKitComponent } from "../src/core/services/kits";
import { createLocation } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, setPlan, type TestDb } from "./helpers/db";

let db: TestDb;
let mdb: Database;
let tenantId: string;
let otherDb: Database;
let otherTenant: string;

beforeAll(async () => {
  db = await createTestDb();
  const owner = await createTestUser(db, "owner");
  tenantId = (await createTenant(db.app, { slug: "dash", name: "لوحة", sectors: ["tools"], ownerUserId: owner.id })).id;
  await setPlan(db, tenantId, "pro"); // يتضمن تجميع طقم
  mdb = memberDatabase(db.app, owner.id, tenantId);
  const wh = await createLocation(mdb, tenantId, { code: "WH1", name: "رئيسي", kind: "warehouse" });
  const a = await createLocation(mdb, tenantId, { code: "A", name: "A", kind: "shelf", parentId: wh.id });
  const b = await createLocation(mdb, tenantId, { code: "B", name: "B", kind: "shelf", parentId: wh.id });
  const sd = await createProductTemplate(mdb, tenantId, { sector: "tools", name: "مفك" });
  const screwdriver = (await createProductVariant(mdb, tenantId, { templateId: sd.id, sku: "SD" })).id;
  const kitT = await createProductTemplate(mdb, tenantId, { sector: "tools", name: "طقم", isKit: true });
  const kit = (await createProductVariant(mdb, tenantId, { templateId: kitT.id, sku: "KIT" })).id;
  await setKitComponent(mdb, tenantId, kit, screwdriver, 2);

  await receiveStock(mdb, tenantId, { variantId: screwdriver, locationId: a.id, quantity: 10 }); // مورد → وارد
  await receiveStock(mdb, tenantId, { variantId: screwdriver, locationId: a.id, quantity: 5 }); // مورد → وارد
  await issueStock(mdb, tenantId, { variantId: screwdriver, locationId: a.id, quantity: 3 }); // عميل ← صادر
  await returnFromCustomer(mdb, tenantId, { variantId: screwdriver, locationId: b.id, quantity: 1 }); // عميل → وارد
  await transferStock(mdb, tenantId, { variantId: screwdriver, fromLocationId: a.id, toLocationId: b.id, quantity: 2 }); // داخلي
  await recordCount(mdb, tenantId, { variantId: screwdriver, locationId: a.id, counted: 8 }); // 10-2=8؟ الرصيد A=10 → فرق 2 صادر للجرد
  await assembleKit(mdb, tenantId, { kitVariantId: kit, quantity: 1, sourceLocationId: a.id, targetLocationId: b.id }); // مكوّن صادر + طقم وارد

  const other = await createTestUser(db, "other");
  otherTenant = (await createTenant(db.app, { slug: "dash-2", name: "آخر", sectors: ["tools"], ownerUserId: other.id })).id;
  otherDb = memberDatabase(db.app, other.id, otherTenant);
});
afterAll(async () => {
  await db.close();
});

describe("getDockData", () => {
  it("classifies every movement into its real lane and direction", async () => {
    const data = await getDockData(mdb, tenantId, 30);
    const lane = (k: string) => data.lanes.find((l) => l.kind === k) ?? { inbound: 0, outbound: 0 };
    expect(lane("supplier")).toMatchObject({ inbound: 2, outbound: 0 });
    expect(lane("customer")).toMatchObject({ inbound: 1, outbound: 1 });
    expect(lane("adjustment")).toMatchObject({ inbound: 0, outbound: 1 });
    expect(lane("production")).toMatchObject({ inbound: 1, outbound: 1 });
    expect(data.internalTransfers).toBe(1);
    // المجموع = كل الحركات (لا شيء يضيع بين الممرات)
    const laneTotal = data.lanes.reduce((s, l) => s + l.inbound + l.outbound, 0);
    expect(laneTotal + data.internalTransfers).toBe(data.totalMovements);
    expect(data.totalMovements).toBe(8);
    expect(data.discrepancies).toBe(0);
  });

  it("reports racks by stocked items and the true totals", async () => {
    const data = await getDockData(mdb, tenantId, 30);
    expect(data.racksTotal).toBe(3);
    expect(data.itemsOnHand).toBe(2); // المفك والطقم
    expect(data.racks.map((r) => [r.code, r.items])).toEqual([
      ["B", 2],
      ["A", 1],
      ["WH1", 0],
    ]);
    const layout = layoutDock(data);
    expect(layout.racks[0]?.fill).toBeCloseTo(1);
    expect(layout.racks[2]?.fill).toBe(0);
  });

  it("is isolated per store", async () => {
    const data = await getDockData(otherDb, otherTenant, 30);
    expect(data.totalMovements).toBe(0);
    expect(data.lanes).toEqual([]);
    expect(data.racksTotal).toBe(0);
  });
});
