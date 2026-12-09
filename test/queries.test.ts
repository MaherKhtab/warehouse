// استعلامات الشاشات: القوائم والتفاصيل وسجل الحركات — مع التحقق من العزل.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createVariantMatrix,
  getTemplateDetail,
  listStockableVariants,
  listTemplates,
} from "../src/core/services/catalog";
import { listMovements, receiveStock, reverseMovement, transferStock } from "../src/core/services/inventory";
import { createTestDb, type TestDb } from "./helpers/db";
import { seedProduct, seedStore, shirtTemplate, toolTemplate } from "./helpers/fixtures";

let db: TestDb;
let a: Awaited<ReturnType<typeof seedStore>>;
let b: Awaited<ReturnType<typeof seedStore>>;

beforeAll(async () => {
  db = await createTestDb();
  a = await seedStore(db.app);
  b = await seedStore(db.app);
});
afterAll(async () => {
  await db.close();
});

describe("catalog queries", () => {
  it("lists templates with variant counts and sector filter", async () => {
    const shirt = await seedProduct(db.app, a.tenant.id, shirtTemplate, { sku: "Q-SH", attributes: { size: "M", color: "Red" } });
    await createVariantMatrix(db.app, a.tenant.id, shirt.template.id, "QM", { size: ["S", "L"], color: ["Blue"] });
    await seedProduct(db.app, a.tenant.id, { ...toolTemplate, name: "مطرقة" }, { sku: "Q-HM" });

    const all = await listTemplates(db.app, a.tenant.id);
    expect(all.map((t) => [t.name, t.variantCount]).sort()).toEqual([
      ["قميص قطني", 3],
      ["مطرقة", 1],
    ]);
    const clothes = await listTemplates(db.app, a.tenant.id, { sector: "clothes" });
    expect(clothes.map((t) => t.sector)).toEqual(["clothes"]);
    expect(await listTemplates(db.app, b.tenant.id)).toEqual([]);
  });

  it("returns template detail only to the owning tenant", async () => {
    const { template } = await seedProduct(db.app, a.tenant.id, { ...toolTemplate, name: "مفتاح" }, { sku: "Q-KEY" });
    const detail = await getTemplateDetail(db.app, a.tenant.id, template.id);
    expect(detail?.variants.map((v) => v.sku)).toEqual(["Q-KEY"]);
    expect(await getTemplateDetail(db.app, b.tenant.id, template.id)).toBeNull();
  });

  it("exposes tracking flags for stock forms", async () => {
    await seedProduct(
      db.app,
      b.tenant.id,
      { sector: "tools", name: "كابل", unit: "meter" },
      { sku: "Q-CBL" },
    );
    const variants = await listStockableVariants(db.app, b.tenant.id);
    expect(variants).toEqual([
      expect.objectContaining({ sku: "Q-CBL", label: "كابل", unit: "meter", allowFractional: true, trackSerial: false }),
    ]);
  });
});

describe("movement log", () => {
  it("shows paths, newest first, and marks reversed movements", async () => {
    const s = await seedStore(db.app);
    const { variant } = await seedProduct(db.app, s.tenant.id, toolTemplate, { sku: "Q-LOG" });
    const r = await receiveStock(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfA.id, quantity: 5, reference: "INV-1" });
    await transferStock(db.app, s.tenant.id, { variantId: variant.id, fromLocationId: s.shelfA.id, toLocationId: s.shelfB.id, quantity: 2 });
    await reverseMovement(db.app, s.tenant.id, r.movement.id, { reason: "خطأ" }).catch(() => undefined); // يفشل: الرصيد نُقل جزئياً

    const log = await listMovements(db.app, s.tenant.id);
    expect(log.map((m) => [m.type, m.fromPath, m.toPath, m.quantity])).toEqual([
      ["transfer", "WH1/A", "WH1/B", "2.0000"],
      ["receipt", "SUPPLIER", "WH1/A", "5.0000"],
    ]);
    expect(log[1]?.reference).toBe("INV-1");
    expect(log.every((m) => !m.reversed)).toBe(true);

    const t = log[0];
    if (!t) throw new Error("missing transfer");
    await reverseMovement(db.app, s.tenant.id, t.id, { reason: "نقل خاطئ" });
    const after = await listMovements(db.app, s.tenant.id);
    expect(after[0]?.type).toBe("reversal");
    expect(after.find((m) => m.id === t.id)?.reversed).toBe(true);

    expect(await listMovements(db.app, a.tenant.id, { variantId: variant.id })).toEqual([]);
  });
});
