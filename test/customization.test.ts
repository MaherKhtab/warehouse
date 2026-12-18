// تخصيص النماذج لكل متجر: أي تعديل من مالك المنصة يطبَّق على المتجر المستهدف وحده،
// والحماية تمنع كسر الخانات الهيكلية والمحاسبية، والقيم المخصصة لا تعبر بين المتاجر.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  EMPTY_CUSTOMIZATION,
  normalizeFieldSettings,
  resolveForm,
  validateCustomValues,
  visibleFields,
} from "../src/core/customization";
import { DomainError } from "../src/core/db/errors";
import { withTenant } from "../src/core/db/tenant-context";
import { PRESETS } from "../src/core/presets";
import { createProductTemplate, createProductVariant, createVariantMatrix } from "../src/core/services/catalog";
import {
  adminCreateCustomField,
  adminDeleteCustomField,
  adminGetTenantCustomization,
  adminSaveFieldSettings,
  adminUpdateCustomField,
  getCustomValues,
  getTenantCustomization,
  setRecordCustomValues,
} from "../src/core/services/customization";
import { createLocation } from "../src/core/services/locations";
import { createTestDb, type TestDb } from "./helpers/db";
import { seedStore, shirtTemplate, toolTemplate } from "./helpers/fixtures";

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

async function rejects(p: Promise<unknown>): Promise<DomainError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof DomainError) return e;
    throw e;
  }
  throw new Error("expected rejection");
}

const NEW_TABLES = ["tenant_field_settings", "tenant_custom_fields", "custom_field_values"];

