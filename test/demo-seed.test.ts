// البيانات التجريبية: مستودع متكامل في معاملة واحدة ذرية، متوازن، ومعزول للمتجر.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isValidGtin } from "../src/core/barcode/gtin";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import { getDockData } from "../src/core/services/dashboard";
import { demoBarcode, seedDemoWarehouse } from "../src/core/services/demo-seed";
import { getStockOnHand, listLowStock, listMovements, verifyLedger } from "../src/core/services/inventory";
import { listTemplates } from "../src/core/services/catalog";
import { createLocation, listLocations } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;

async function newStore(label: string) {
  const user = await createTestUser(db, label);
  const tenant = await createTenant(db.app, { slug: `seed-${label}-${user.id.slice(0, 6)}`, name: label, sectors: ["warehouse"], ownerUserId: user.id });
  return { tenantId: tenant.id, mdb: memberDatabase(db.app, user.id, tenant.id) };
}

beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

describe("seedDemoWarehouse", () => {
  it("builds a complete, balanced warehouse on a trial store", async () => {
    const { tenantId, mdb } = await newStore("full");
    const result = await seedDemoWarehouse(mdb, tenantId);
    expect(result).toMatchObject({ locations: 15, products: 12, variants: 16 });
    // + تشغيلات اللاصق + الأجهزة التسلسلية + تجميع الطقم (3 أطراف) + استلام أمر PO-2001 + شحنة الفرع
    // + المؤسسي: نقل للممر Z + تجميع طبلية + مهمة تسكين + سحب موجة SO-5002 (سطران) + سحب SO-5004
    expect(result.movements).toBe(13 + 12 + 10 + 1 + 4 + 4 + 3 + 1 + 1 + 1 + 1 + 1 + 2 + 1);

    const locations = (await listLocations(mdb, tenantId)).filter((l) => !l.isVirtual).map((l) => l.path);
    expect([...locations].sort()).toEqual(
      ["BR", "BR/B1", "MAIN", "MAIN/A", "MAIN/A/A0", "MAIN/A/A1", "MAIN/A/A1/A1-01", "MAIN/A/A2", "MAIN/DMG", "MAIN/QRN", "MAIN/RCV", "MAIN/STG", "MAIN/Z", "MAIN/Z/Z1"]
        .concat(locations.filter((p) => /^MAIN\/RCV\/\d{18}$/.test(p)))
        .sort(),
    );

    const templates = await listTemplates(mdb, tenantId);
    expect(templates).toHaveLength(12);
    expect(templates.some((t) => t.isKit)).toBe(true);
    expect(templates.some((t) => t.trackLot) && templates.some((t) => t.trackSerial)).toBe(true);
    expect(templates.every((t) => t.sector === "warehouse")).toBe(true);

    const onHand = await getStockOnHand(mdb, tenantId);
    const at = (path: string, sku: string) =>
      onHand.find((r) => r.locationPath === path && r.variantId && skuOf.get(r.variantId) === sku)?.quantity;
    const variants = await withTenant(mdb, tenantId, async (tx) => (await tx.query<{ id: string; sku: string; barcode: string }>("SELECT id, sku, barcode FROM product_variants")).rows);
    const skuOf = new Map(variants.map((v) => [v.id, v.sku]));
    expect(variants.every((v) => isValidGtin(v.barcode) && v.barcode.startsWith("2"))).toBe(true);
    expect(at("MAIN/A/A1", "BOX-6040")).toBe("120.0000"); // 300 − 120 − 60
    expect(at("MAIN/Z/Z1", "BOX-6040")).toBe("100.0000"); // 400 − 300 نُقلت للممر الخلفي (مثال تحسين المواقع)
    expect(at("MAIN/A/A2", "FILM-23")).toBe("107.7500"); // 150 − 42.25 (كمية عشرية بالكيلو)
    expect(at("MAIN/A/A1", "VST-XL")).toBe("44.0000"); // 49 بعد الجرد − 5 جُهِّزت للطلب SO-5004
    // التشغيلات منفصلة بالرصيد: الأقدم على الرف بعد الصرف، والأحدث في الاستلام
    expect(onHand.find((r) => r.lotCode === "GL-2026-07" && r.locationPath === "MAIN/A/A2")?.quantity).toBe("3.0000");
    expect(onHand.find((r) => r.lotCode === "GL-2026-11")?.expiresOn).toBe("2027-11-30");
    expect(onHand.filter((r) => r.serialNumber).map((r) => r.serialNumber).sort()).toEqual(["SCN-0001", "SCN-0003"]);

    // تنبيهات إعادة الطلب ظاهرة فوراً
    const low = (await listLowStock(mdb, tenantId)).map((r) => r.sku).sort();
    expect(low).toEqual(["GLUE-5L", "GLV-L", "HLM-Y", "SCN-BT", "TAPE-48"]);

    expect(await verifyLedger(mdb, tenantId)).toEqual([]);
    expect((await listMovements(mdb, tenantId, { limit: 500 })).length).toBe(result.movements);

    // الرصيف يرى النشاط فوراً
    const dock = await getDockData(mdb, tenantId, 30);
    expect(dock.lanes.find((l) => l.kind === "supplier")?.inbound).toBe(13 + 2 + 3 + 1);
    expect(dock.lanes.find((l) => l.kind === "customer")?.outbound).toBe(10 + 1 + 1 + 3); // + سحب الموجة وSO-5004
    expect(dock.internalTransfers).toBe(13 + 3); // + الممر Z والطبلية ومهمة التسكين
  });

  it("refuses a store that already has data, and changes nothing", async () => {
    const { tenantId, mdb } = await newStore("busy");
    await createLocation(mdb, tenantId, { code: "X", name: "موجود", kind: "zone" });
    await expect(seedDemoWarehouse(mdb, tenantId)).rejects.toSatisfy((e: unknown) => e instanceof DomainError && e.code === "VALIDATION");
    expect((await listTemplates(mdb, tenantId)).length).toBe(0);
  });

  it("is atomic: a failure midway leaves the store empty", async () => {
    const { tenantId, mdb } = await newStore("atomic");
    // نزرع تعارضاً متأخراً: باركود البيانات التجريبية مستخدم مسبقاً في المتجر عبر صنف بنفس الرمز… نحاكيه بجعل
    // آخر رمز (CUT-18) موجوداً في جدول آخر غير متاح؛ الأبسط: نجعل المعاملة تفشل بعد إنشاء المواقع بإغلاق الصلاحية.
    const failing = {
      ...mdb,
      transaction: <T,>(fn: Parameters<typeof mdb.transaction<T>>[0]) =>
        mdb.transaction(async (tx) => {
          let calls = 0;
          return fn({
            query: async (text, params) => {
              calls++;
              if (/INSERT INTO stock_movements/.test(text) && calls > 60) throw new Error("simulated crash");
              return tx.query(text, params);
            },
          });
        }),
    };
    await expect(seedDemoWarehouse(failing, tenantId)).rejects.toThrow(/simulated crash/);
    expect((await listLocations(mdb, tenantId)).filter((l) => !l.isVirtual)).toEqual([]);
    expect(await listTemplates(mdb, tenantId)).toEqual([]);
  });

  it("is isolated per store and uses the internal-use barcode range", async () => {
    const a = await newStore("iso-a");
    const b = await newStore("iso-b");
    await seedDemoWarehouse(a.mdb, a.tenantId);
    await seedDemoWarehouse(b.mdb, b.tenantId); // نفس الرموز والباركودات في متجر آخر: مسموح (الفريد لكل متجر)
    expect((await listTemplates(b.mdb, b.tenantId)).length).toBe(12);
    expect(demoBarcode(1)).toMatch(/^20\d{11}$/);
  });
});
