// لوحة الأصناف («منزلي»): التصنيفات بمستويين، حالة الرصيد، تعديل الأسعار جماعياً وسجله المحمي، والنقل بين التصنيفات.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adjustedPrice, categoryLook, normalizeCategory, splitCategory, stockStatus } from "../src/core/catalog-board";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import { adjustPrices, buildCategoryTree, filterBoardRows, listBoardRows, moveToCategory } from "../src/core/services/catalog-board";
import { seedDemoHomeware } from "../src/core/services/demo-seed-homeware";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

describe("categories and status (pure)", () => {
  it("splits two-level categories with any separator and normalizes them", () => {
    expect(splitCategory("المطبخ › أدوات التقطيع")).toEqual({ parent: "المطبخ", child: "أدوات التقطيع" });
    expect(splitCategory("المطبخ/أدوات التقطيع")).toEqual({ parent: "المطبخ", child: "أدوات التقطيع" });
    expect(splitCategory("الإنارة")).toEqual({ parent: "الإنارة", child: null });
    expect(splitCategory(null).parent).toBe("بلا تصنيف");
    expect(normalizeCategory(" المطبخ > أواني الطبخ ")).toBe("المطبخ › أواني الطبخ");
    expect(normalizeCategory("  ")).toBeNull();
  });

  it("gives every category a stable icon and color", () => {
    expect(categoryLook("كهربائيات صغيرة")).toEqual({ icon: "plug", tone: "amber" });
    expect(categoryLook("أدوات التقطيع").icon).toBe("knife");
    expect(categoryLook("تصنيف جديد تماماً")).toEqual(categoryLook("تصنيف جديد تماماً"));
  });

  it("derives in / low / out from on-hand and reorder point", () => {
    expect(stockStatus(0, 5)).toBe("out");
    expect(stockStatus(-1, null)).toBe("out");
    expect(stockStatus(5, 5)).toBe("low");
    expect(stockStatus(6, 5)).toBe("in");
    expect(stockStatus(1, null)).toBe("in");
  });

  it("adjusts prices with exact cent rounding", () => {
    expect(adjustedPrice(17, 8, 0.05)).toBe(18.35);
    expect(adjustedPrice(8, 8, 0.05)).toBe(8.65);
    expect(adjustedPrice(3.5, 8, 0.05)).toBe(3.8);
    expect(adjustedPrice(85, 8, 1)).toBe(92);
    expect(adjustedPrice(10, -10, 0.01)).toBe(9);
    expect(adjustedPrice(0.05, -90, 0.05)).toBe(0.05); // لا يصير صفراً
  });
});

