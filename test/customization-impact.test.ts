// تحذيرات الأثر قبل تغييرات التخصيص المؤثرة: تُحسب من بيانات المتجر المستهدف وحده،
// والتغيير لا يُطبَّق حتى يُؤكَّد بالبصمة نفسها.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProductTemplate } from "../src/core/services/catalog";
import {
  adminCreateCustomField,
  adminGetDraft,
  adminListRevisions,
  adminSaveFieldSettings,
  adminStartDraft,
  adminDiscardDraft,
  adminUpdateCustomField,
  getTenantCustomization,
} from "../src/core/services/customization";
import { ImpactConfirmationRequired } from "../src/core/services/customization-impact";
import { adminSetFeature, getEnabledFeatures } from "../src/core/services/features";
import { createTestDb, type TestDb } from "./helpers/db";
import { seedStore, toolTemplate } from "./helpers/fixtures";

let db: TestDb;
let a: Awaited<ReturnType<typeof seedStore>>;
let b: Awaited<ReturnType<typeof seedStore>>;
const actor = { email: "owner@platform.test" };

beforeAll(async () => {
  db = await createTestDb();
  a = await seedStore(db.app);
  b = await seedStore(db.app);
  // A: صنفان بلا علامة تجارية وصنف بعلامة؛ B: خمسة أصناف بلا علامة (يجب ألا تُحسب لـ A)
  await createProductTemplate(db.app, a.tenant.id, toolTemplate);
  await createProductTemplate(db.app, a.tenant.id, toolTemplate);
  await createProductTemplate(db.app, a.tenant.id, { ...toolTemplate, brand: "بوش" });
  for (let i = 0; i < 5; i++) await createProductTemplate(db.app, b.tenant.id, toolTemplate);
});
afterAll(async () => {
  await db.close();
});

async function needsConfirm(p: Promise<unknown>): Promise<ImpactConfirmationRequired> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ImpactConfirmationRequired) return e;
    throw e;
  }
  throw new Error("expected a confirmation request");
}

describe("impact warnings before risky changes", () => {
  it("asks to confirm a field that becomes required, counting only this store's empty records", async () => {
    const e = await needsConfirm(adminSaveFieldSettings(db.owner, a.tenant.id, "template", [{ fieldKey: "core:brand", required: true }], actor, "live", ""));
    expect(e.warnings.map((w) => w.text)).toEqual([expect.stringContaining("ولدى العميل 2 صنفاً بلا قيمة")]);
    // لم يُطبَّق شيء ولم تُسجَّل مراجعة
    expect((await getTenantCustomization(db.app, a.tenant.id)).settings).toEqual([]);
    expect(await adminListRevisions(db.owner, a.tenant.id)).toEqual([]);
    // التأكيد بالبصمة نفسها يطبّق التغيير
    await adminSaveFieldSettings(db.owner, a.tenant.id, "template", [{ fieldKey: "core:brand", required: true }], actor, "live", e.token);
    expect((await getTenantCustomization(db.app, a.tenant.id)).settings.map((s) => s.fieldKey)).toEqual(["core:brand"]);
  });

  it("rejects a stale token: a different change needs its own confirmation", async () => {
    const e = await needsConfirm(adminSaveFieldSettings(db.owner, b.tenant.id, "template", [{ fieldKey: "core:brand", required: true }], actor, "live", "stale"));
    expect(e.warnings[0]?.text).toContain("5 صنفاً");
  });

  it("applies harmless changes without asking", async () => {
    await adminSaveFieldSettings(db.owner, a.tenant.id, "template", [{ fieldKey: "core:brand", required: true }, { fieldKey: "core:category", label: "القسم" }], actor, "live", "");
    expect((await getTenantCustomization(db.app, a.tenant.id)).settings).toHaveLength(2);
  });

  it("warns that matrix generation will fail when a non-axis variant attribute becomes required", async () => {
    const e = await needsConfirm(adminSaveFieldSettings(db.owner, a.tenant.id, "variant", [{ fieldKey: "attr:capacity", required: true }], actor, "live", ""));
    expect(e.warnings.map((w) => w.text).join(" ")).toMatch(/توليد مصفوفة النسخ في قطاع «.+» سيُرفض: «السعة أو المقاس»/);
  });

  it("warns that a required parent blocks new root warehouses", async () => {
    const e = await needsConfirm(adminSaveFieldSettings(db.owner, a.tenant.id, "location", [{ fieldKey: "core:parent_id", required: true }], actor, "live", ""));
    expect(e.warnings[0]?.text).toContain("مستودع رئيسي جديد");
  });

  it("warns before archiving a custom field that holds values", async () => {
    const f = await adminCreateCustomField(db.owner, a.tenant.id, { form: "template", key: "supplier_ref", label: "مرجع المورد", type: "text" }, actor);
    await createProductTemplate(db.app, a.tenant.id, { ...toolTemplate, brand: "x", custom: { supplier_ref: "S-1" } });
    const e = await needsConfirm(adminUpdateCustomField(db.owner, a.tenant.id, f.id, { active: false }, actor, "live", ""));
    expect(e.warnings[0]?.text).toContain("فيها 1 قيمة");
    await adminUpdateCustomField(db.owner, a.tenant.id, f.id, { active: false }, actor, "live", e.token);
    expect((await getTenantCustomization(db.app, a.tenant.id)).customFields[0]?.active).toBe(false);
  });

  it("warns before locking a database-enforced feature, not a UI-only one", async () => {
    const e = await needsConfirm(adminSetFeature(db.owner, a.tenant.id, "reservations", false, actor, "live", ""));
    expect(e.warnings[0]?.text).toContain("يُفرض في قاعدة البيانات");
    expect((await getEnabledFeatures(db.app, a.tenant.id)).has("reservations")).toBe(true);
    await adminSetFeature(db.owner, a.tenant.id, "labels", false, actor, "live", "");
    expect((await getEnabledFeatures(db.app, a.tenant.id)).has("labels")).toBe(false);
  });

  it("shows the same warnings in the draft before publishing", async () => {
    await adminStartDraft(db.owner, b.tenant.id, actor);
    await adminSaveFieldSettings(db.owner, b.tenant.id, "template", [{ fieldKey: "core:brand", required: true }], actor, "auto", "");
    const draft = await adminGetDraft(db.owner, b.tenant.id);
    expect(draft?.warnings.map((w) => w.text)).toEqual([expect.stringContaining("5 صنفاً")]);
    await adminDiscardDraft(db.owner, b.tenant.id);
  });
});
