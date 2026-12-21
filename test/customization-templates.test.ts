// قوالب التخصيص: تُحفظ من متجر وتُطبَّق على آخر في مسودة؛ لا ترابط بين المتاجر بعد التطبيق،
// وما لا يناسب قطاعات المتجر يُسقط، وتعارض الأنواع يُرفض قبل أي تغيير.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { withTenant } from "../src/core/db/tenant-context";
import {
  adminCreateCustomField,
  adminGetDraft,
  adminPublishDraft,
  adminSaveFieldSettings,
  getTenantCustomization,
} from "../src/core/services/customization";
import {
  adminApplyTemplate,
  adminCopyFromTenant,
  adminDeleteTemplate,
  adminListTemplates,
  adminSaveTemplate,
  adminUpdateTemplate,
} from "../src/core/services/customization-templates";
import { adminSetFeature, getEnabledFeatures } from "../src/core/services/features";
import { createTestDb, type TestDb } from "./helpers/db";
import { seedStore } from "./helpers/fixtures";

let db: TestDb;
let a: Awaited<ReturnType<typeof seedStore>>;
let b: Awaited<ReturnType<typeof seedStore>>;
let toolsOnly: Awaited<ReturnType<typeof seedStore>>;
const actor = { email: "owner@platform.test" };
let templateId: string;

beforeAll(async () => {
  db = await createTestDb();
  a = await seedStore(db.app, ["clothes", "tools"]);
  b = await seedStore(db.app, ["clothes", "tools"]);
  toolsOnly = await seedStore(db.app, ["tools"]);
  await adminSaveFieldSettings(db.owner, a.tenant.id, "template", [{ fieldKey: "core:brand", label: "الماركة" }, { fieldKey: "attr:fabric", label: "الخامة" }], actor);
  await adminCreateCustomField(db.owner, a.tenant.id, { form: "variant", key: "supplier_ref", label: "مرجع المورد", type: "text" }, actor);
  await adminSetFeature(db.owner, a.tenant.id, "labels", false, actor);
});
afterAll(async () => {
  await db.close();
});

async function rejects(p: Promise<unknown>): Promise<DomainError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof DomainError) return e;
    throw e;
  }
  throw new Error("expected rejection");
}

