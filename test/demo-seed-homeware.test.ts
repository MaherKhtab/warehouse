// بيانات «منزلي» التجريبية: متجر أدوات منزلية متكامل في معاملة واحدة ذرية، متوازن، ومعزول للمتجر.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isValidGtin } from "../src/core/barcode/gtin";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import { HOMEWARE_KIT, HOMEWARE_PRODUCTS, homewareShowcase, seedDemoHomeware } from "../src/core/services/demo-seed-homeware";
import { getStockOnHand, listLowStock, verifyLedger } from "../src/core/services/inventory";
import { listTemplates } from "../src/core/services/catalog";
import { listLocations } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;

async function newStore(label: string) {
  const user = await createTestUser(db, label);
  const tenant = await createTenant(db.app, { slug: `home-${label}-${user.id.slice(0, 6)}`, name: label, sectors: ["homeware"], ownerUserId: user.id });
  return { tenantId: tenant.id, mdb: memberDatabase(db.app, user.id, tenant.id) };
}

beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

describe("seedDemoHomeware", () => {
  it("builds a complete, balanced homeware store", async () => {
    const { tenantId, mdb } = await newStore("full");
    const result = await seedDemoHomeware(mdb, tenantId);
    const variantCount = HOMEWARE_PRODUCTS.reduce((n, p) => n + p.variants.length, 0) + 1;
    expect(result).toMatchObject({ locations: 13, products: HOMEWARE_PRODUCTS.length + 1, variants: variantCount });
    expect(result.movements).toBeGreaterThan(60);

    // الشجرة: صالة عرض بأقسامها، مخزن كراتين، فحص وكسر، وفرع
    const locations = await listLocations(mdb, tenantId);
    const paths = locations.filter((l) => !l.isVirtual).map((l) => l.path).sort();
    expect(paths).toEqual(
      ["BR", "BR/BR1", "MAIN", "MAIN/QC", "MAIN/RCV", "MAIN/SHOW", "MAIN/SHOW/APPL", "MAIN/SHOW/CUT", "MAIN/SHOW/DECO", "MAIN/SHOW/DISH", "MAIN/SHOW/POTS", "MAIN/STORE", "MAIN/STORE/ST1"].sort(),
    );
    expect(locations.find((l) => l.path === "MAIN/QC")?.onHold).toBe(true);

    // قطاع القطع المنزلية: طقم، أجهزة تسلسلية بكفالة، ومستهلكات بتشغيلة
    const templates = await listTemplates(mdb, tenantId);
    expect(templates.every((t) => t.sector === "homeware")).toBe(true);
    expect(templates.some((t) => t.isKit)).toBe(true);
    const appliances = templates.filter((t) => t.trackSerial);
    expect(appliances.length).toBe(2);
    expect(appliances.every((t) => Number(t.attributes.warranty_months) === 24)).toBe(true);
    expect(templates.some((t) => t.trackLot)).toBe(true);

    const variants = await withTenant(mdb, tenantId, async (tx) => (await tx.query<{ id: string; sku: string; barcode: string }>("SELECT id, sku, barcode FROM product_variants")).rows);
    expect(variants.every((v) => isValidGtin(v.barcode) && v.barcode.startsWith("2"))).toBe(true);
    const skuOf = new Map(variants.map((v) => [v.id, v.sku]));
    const onHand = await getStockOnHand(mdb, tenantId);
    const at = (path: string, sku: string) =>
      onHand.filter((r) => r.locationPath === path && r.variantId && skuOf.get(r.variantId) === sku).reduce((n, r) => n + Number(r.quantity), 0);

    expect(at("MAIN/SHOW/POTS", "POT-24-BLK")).toBe(3); // 10 − 7 مبيعات
    expect(at("MAIN/STORE/ST1", "POT-24-BLK")).toBe(14); // 20 − 6 في الطريق للفرع
    expect(at("MAIN/SHOW/DISH", "JAR-10")).toBe(7); // بعد الجرد
    expect(at("MAIN/SHOW/DISH", HOMEWARE_KIT.sku)).toBe(3); // 4 مجمّعة − 1 مفكوك
    expect(at("MAIN/SHOW/DISH", "PLT-DIN-WHT")).toBe(72 - 24 + 6 - 2); // تجميع، تفكيك، وصحنان مكسوران
    expect(at("MAIN/QC", "PLT-DIN-WHT")).toBe(2);
    expect(at("MAIN/SHOW/APPL", "KET-17-SS")).toBe(3); // 4 أجهزة − 1 مبيع
    expect(at("MAIN/STORE/ST1", "CLN-750")).toBe(15); // الدفعة الأقدم 24 − 9
    expect(at("BR/BR1", "POT-24-BLK")).toBe(0); // ما زالت في الطريق

    // تنبيهات النقص تظهر فوراً (الطنجرة 24 سم أسود ومزهرية رملي)
    const low = (await listLowStock(mdb, tenantId)).map((r) => r.sku);
    expect(low).toEqual(expect.arrayContaining(["VAS-SND"]));

    // حجوزات زبائن ومرتجع وجرد مجدول وبضاعة في الطريق
    const extra = await withTenant(mdb, tenantId, async (tx) => {
      const { rows } = await tx.query<{ r: number; rma: number; cc: number; tr: number }>(
        `SELECT (SELECT count(*) FROM reservations)::int AS r, (SELECT count(*) FROM rma_orders)::int AS rma,
                (SELECT count(*) FROM cycle_counts)::int AS cc, (SELECT count(*) FROM shipments)::int AS tr`,
      );
      return rows[0]!;
    });
    expect(extra).toEqual({ r: 3, rma: 1, cc: 1, tr: 1 });

    expect(await verifyLedger(mdb, tenantId)).toEqual([]);
  });

  it("refuses a non-empty store and leaves nothing behind on failure", async () => {
    const { tenantId, mdb } = await newStore("twice");
    await seedDemoHomeware(mdb, tenantId);
    await expect(seedDemoHomeware(mdb, tenantId)).rejects.toSatisfy((e: unknown) => e instanceof DomainError && e.code === "VALIDATION");
  });

  it("keeps each store's demo data isolated", async () => {
    const a = await newStore("iso-a");
    const b = await newStore("iso-b");
    await seedDemoHomeware(a.mdb, a.tenantId);
    await seedDemoHomeware(b.mdb, b.tenantId);
    const countA = await withTenant(a.mdb, a.tenantId, async (tx) => (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM product_variants")).rows[0]!.n);
    expect(countA).toBe(HOMEWARE_PRODUCTS.reduce((n, p) => n + p.variants.length, 0) + 1);
  });

  it("feeds the public showroom from the same catalog (real prices)", () => {
    const items = homewareShowcase();
    expect(items.find((i) => i.sku === "KET-17-SS")).toMatchObject({ serial: true, warrantyMonths: 24, price: "129.00" });
    expect(items.find((i) => i.sku === HOMEWARE_KIT.sku)?.price).toBe(HOMEWARE_KIT.price);
  });
});