describe("catalog board on the homeware demo store", () => {
  let db: TestDb;
  beforeAll(async () => {
    db = await createTestDb();
  });
  afterAll(async () => {
    await db.close();
  });

  async function store(label: string) {
    const user = await createTestUser(db, label);
    const tenant = await createTenant(db.app, { slug: `board-${label}-${user.id.slice(0, 6)}`, name: label, sectors: ["homeware"], ownerUserId: user.id });
    const mdb = memberDatabase(db.app, user.id, tenant.id);
    await seedDemoHomeware(mdb, tenant.id);
    return { tenantId: tenant.id, mdb };
  }

  it("lists one row per variant with units, real on-hand, status and the previous price", async () => {
    const { tenantId, mdb } = await store("rows");
    const rows = await listBoardRows(mdb, tenantId);
    const by = (sku: string) => rows.find((r) => r.sku === sku)!;

    expect(by("K-1042")).toMatchObject({ parent: "المطبخ", child: "أدوات التقطيع", unitLabel: "طقم", onHand: 24, status: "in" });
    expect(by("K-1042").uoms).toEqual([{ label: "علبة", factor: 6 }, { label: "كرتونة", factor: 24 }]);
    // رفع 8% بتقريب 0.05 في البيانات التجريبية → السعر السابق يظهر مشطوباً
    expect(by("K-1042")).toMatchObject({ price: 91.8, previousPrice: 85 });
    expect(by("K-1061")).toMatchObject({ onHand: 9, status: "low" }); // حد الطلب 12
    expect(by("K-1080")).toMatchObject({ onHand: 0, status: "out" });
    expect(by("K-1088").previousPrice).toBeNull();

    const tree = buildCategoryTree(rows);
    const kitchen = tree.find((n) => n.name === "المطبخ")!;
    expect(tree[0]!.name).toBe("المطبخ"); // الأكثر أصنافاً أولاً
    expect(kitchen.children.find((c) => c.name === "أدوات التقطيع")).toMatchObject({ count: 6, path: "المطبخ › أدوات التقطيع" });
    expect(kitchen.count).toBe(kitchen.children.reduce((n, c) => n + c.count, 0));

    expect(filterBoardRows(rows, { category: "المطبخ › أدوات التقطيع" })).toHaveLength(6);
    expect(filterBoardRows(rows, { category: "المطبخ" }).length).toBe(kitchen.count);
    expect(filterBoardRows(rows, { category: "المطبخ › أدوات التقطيع", inStock: true }).map((r) => r.sku)).not.toContain("K-1080");
    expect(filterBoardRows(rows, { q: "مبشره" }).map((r) => r.sku)).toEqual(["K-1073"]); // التاء المربوطة = هاء
    expect(filterBoardRows(rows, { q: by("K-1088").barcode! }).map((r) => r.sku)).toEqual(["K-1088"]);
  });

  it("adjusts prices in one transaction and logs every change append-only", async () => {
    const { tenantId, mdb } = await store("prices");
    const rows = await listBoardRows(mdb, tenantId);
    const ids = ["K-1061", "K-1088"].map((sku) => rows.find((r) => r.sku === sku)!.variantId);
    const changes = await adjustPrices(mdb, tenantId, { variantIds: ids, percent: 10, roundTo: 0.5 });
    expect(changes.map((c) => [c.sku, c.oldPrice, c.newPrice])).toEqual([
      ["K-1061", 19.5, 21.5],
      ["K-1088", 12, 13],
    ]);
    const log = await withTenant(mdb, tenantId, async (tx) =>
      (await tx.query<{ old_price: string; new_price: string; reason: string; changed_by: string | null }>(
        "SELECT old_price::text, new_price::text, reason, changed_by FROM price_changes WHERE variant_id = ANY ($1::uuid[]) ORDER BY new_price",
        [ids],
      )).rows,
    );
    expect(log.map((r) => [Number(r.old_price), Number(r.new_price), r.reason])).toEqual([
      [12, 13, "رفع 10%"],
      [19.5, 21.5, "رفع 10%"],
    ]);
    expect(log.every((r) => r.changed_by)).toBe(true);

    // السجل لا يُعدَّل ولا يُحذف: دور التطبيق بلا صلاحية UPDATE/DELETE أصلاً، والمشغّل يحرس حتى المالك
    await expect(withTenant(mdb, tenantId, (tx) => tx.query("UPDATE price_changes SET new_price = 0"))).rejects.toThrow(/permission denied/);
    await expect(withTenant(mdb, tenantId, (tx) => tx.query("DELETE FROM price_changes"))).rejects.toThrow(/permission denied/);
    await expect(db.owner.transaction((tx) => tx.query("UPDATE price_changes SET new_price = 0"))).rejects.toThrow(/append-only|immutable|سجل|W0004/i);

    await expect(adjustPrices(mdb, tenantId, { variantIds: ids, percent: 0, roundTo: 0.05 })).rejects.toBeInstanceOf(DomainError);
    await expect(adjustPrices(mdb, tenantId, { variantIds: ids, percent: 5, roundTo: 0.03 })).rejects.toBeInstanceOf(DomainError);
    await expect(adjustPrices(mdb, tenantId, { variantIds: [], percent: 5, roundTo: 0.05 })).rejects.toBeInstanceOf(DomainError);
  });

  it("cannot touch another store's items or read its price history", async () => {
    const a = await store("iso-a");
    const b = await store("iso-b");
    const foreign = (await listBoardRows(b.mdb, b.tenantId)).find((r) => r.sku === "K-1088")!.variantId;
    await expect(adjustPrices(a.mdb, a.tenantId, { variantIds: [foreign], percent: 5, roundTo: 0.05 })).rejects.toSatisfy(
      (e: unknown) => e instanceof DomainError && e.code === "NOT_FOUND",
    );
    const moved = await moveToCategory(a.mdb, a.tenantId, { variantIds: [foreign], category: "مسروق" });
    expect(moved.templates).toBe(0);
    const visible = await withTenant(a.mdb, a.tenantId, async (tx) =>
      (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM price_changes WHERE variant_id = $1", [foreign])).rows[0]!.n,
    );
    expect(visible).toBe(0);
  });

  it("moves items to another category (the whole product with its variants)", async () => {
    const { tenantId, mdb } = await store("move");
    const rows = await listBoardRows(mdb, tenantId);
    const led = rows.filter((r) => r.sku.startsWith("LED-"));
    const res = await moveToCategory(mdb, tenantId, { variantIds: [led[0]!.variantId], category: "كهربائيات صغيرة/إنارة" });
    expect(res).toEqual({ templates: 1, category: "كهربائيات صغيرة › إنارة" });
    const after = await listBoardRows(mdb, tenantId);
    expect(after.filter((r) => r.sku.startsWith("LED-")).every((r) => r.parent === "كهربائيات صغيرة" && r.child === "إنارة")).toBe(true);
    await expect(moveToCategory(mdb, tenantId, { variantIds: [led[0]!.variantId], category: " " })).rejects.toBeInstanceOf(DomainError);
  });
});