describe("database isolation of customization tables", () => {
  it("forces RLS on every customization table", async () => {
    const { rows } = await db.pg.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      "SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = ANY($1::text[])",
      [NEW_TABLES],
    );
    expect(rows).toHaveLength(3);
    for (const r of rows) expect([r.relname, r.relrowsecurity, r.relforcerowsecurity]).toEqual([r.relname, true, true]);
  });

  it("store users cannot write definitions — only the platform owner connection can", async () => {
    const e1 = await rejects(
      withTenant(db.app, a.tenant.id, (tx) =>
        tx.query("INSERT INTO tenant_field_settings (tenant_id, form, field_key, hidden) VALUES ($1, 'template', 'core:brand', true)", [a.tenant.id]),
      ),
    );
    expect(e1.code).toBe("PERMISSION_DENIED");
    const e2 = await rejects(
      withTenant(db.app, a.tenant.id, (tx) =>
        tx.query("INSERT INTO tenant_custom_fields (tenant_id, form, key, label, type) VALUES ($1, 'template', 'x1', 'x', 'text')", [a.tenant.id]),
      ),
    );
    expect(e2.code).toBe("PERMISSION_DENIED");
  });

  it("adds no column to catalog, location, ledger or accounting tables", async () => {
    const { rows } = await db.pg.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND column_name ~ '^(custom|cf)_' AND table_name <> 'custom_field_values'`,
    );
    expect(rows).toEqual([]);
  });
});

describe("field settings apply to one store only", () => {
  it("hides, relabels, reorders and requires fields for store A without touching store B", async () => {
    await adminSaveFieldSettings(db.owner, a.tenant.id, "template", [
      { fieldKey: "core:brand", required: true, label: "الماركة", sortOrder: 5 },
      { fieldKey: "core:category", hidden: true },
      { fieldKey: "attr:fabric", label: "الخامة" },
    ]);

    const ca = await getTenantCustomization(db.app, a.tenant.id);
    const cb = await getTenantCustomization(db.app, b.tenant.id);
    expect(ca.settings).toHaveLength(3);
    expect(cb).toEqual(EMPTY_CUSTOMIZATION);

    const formA = resolveForm("template", [PRESETS.clothes], ca);
    const formB = resolveForm("template", [PRESETS.clothes], cb);
    const brandA = formA.find((f) => f.id === "core:brand");
    expect(brandA).toMatchObject({ label: "الماركة", required: true, order: 5 });
    expect(formA[0]?.id).toBe("core:brand");
    expect(visibleFields(formA).some((f) => f.id === "core:category")).toBe(false);
    expect(formA.find((f) => f.id === "attr:fabric")?.label).toBe("الخامة");

    expect(formB.find((f) => f.id === "core:brand")).toMatchObject({ label: "العلامة التجارية", required: false });
    expect(visibleFields(formB).some((f) => f.id === "core:category")).toBe(true);
  });

  it("enforces the required override on the server for store A only", async () => {
    const e = await rejects(createProductTemplate(db.app, a.tenant.id, toolTemplate));
    expect(e.code).toBe("VALIDATION");
    expect(e.message).toContain("الماركة");
    // نفس الطلب في متجر B ينجح
    await expect(createProductTemplate(db.app, b.tenant.id, toolTemplate)).resolves.toMatchObject({ name: toolTemplate.name });
    await expect(createProductTemplate(db.app, a.tenant.id, { ...toolTemplate, brand: "بوش" })).resolves.toMatchObject({ brand: "بوش" });
  });

  it("can make a preset-required attribute optional for one store", async () => {
    // «الفئة» (gender) إلزامية في قطاع الألبسة افتراضياً
    await adminSaveFieldSettings(db.owner, a.tenant.id, "template", [
      { fieldKey: "core:brand", required: true, label: "الماركة", sortOrder: 5 },
      { fieldKey: "attr:gender", required: false },
    ]);
    const shirtNoGender = { ...shirtTemplate, brand: "x", attributes: { fabric: "قطن" } };
    await expect(createProductTemplate(db.app, a.tenant.id, shirtNoGender)).resolves.toBeTruthy();
    const e = await rejects(createProductTemplate(db.app, b.tenant.id, shirtNoGender));
    expect(e.code).toBe("VALIDATION");
  });

  it("stores only differences from the default, and an empty save resets the form", async () => {
    const r = normalizeFieldSettings("template", [PRESETS.clothes], [
      { fieldKey: "core:brand", required: false, label: "العلامة التجارية", sortOrder: 30 },
      { fieldKey: "core:category", label: "  " },
    ]);
    expect(r).toEqual({ ok: true, rows: [] });
    await adminSaveFieldSettings(db.owner, b.tenant.id, "template", []);
    expect((await getTenantCustomization(db.app, a.tenant.id)).settings.length).toBeGreaterThan(0);
  });
});

describe("protected fields", () => {
  it.each([
    ["core:name", "structural"],
    ["core:unit", "structural"],
    ["core:base_cost", "accounting"],
    ["core:base_price", "accounting"],
  ])("refuses to hide %s (%s)", async (fieldKey) => {
    const e = await rejects(adminSaveFieldSettings(db.owner, b.tenant.id, "template", [{ fieldKey, hidden: true }]));
    expect(e.code).toBe("VALIDATION");
  });

  it("refuses to make structural fields optional and to hide matrix axes", async () => {
    expect((await rejects(adminSaveFieldSettings(db.owner, b.tenant.id, "variant", [{ fieldKey: "core:sku", required: false }]))).code).toBe("VALIDATION");
    expect((await rejects(adminSaveFieldSettings(db.owner, b.tenant.id, "variant", [{ fieldKey: "attr:size", hidden: true }]))).code).toBe("VALIDATION");
    expect((await rejects(adminSaveFieldSettings(db.owner, b.tenant.id, "variant", [{ fieldKey: "core:price", hidden: true }]))).code).toBe("VALIDATION");
    expect((await rejects(adminSaveFieldSettings(db.owner, b.tenant.id, "location", [{ fieldKey: "core:code", hidden: true }]))).code).toBe("VALIDATION");
  });

  it("refuses unknown field keys and does not leave partial settings behind", async () => {
    await rejects(adminSaveFieldSettings(db.owner, b.tenant.id, "template", [{ fieldKey: "core:brand", required: true }, { fieldKey: "core:nope" }]));
    expect((await getTenantCustomization(db.app, b.tenant.id)).settings).toEqual([]);
  });

  it("allows relabelling and reordering protected fields", async () => {
    await adminSaveFieldSettings(db.owner, b.tenant.id, "template", [{ fieldKey: "core:base_cost", label: "سعر الشراء", sortOrder: 1 }]);
    const form = resolveForm("template", [PRESETS.tools], await getTenantCustomization(db.app, b.tenant.id));
    expect(form[0]).toMatchObject({ id: "core:base_cost", label: "سعر الشراء", hidden: false });
    await adminSaveFieldSettings(db.owner, b.tenant.id, "template", []);
  });
});

describe("custom fields", () => {
  let warrantyA: string;
  let warrantyB: string;
  let templateA: string;
  let templateB: string;

  it("creates the same key independently in two stores", async () => {
    warrantyA = (await adminCreateCustomField(db.owner, a.tenant.id, { form: "template", key: "supplier_ref", label: "مرجع المورد", type: "text", required: true })).id;
    warrantyB = (await adminCreateCustomField(db.owner, b.tenant.id, { form: "template", key: "supplier_ref", label: "Ref", type: "text" })).id;
    expect(warrantyA).not.toBe(warrantyB);
    const ca = await getTenantCustomization(db.app, a.tenant.id);
    const cb = await getTenantCustomization(db.app, b.tenant.id);
    expect(ca.customFields.map((f) => [f.key, f.label, f.required])).toEqual([["supplier_ref", "مرجع المورد", true]]);
    expect(cb.customFields.map((f) => [f.key, f.label, f.required])).toEqual([["supplier_ref", "Ref", false]]);
  });

  it("enforces required custom fields and stores values linked to the record", async () => {
    const e = await rejects(createProductTemplate(db.app, a.tenant.id, { ...toolTemplate, brand: "x" }));
    expect(e.code).toBe("VALIDATION");
    templateA = (await createProductTemplate(db.app, a.tenant.id, { ...toolTemplate, brand: "x", custom: { supplier_ref: "SUP-1" } })).id;
    templateB = (await createProductTemplate(db.app, b.tenant.id, { ...toolTemplate, custom: { supplier_ref: "B-9" } })).id;
    expect((await getCustomValues(db.app, a.tenant.id, "template", [templateA])).get(templateA)).toEqual({ supplier_ref: "SUP-1" });
    expect((await getCustomValues(db.app, b.tenant.id, "template", [templateB])).get(templateB)).toEqual({ supplier_ref: "B-9" });
  });

  it("never returns another store's values, even when its record id is passed", async () => {
    const leaked = await getCustomValues(db.app, b.tenant.id, "template", [templateA]);
    expect(leaked.size).toBe(0);
  });

  it("rejects a custom key the store does not define", async () => {
    await adminCreateCustomField(db.owner, a.tenant.id, { form: "location", key: "temperature", label: "درجة الحرارة", type: "number" });
    await expect(createLocation(db.app, a.tenant.id, { code: "COLD", name: "مبرد", kind: "zone", custom: { temperature: "4.5" } })).resolves.toBeTruthy();
    const e = await rejects(createLocation(db.app, b.tenant.id, { code: "COLD", name: "مبرد", kind: "zone", custom: { temperature: "4.5" } }));
    expect(e.code).toBe("VALIDATION");
  });

  it("blocks cross-store links inside the database itself", async () => {
    // سياق B يحاول ربط قيمة بخانة A أو بسجل A مباشرة بالـ SQL
    const e1 = await rejects(
      withTenant(db.app, b.tenant.id, (tx) =>
        tx.query("INSERT INTO custom_field_values (tenant_id, field_id, template_id, value) VALUES ($1, $2, $3, '\"x\"')", [b.tenant.id, warrantyA, templateB]),
      ),
    );
    expect(["NOT_FOUND", "CUSTOM_FIELD_RULE"]).toContain(e1.code);
    const e2 = await rejects(
      withTenant(db.app, b.tenant.id, (tx) =>
        tx.query("INSERT INTO custom_field_values (tenant_id, field_id, template_id, value) VALUES ($1, $2, $3, '\"x\"')", [b.tenant.id, warrantyB, templateA]),
      ),
    );
    expect(e2.code).toBe("NOT_FOUND");
    // كتابة باسم متجر A من سياق B ترفضها RLS
    const e3 = await rejects(
      withTenant(db.app, b.tenant.id, (tx) =>
        tx.query("INSERT INTO custom_field_values (tenant_id, field_id, template_id, value) VALUES ($1, $2, $3, '\"x\"')", [a.tenant.id, warrantyA, templateA]),
      ),
    );
    expect(e3).toBeInstanceOf(DomainError);
  });

  it("guards value types and form placement in the database", async () => {
    const e = await rejects(
      withTenant(db.app, a.tenant.id, (tx) =>
        tx.query("INSERT INTO custom_field_values (tenant_id, field_id, template_id, value) VALUES ($1, $2, $3, '42')", [a.tenant.id, warrantyA, templateA]),
      ),
    );
    expect(e.code).toBe("CUSTOM_FIELD_RULE");
    const typeChange = await rejects(
      db.owner.transaction((tx) => tx.query("UPDATE tenant_custom_fields SET type = 'number' WHERE id = $1", [warrantyA])).catch((err) => {
        throw err instanceof DomainError ? err : new DomainError("CUSTOM_FIELD_RULE", String(err));
      }),
    );
    expect(typeChange.code).toBe("CUSTOM_FIELD_RULE");
  });

  it("edits values on an existing record and clears empty ones", async () => {
    await setRecordCustomValues(db.app, b.tenant.id, "template", templateB, { supplier_ref: "" });
    expect((await getCustomValues(db.app, b.tenant.id, "template", [templateB])).size).toBe(0);
    const e = await rejects(setRecordCustomValues(db.app, a.tenant.id, "template", templateA, { supplier_ref: "" }));
    expect(e.code).toBe("VALIDATION"); // إلزامية في A
    await setRecordCustomValues(db.app, b.tenant.id, "template", templateB, { supplier_ref: "B-10" });
  });

  it("archiving and deleting a field in A leaves B's field and values intact", async () => {
    await adminUpdateCustomField(db.owner, a.tenant.id, warrantyA, { active: false });
    expect((await getCustomValues(db.app, a.tenant.id, "template", [templateA])).size).toBe(0);
    // المؤرشفة لا تُلزم ولا تُقبل قيمها
    await expect(createProductTemplate(db.app, a.tenant.id, { ...toolTemplate, brand: "x" })).resolves.toBeTruthy();

    const view = await adminGetTenantCustomization(db.owner, a.tenant.id);
    expect(view.valueCounts[warrantyA]).toBe(1);
    await adminDeleteCustomField(db.owner, a.tenant.id, warrantyA);
    expect((await adminGetTenantCustomization(db.owner, a.tenant.id)).valueCounts[warrantyA]).toBeUndefined();

    expect((await getCustomValues(db.app, b.tenant.id, "template", [templateB])).get(templateB)).toEqual({ supplier_ref: "B-10" });
    expect((await getTenantCustomization(db.app, b.tenant.id)).customFields).toHaveLength(1);
  });

  it("cannot update or delete another store's field by passing its id", async () => {
    expect((await rejects(adminUpdateCustomField(db.owner, a.tenant.id, warrantyB, { label: "اختراق" }))).code).toBe("NOT_FOUND");
    expect((await rejects(adminDeleteCustomField(db.owner, a.tenant.id, warrantyB))).code).toBe("NOT_FOUND");
    expect((await getTenantCustomization(db.app, b.tenant.id)).customFields[0]?.label).toBe("Ref");
  });

  it("validates key, type and options when creating", async () => {
    for (const bad of [
      { form: "template", key: "Bad Key", label: "x", type: "text" },
      { form: "template", key: "name", label: "x", type: "text" }, // خانة أساسية
      { form: "variant", key: "color", label: "x", type: "text" }, // خاصية قطاع
      { form: "template", key: "opts", label: "x", type: "select", options: "" },
      { form: "template", key: "dup_o", label: "x", type: "select", options: "a\na" },
      { form: "nope", key: "abc", label: "x", type: "text" },
      { form: "template", key: "supplier_ref", label: "x", type: "text" }, // مكرر في B
    ]) {
      expect((await rejects(adminCreateCustomField(db.owner, b.tenant.id, bad))).code).toBe("VALIDATION");
    }
  });

  it("applies variant custom fields to matrix variants and validates select options", async () => {
    await adminCreateCustomField(db.owner, b.tenant.id, { form: "variant", key: "grade", label: "الدرجة", type: "select", options: "a|أولى\nb|ثانية", required: true });
    const shirt = await createProductTemplate(db.app, b.tenant.id, shirtTemplate);
    expect((await rejects(createVariantMatrix(db.app, b.tenant.id, shirt.id, "SH", { size: ["M"], color: ["أحمر"] }, { grade: "z" }))).code).toBe("VALIDATION");
    const made = await createVariantMatrix(db.app, b.tenant.id, shirt.id, "SH", { size: ["M", "L"], color: ["أحمر"] }, { grade: "a" });
    const values = await getCustomValues(db.app, b.tenant.id, "variant", made.map((v) => v.id));
    expect([...values.values()]).toEqual([{ grade: "a" }, { grade: "a" }]);
    // متجر A لا يملك الخانة: إنشاء نسخة فيه بلا قيمها مسموح
    const tA = await createProductTemplate(db.app, a.tenant.id, { ...shirtTemplate, brand: "x" });
    await expect(createProductVariant(db.app, a.tenant.id, { templateId: tA.id, sku: "A-1", attributes: { size: "M", color: "أزرق" } })).resolves.toBeTruthy();
  });
});

describe("pure validation", () => {
  it("coerces typed custom values and rejects unknown keys", () => {
    const c = {
      settings: [],
      customFields: [
        { id: "1", form: "template" as const, key: "qty", label: "كمية", type: "integer" as const, required: false, options: [], sortOrder: 1, active: true },
        { id: "2", form: "template" as const, key: "made_on", label: "تاريخ", type: "date" as const, required: false, options: [], sortOrder: 2, active: true },
        { id: "3", form: "template" as const, key: "ok", label: "نعم", type: "boolean" as const, required: false, options: [], sortOrder: 3, active: true },
      ],
    };
    expect(validateCustomValues("template", c, { qty: "7", made_on: "2026-01-02", ok: true })).toEqual({ ok: true, value: { qty: 7, made_on: "2026-01-02", ok: true } });
    expect(validateCustomValues("template", c, { qty: "7.5" }).ok).toBe(false);
    expect(validateCustomValues("template", c, { made_on: "2026-13-45x" }).ok).toBe(false);
    expect(validateCustomValues("template", c, { other: "x" }).ok).toBe(false);
    expect(validateCustomValues("variant", c, { qty: "1" }).ok).toBe(false);
  });

  it("keeps hidden fields valid but optional, so internal callers never break", async () => {
    await adminSaveFieldSettings(db.owner, b.tenant.id, "location", [{ fieldKey: "core:parent_id", hidden: true }]);
    const form = resolveForm("location", [], await getTenantCustomization(db.app, b.tenant.id));
    expect(visibleFields(form).map((f) => f.id)).not.toContain("core:parent_id");
    const child = await createLocation(db.app, b.tenant.id, { code: "C1", name: "خانة", kind: "bin", parentId: b.shelfA.id });
    expect(child.parentId).toBe(b.shelfA.id);
    // المتجر A لم يتأثر
    expect(visibleFields(resolveForm("location", [], await getTenantCustomization(db.app, a.tenant.id))).map((f) => f.id)).toContain("core:parent_id");
  });
});
