// حد إعادة الطلب وتنبيهات النقص وبحث الكتالوج: محسوبة من الدفتر، ومعزولة بالمتجر (RLS).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { createProductTemplate, createProductVariant, listTemplates, setReorderPoint } from "../src/core/services/catalog";
import { issueStock, listLowStock, receiveStock, transferStock } from "../src/core/services/inventory";
import { createLocation } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let tenantId: string;
let mdb: Database;
let other: { tenantId: string; mdb: Database };
let shelf: string;
let rcv: string;
let helmet: string;

const isCode = (code: DomainError["code"]) => (e: unknown) => e instanceof DomainError && e.code === code;

async function store(label: string) {
  const user = await createTestUser(db, label);
  const id = (await createTenant(db.app, { slug: `ro-${label}`, name: label, sectors: ["warehouse"], ownerUserId: user.id })).id;
  return { tenantId: id, mdb: memberDatabase(db.app, user.id, id) };
}

beforeAll(async () => {
  db = await createTestDb();
  ({ tenantId, mdb } = await store("main"));
  other = await store("other");
  rcv = (await createLocation(mdb, tenantId, { code: "RCV", name: "استلام", kind: "zone" })).id;
  shelf = (await createLocation(mdb, tenantId, { code: "S1", name: "رف", kind: "shelf" })).id;
  const t = await createProductTemplate(mdb, tenantId, { sector: "warehouse", name: "خوذة أمان", category: "معدات السلامة" });
  helmet = (await createProductVariant(mdb, tenantId, { templateId: t.id, sku: "HLM-Y", reorderPoint: 5 })).id;
});
afterAll(async () => {
  await db.close();
});

describe("reorder point", () => {
  it("is stored on the variant and validated (service and database)", async () => {
    expect((await setReorderPoint(mdb, tenantId, helmet, "5")).reorderPoint).toBe("5.0000");
    await expect(setReorderPoint(mdb, tenantId, helmet, "-1")).rejects.toSatisfy(isCode("VALIDATION"));
    // حتى لو تجاوز أحد الخدمة: قيد CHECK في القاعدة
    await expect(
      withTenant(mdb, tenantId, (tx) => tx.query("UPDATE product_variants SET reorder_point = -3 WHERE id = $1", [helmet])),
    ).rejects.toMatchObject({ code: "VALIDATION", details: { database: expect.stringMatching(/reorder_point/) } });
  });

  it("raises a low-stock alert from ledger balances only, across physical locations", async () => {
    // بلا رصيد: 0 ≤ 5 → تنبيه، دون موقع استلام سابق
    expect((await listLowStock(mdb, tenantId))[0]).toMatchObject({ sku: "HLM-Y", onHand: "0", lastReceiptLocationId: null });

    await receiveStock(mdb, tenantId, { variantId: helmet, locationId: rcv, quantity: 8 });
    await transferStock(mdb, tenantId, { variantId: helmet, fromLocationId: rcv, toLocationId: shelf, quantity: 3 });
    expect(await listLowStock(mdb, tenantId)).toEqual([]); // 8 > 5 (النقل لا يغيّر المجموع)

    await issueStock(mdb, tenantId, { variantId: helmet, locationId: shelf, quantity: 3 });
    const [row] = await listLowStock(mdb, tenantId);
    expect(row).toMatchObject({ sku: "HLM-Y", onHand: "5.0000", reorderPoint: "5.0000", suggested: "5.0000", lastReceiptLocationId: rcv });

    await setReorderPoint(mdb, tenantId, helmet, null); // إلغاء التنبيه
    expect(await listLowStock(mdb, tenantId)).toEqual([]);
    await setReorderPoint(mdb, tenantId, helmet, 5);
  });

  it("is isolated per store", async () => {
    expect(await listLowStock(other.mdb, other.tenantId)).toEqual([]);
    // نسخة متجر آخر غير مرئية: كأنها غير موجودة
    await expect(setReorderPoint(other.mdb, other.tenantId, helmet, 1)).rejects.toSatisfy(isCode("NOT_FOUND"));
    expect((await listLowStock(mdb, tenantId)).map((r) => r.sku)).toEqual(["HLM-Y"]);
  });
});

describe("catalog search", () => {
  it("normalises Arabic spelling and searches variant codes", async () => {
    expect((await listTemplates(mdb, tenantId, { q: "خوذه" })).map((t) => t.name)).toEqual(["خوذة أمان"]);
    expect((await listTemplates(mdb, tenantId, { q: "اَمان" })).length).toBe(1); // تشكيل وهمزة
    expect((await listTemplates(mdb, tenantId, { q: "hlm-y" })).length).toBe(1);
    expect((await listTemplates(mdb, tenantId, { q: "سلامه" })).length).toBe(1); // الفئة
    expect(await listTemplates(mdb, tenantId, { q: "غير موجود" })).toEqual([]);
    expect(await listTemplates(other.mdb, other.tenantId, { q: "خوذه" })).toEqual([]);
  });
});
