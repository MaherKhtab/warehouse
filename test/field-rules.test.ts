// قواعد الخانة المخصصة: حدود وصيغ وشرط ظهور، مفروضة على الخادم، لزبون واحد، وتنتقل مع السجل والقوالب.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { validateCustomValues, type CustomFieldDef } from "../src/core/customization";
import { describeRules, isShown, parseRules, ruleError } from "../src/core/field-rules";
import { createProductTemplate } from "../src/core/services/catalog";
import { adminCreateCustomField, adminListRevisions, adminRestoreRevision, adminUpdateCustomField, getCustomValues, getTenantCustomization, setRecordCustomValues } from "../src/core/services/customization";
import { ImpactConfirmationRequired } from "../src/core/services/customization-impact";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, type TestDb } from "./helpers/db";
import { toolTemplate } from "./helpers/fixtures";

describe("rules, pure", () => {
  it("keeps only what suits the type", () => {
    expect(parseRules({ min: "1", max: 9, format: "email", from: "2026-01-01" }, "integer")).toEqual({ rules: { min: 1, max: 9 }, errors: [] });
    expect(parseRules({ min: 9, max: 1 }, "number").errors).toHaveLength(1);
    expect(parseRules({ min: "" }, "text").rules).toBeUndefined();
    expect(parseRules({ when: { field: "attr:x", in: [] } }, "text").errors).toHaveLength(1);
    expect(parseRules("junk", "text")).toEqual({ rules: undefined, errors: [] });
  });
  it("checks values", () => {
    expect([ruleError("text", { format: "phone" }, "0985 414 993"), ruleError("text", { min: 17, max: 17 }, "123")]).toEqual([null, "17 حرفاً على الأقل"]);
    expect([ruleError("integer", { max: 5 }, 6), ruleError("date", { from: "2026-01-01" }, "2025-12-31")]).toEqual(["أكبر قيمة 5", "لا يسبق 2026-01-01"]);
  });
  it("matches conditions like a person would", () => {
    const r = { when: { field: "core:category", in: ["أغذية"] } };
    expect([isShown(r, { "core:category": " اغذيه " }), isShown(r, { "core:category": "عدد" }), isShown(r, {})]).toEqual([true, false, false]);
    expect(isShown({ when: { field: "cf:fragile", in: ["false"] } }, {})).toBe(true);
    expect(describeRules("text", { min: 3, ...r }, () => "الفئة")).toBe("3 أحرف على الأقل، تظهر فقط إذا «الفئة» = أغذية");
  });
  it("a hidden field is neither required nor stored", () => {
    const f: CustomFieldDef = { id: "1", form: "template", key: "expiry", label: "الصلاحية", type: "date", required: true, options: [], sortOrder: 1, active: true, rules: { when: { field: "core:category", in: ["أغذية"] } } };
    const c = { settings: [], customFields: [f] };
    expect(validateCustomValues("template", c, { expiry: "2027-01-01" }, { record: { "core:category": "عدد" } })).toEqual({ ok: true, value: { expiry: null } });
    expect(validateCustomValues("template", c, {}, { record: { "core:category": "أغذية" } }).ok).toBe(false);
  });
});

describe("rules on a real store", () => {
  let db: TestDb;
  let a: string;
  let b: string;
  beforeAll(async () => {
    db = await createTestDb();
    a = (await createTenant(db.app, { slug: "r-a", name: "أ", sectors: ["tools"] })).id;
    b = (await createTenant(db.app, { slug: "r-b", name: "ب", sectors: ["tools"] })).id;
  }, 60_000);
  afterAll(() => db.close());
  const make = (tenant: string, name: string, category: string, custom: Record<string, unknown>) => createProductTemplate(db.app, tenant, { ...toolTemplate, name, category, custom });

  it("enforces them when creating and when editing, for that store only", async () => {
    await adminCreateCustomField(db.owner, a, { form: "template", key: "chassis", label: "رقم الهيكل", type: "text", required: true, rules: { min: 5, format: "latin", when: { field: "core:category", in: ["سيارات"] } } });
    const drill = await make(a, "مثقب", "عدد", { chassis: "تجاهلني" });
    expect((await getCustomValues(db.app, a, "template", [drill.id])).get(drill.id)).toBeUndefined();
    await expect(make(a, "سيارة", "سيارات", {})).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(make(a, "سيارة", "سيارات", { chassis: "12" })).rejects.toMatchObject({ code: "VALIDATION" });
    const car = await make(a, "سيارة", "سيارات", { chassis: "WDB12345" });
    await expect(setRecordCustomValues(db.app, a, "template", car.id, { chassis: "؟؟؟؟؟؟" })).rejects.toMatchObject({ code: "VALIDATION" });
    await setRecordCustomValues(db.app, a, "template", car.id, { chassis: "WDB99999" });
    expect((await getCustomValues(db.app, a, "template", [car.id])).get(car.id)).toEqual({ chassis: "WDB99999" });
    expect((await getTenantCustomization(db.app, b)).customFields).toEqual([]);
    await make(b, "سيارة", "سيارات", {});
  });

  it("counts saved values that break a new rule, logs it, and can be undone", async () => {
    await expect(adminUpdateCustomField(db.owner, a, "template/chassis", { rules: { max: 4 } }, undefined, "live", "")).rejects.toThrow(ImpactConfirmationRequired);
    await adminUpdateCustomField(db.owner, a, "template/chassis", { rules: { max: 4 } });
    const [last] = await adminListRevisions(db.owner, a);
    expect(last!.changes.map((c) => c.text)).toEqual(["قواعد «رقم الهيكل»: 4 أحرف على الأكثر"]);
    await adminRestoreRevision(db.owner, a, last!.id, "before");
    expect((await getTenantCustomization(db.app, a)).customFields[0]!.rules).toEqual({ min: 5, format: "latin", when: { field: "core:category", in: ["سيارات"] } });
  });

  it("refuses conditions on unknown or conditional fields", async () => {
    const add = (when: unknown) => adminCreateCustomField(db.owner, a, { form: "template", key: "extra", label: "زيادة", type: "text", rules: { when } });
    await expect(add({ field: "attr:nothing", in: ["x"] })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(add({ field: "cf:chassis", in: ["x"] })).rejects.toMatchObject({ code: "VALIDATION" });
  });
});