describe("customization templates", () => {
  it("saves a store's settings as a platform template", async () => {
    const t = await adminSaveTemplate(db.owner, { tenantId: a.tenant.id, name: "متجر ألبسة", description: "الماركة والخامة" }, actor);
    templateId = t.id;
    expect(t.sectors).toEqual(["clothes", "tools"]);
    expect(t.snapshot.settings).toHaveLength(2);
    expect(t.snapshot.customFields.map((f) => f.key)).toEqual(["supplier_ref"]);
    expect(t.snapshot.features).toEqual({ labels: false });
    expect((await adminListTemplates(db.owner)).map((x) => x.name)).toEqual(["متجر ألبسة"]);
  });

  it("refuses a duplicate name unless replacing", async () => {
    const e = await rejects(adminSaveTemplate(db.owner, { tenantId: b.tenant.id, name: " متجر ألبسة " }, actor));
    expect(e.code).toBe("ALREADY_EXISTS");
    const replaced = await adminSaveTemplate(db.owner, { tenantId: a.tenant.id, name: "متجر ألبسة", replace: true }, actor);
    expect(replaced.id).toBe(templateId);
  });

  it("applies a template to another store in a draft, then publish makes it identical", async () => {
    await adminApplyTemplate(db.owner, b.tenant.id, templateId, {}, actor);
    expect(await getTenantCustomization(db.app, b.tenant.id)).toEqual({ settings: [], customFields: [] });
    const draft = await adminGetDraft(db.owner, b.tenant.id);
    expect(draft?.changes.length).toBe(4);
    await adminPublishDraft(db.owner, b.tenant.id, actor);
    const cb = await getTenantCustomization(db.app, b.tenant.id);
    expect(cb.settings.map((s) => s.label).sort()).toEqual(["الخامة", "الماركة"]);
    expect(cb.customFields.map((f) => f.key)).toEqual(["supplier_ref"]);
    expect((await getEnabledFeatures(db.app, b.tenant.id)).has("labels")).toBe(false);
  });

  it("leaves no link: later edits to the source store do not reach the other store or the template", async () => {
    await adminSaveFieldSettings(db.owner, a.tenant.id, "template", [], actor);
    expect((await getTenantCustomization(db.app, b.tenant.id)).settings).toHaveLength(2);
    expect((await adminListTemplates(db.owner))[0]?.snapshot.settings).toHaveLength(2);
    // الخانة المخصصة في B خانة مستقلة بمعرّف مختلف
    const fa = (await getTenantCustomization(db.app, a.tenant.id)).customFields[0]!;
    const fb = (await getTenantCustomization(db.app, b.tenant.id)).customFields[0]!;
    expect(fa.id).not.toBe(fb.id);
  });

  it("drops settings that do not fit the store's sectors and can keep its features", async () => {
    const { dropped } = await adminApplyTemplate(db.owner, toolsOnly.tenant.id, templateId, { keepFeatures: true }, actor);
    expect(dropped.join(" ")).toContain("attr:fabric");
    await adminPublishDraft(db.owner, toolsOnly.tenant.id, actor);
    const c = await getTenantCustomization(db.app, toolsOnly.tenant.id);
    expect(c.settings.map((s) => s.fieldKey)).toEqual(["core:brand"]);
    expect((await getEnabledFeatures(db.app, toolsOnly.tenant.id)).has("labels")).toBe(true);
  });

  it("refuses a template whose custom field clashes in type with the store's, before any change", async () => {
    const c = await seedStore(db.app, ["clothes", "tools"]);
    await adminCreateCustomField(db.owner, c.tenant.id, { form: "variant", key: "supplier_ref", label: "رقم", type: "integer" }, actor);
    const e = await rejects(adminApplyTemplate(db.owner, c.tenant.id, templateId, {}, actor));
    expect(e.code).toBe("CUSTOM_FIELD_RULE");
    expect(await adminGetDraft(db.owner, c.tenant.id)).toBeNull();
  });

  it("renames and deletes templates; stores that used it keep their settings", async () => {
    await adminUpdateTemplate(db.owner, templateId, { name: "ألبسة — أساسي" });
    expect((await adminListTemplates(db.owner))[0]?.name).toBe("ألبسة — أساسي");
    await adminDeleteTemplate(db.owner, templateId);
    expect(await adminListTemplates(db.owner)).toEqual([]);
    expect((await getTenantCustomization(db.app, b.tenant.id)).settings).toHaveLength(2);
  });

  it("is invisible to store users", async () => {
    await expect(withTenant(db.app, a.tenant.id, (tx) => tx.query("SELECT * FROM customization_templates"))).rejects.toThrow(/permission denied/);
  });
});

describe("copy settings from one store to another", () => {
  it("copies the source's live settings into the target's draft, without values or links", async () => {
    const src = await seedStore(db.app, ["clothes", "tools"]);
    const dst = await seedStore(db.app, ["clothes", "tools"]);
    await adminSaveFieldSettings(db.owner, src.tenant.id, "variant", [{ fieldKey: "core:barcode", hidden: true }], actor);
    await adminCreateCustomField(db.owner, src.tenant.id, { form: "location", key: "zone_temp", label: "الحرارة", type: "number" }, actor);
    await adminSetFeature(db.owner, src.tenant.id, "voice", false, actor);

    await adminCopyFromTenant(db.owner, dst.tenant.id, src.tenant.id, { keepFeatures: true }, actor);
    expect(await getTenantCustomization(db.app, dst.tenant.id)).toEqual({ settings: [], customFields: [] });
    const draft = await adminGetDraft(db.owner, dst.tenant.id);
    expect(draft?.changes.map((c) => c.text)).toEqual([
      "إخفاء «الباركود» في نموذج النسخة",
      "خانة مخصصة جديدة «الحرارة» (رقم عشري) في نموذج الموقع",
    ]);
    await adminPublishDraft(db.owner, dst.tenant.id, actor);
    const c = await getTenantCustomization(db.app, dst.tenant.id);
    expect(c.customFields.map((f) => f.key)).toEqual(["zone_temp"]);
    expect((await getEnabledFeatures(db.app, dst.tenant.id)).has("voice")).toBe(true);
    // المصدر لم يتغير
    expect((await getTenantCustomization(db.app, src.tenant.id)).settings).toHaveLength(1);
  });

  it("refuses copying a store onto itself", async () => {
    const e = await rejects(adminCopyFromTenant(db.owner, a.tenant.id, a.tenant.id, {}, actor));
    expect(e.code).toBe("VALIDATION");
  });
});
