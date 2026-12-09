// تخصيص حقول القطاع على نفس النواة: التحقق من JSONB، القطاعات المفعّلة، مصفوفة النسخ، بحث GIN.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import {
  createProductTemplate,
  createProductVariant,
  createVariantMatrix,
  findVariantsByAttributes,
} from "../src/core/services/catalog";
import { createTenant, updateTenantSectors } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";
import { seedStore, shirtTemplate } from "./helpers/fixtures";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

const isCode = (code: DomainError["code"]) => (e: unknown) => e instanceof DomainError && e.code === code;

describe("sector customization on the unified core", () => {
  it("stores sector-specific attributes in JSONB after preset validation", async () => {
    const s = await seedStore(db.app);
    const drill = await createProductTemplate(db.app, s.tenant.id, {
      sector: "tools",
      name: "مثقاب",
      attributes: { power_source: "electric", voltage: "220", warranty_months: 24 },
    });
    expect(drill.attributes).toEqual({ power_source: "electric", voltage: 220, warranty_months: 24 });

    const vase = await createProductTemplate(db.app, s.tenant.id, {
      sector: "homeware",
      name: "مزهرية",
      attributes: { material: "سيراميك", is_fragile: true },
    });
    const v = await createProductVariant(db.app, s.tenant.id, {
      templateId: vase.id,
      sku: "VASE-BL",
      attributes: {
        color: "أزرق",
        dimensions: { length: 20, width: 20, height: 35 },
        shipping_dimensions: { length: 25, width: 25, height: 40 },
        shipping_weight_kg: 1.8,
      },
    });
    expect(v.attributes).toMatchObject({ shipping_weight_kg: 1.8, dimensions: { height: 35 } });
  });

  it("rejects fields that belong to another sector or a disabled feature", async () => {
    const s = await seedStore(db.app);
    // الجهد حقل خاص بالعدد — مرفوض للألبسة
    await expect(
      createProductTemplate(db.app, s.tenant.id, { ...shirtTemplate, attributes: { gender: "men", voltage: 220 } }),
    ).rejects.toSatisfy(isCode("VALIDATION"));
    // الضمان ميزة معطّلة في الألبسة
    await expect(
      createProductTemplate(db.app, s.tenant.id, { ...shirtTemplate, attributes: { gender: "men", warranty_months: 6 } }),
    ).rejects.toSatisfy(isCode("VALIDATION"));
    // الحقل الإلزامي (الفئة) مفقود
    await expect(
      createProductTemplate(db.app, s.tenant.id, { sector: "clothes", name: "بنطال", attributes: {} }),
    ).rejects.toSatisfy(isCode("VALIDATION"));
    // التتبع التسلسلي غير مفعّل للألبسة، والوحدة "متر" غير متاحة لها
    await expect(createProductTemplate(db.app, s.tenant.id, { ...shirtTemplate, trackSerial: true })).rejects.toSatisfy(
      isCode("VALIDATION"),
    );
    await expect(createProductTemplate(db.app, s.tenant.id, { ...shirtTemplate, unit: "meter" })).rejects.toSatisfy(
      isCode("VALIDATION"),
    );
  });

  it("refuses products for a sector the tenant has not enabled (enforced in the database)", async () => {
    const owner = await createTestUser(db, "owner");
    const tenant = await createTenant(db.app, { slug: `tools-only-${owner.id.slice(0, 6)}`, name: "عدد فقط", sectors: ["tools"], ownerUserId: owner.id });
    const s = { tenant };
    await expect(createProductTemplate(db.app, s.tenant.id, shirtTemplate)).rejects.toSatisfy(isCode("SECTOR_DISABLED"));

    // تبديل/دمج القطاعات = تغيير إعداد فقط
    // تعديل قطاعات المتجر للمالك فقط (سياسة RLS على tenants): عبر قاعدة مربوطة بعضويته
    await updateTenantSectors(memberDatabase(db.app, owner.id, s.tenant.id), s.tenant.id, ["tools", "clothes"], "tools");
    const shirt = await createProductTemplate(db.app, s.tenant.id, shirtTemplate);
    expect(shirt.sector).toBe("clothes");
  });

  it("generates a size × color matrix atomically", async () => {
    const s = await seedStore(db.app);
    const t = await createProductTemplate(db.app, s.tenant.id, shirtTemplate);
    const variants = await createVariantMatrix(db.app, s.tenant.id, t.id, "ts01", {
      size: ["S", "M", "L"],
      color: ["أحمر", "Black"],
    });
    expect(variants.map((v) => v.sku)).toEqual([
      "TS01-S-C1", "TS01-S-BLACK", "TS01-M-C1", "TS01-M-BLACK", "TS01-L-C1", "TS01-L-BLACK",
    ]);

    // مقاس غير صالح → لا تُنشأ أي نسخة
    const t2 = await createProductTemplate(db.app, s.tenant.id, { ...shirtTemplate, name: "قميص 2" });
    await expect(
      createVariantMatrix(db.app, s.tenant.id, t2.id, "ts02", { size: ["M", "HUGE"], color: ["أبيض"] }),
    ).rejects.toSatisfy(isCode("VALIDATION"));
    const count = await withTenant(db.app, s.tenant.id, async (tx) =>
      (await tx.query("SELECT 1 FROM product_variants WHERE template_id = $1", [t2.id])).rows.length,
    );
    expect(count).toBe(0);

    // الأدوات لا تملك مصفوفة نسخ
    const tool = await createProductTemplate(db.app, s.tenant.id, { sector: "tools", name: "مطرقة" });
    await expect(createVariantMatrix(db.app, s.tenant.id, tool.id, "HM", { size: ["1"] })).rejects.toSatisfy(
      isCode("VALIDATION"),
    );
  });

  it("finds variants by JSONB containment", async () => {
    const s = await seedStore(db.app);
    const t = await createProductTemplate(db.app, s.tenant.id, shirtTemplate);
    await createVariantMatrix(db.app, s.tenant.id, t.id, "TS", { size: ["M", "L"], color: ["Red", "Blue"] });
    const found = await findVariantsByAttributes(db.app, s.tenant.id, { size: "M" });
    expect(found.map((v) => v.sku)).toEqual(["TS-M-BLUE", "TS-M-RED"]);
  });

  it("has a GIN index on variant attributes and B-tree indexes on hot columns", async () => {
    const { rows } = await db.pg.query<{ indexname: string; indexdef: string }>(
      "SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'product_variants'",
    );
    const defs = Object.fromEntries(rows.map((r) => [r.indexname, r.indexdef]));
    expect(defs.product_variants_attributes_gin).toMatch(/USING gin \(attributes jsonb_path_ops\)/);
    expect(defs.product_variants_sku_uk).toMatch(/btree \(tenant_id, sku\)/);
    expect(defs.product_variants_barcode_uk).toMatch(/btree \(tenant_id, barcode\)/);
  });
});
