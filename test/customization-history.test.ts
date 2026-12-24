// سجل تغييرات تخصيص المتجر والتراجع: كل تعديل إداري يُسجَّل لمتجره وحده بقبل/بعد،
// والتراجع يعيد الحالة دون حذف أي قيمة مخزنة، ولا يلمس متجراً آخر.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { diffSnapshots, EMPTY_SNAPSHOT, parseSnapshot, sameSnapshot, summarizeChanges } from "../src/core/customization-snapshot";
import { DomainError } from "../src/core/db/errors";
import { withTenant } from "../src/core/db/tenant-context";
import { PRESETS } from "../src/core/presets";
import { createProductTemplate } from "../src/core/services/catalog";
import {
  adminCreateCustomField,
  adminDeleteCustomField,
  adminDiscardDraft,
  adminGetDraft,
  adminListRevisions,
  adminPublishDraft,
  adminStartDraft,
  adminRestoreRevision,
  adminSaveFieldSettings,
  adminUpdateCustomField,
  getCustomValues,
  getTenantCustomization,
} from "../src/core/services/customization";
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

describe("customization revisions", () => {
  it("records one revision per change for the target store only, with who and what", async () => {
    await adminSaveFieldSettings(db.owner, a.tenant.id, "template", [{ fieldKey: "core:brand", label: "الماركة" }], actor);
    const ra = await adminListRevisions(db.owner, a.tenant.id);
    expect(ra).toHaveLength(1);
    expect(ra[0]).toMatchObject({ seq: 1, kind: "fields", actor: "owner@platform.test" });
    expect(ra[0]?.summary).toContain("الماركة");
    expect(ra[0]?.before.settings).toEqual([]);
    expect(ra[0]?.after.settings).toHaveLength(1);
    expect(await adminListRevisions(db.owner, b.tenant.id)).toEqual([]);
  });

  it("does not record a save that changes nothing", async () => {
    await adminSaveFieldSettings(db.owner, a.tenant.id, "template", [{ fieldKey: "core:brand", label: "الماركة" }], actor);
    expect(await adminListRevisions(db.owner, a.tenant.id)).toHaveLength(1);
  });

  it("undoes the latest change and logs the undo as a new revision", async () => {
    await adminSaveFieldSettings(db.owner, a.tenant.id, "template", [{ fieldKey: "core:brand", label: "الماركة" }, { fieldKey: "core:category", hidden: true }], actor);
    const [latest] = await adminListRevisions(db.owner, a.tenant.id);
    expect(latest?.changes.map((c) => c.text).join(" ")).toContain("إخفاء «الفئة»");
    const { revision } = await adminRestoreRevision(db.owner, a.tenant.id, latest!.id, "before", actor);
    expect(revision).toMatchObject({ kind: "restore", restoredFrom: latest!.id });
    const c = await getTenantCustomization(db.app, a.tenant.id);
    expect(c.settings.map((s) => s.fieldKey)).toEqual(["core:brand"]);
    expect((await adminListRevisions(db.owner, a.tenant.id)).map((r) => r.seq)).toEqual([3, 2, 1]);
  });

  it("goes back to an older version (after) and to before the first change", async () => {
    const revs = await adminListRevisions(db.owner, a.tenant.id);
    const second = revs.find((r) => r.seq === 2)!;
    await adminRestoreRevision(db.owner, a.tenant.id, second.id, "after", actor);
    expect((await getTenantCustomization(db.app, a.tenant.id)).settings).toHaveLength(2);
    const first = revs.find((r) => r.seq === 1)!;
    await adminRestoreRevision(db.owner, a.tenant.id, first.id, "before", actor);
    expect((await getTenantCustomization(db.app, a.tenant.id)).settings).toEqual([]);
  });

  it("restoring a state without a custom field archives it and keeps its values", async () => {
    const field = await adminCreateCustomField(db.owner, a.tenant.id, { form: "template", key: "supplier_ref", label: "مرجع المورد", type: "text" }, actor);
    const t = await createProductTemplate(db.app, a.tenant.id, { ...toolTemplate, custom: { supplier_ref: "S-1" } });
    const [created] = await adminListRevisions(db.owner, a.tenant.id);
    expect(created?.kind).toBe("custom_field");
    await adminRestoreRevision(db.owner, a.tenant.id, created!.id, "before", actor);
    const c = await getTenantCustomization(db.app, a.tenant.id);
    expect(c.customFields).toEqual([expect.objectContaining({ id: field.id, active: false })]);
    // القيمة باقية في قاعدة البيانات: إعادة التفعيل تُظهرها كما كانت
    await adminUpdateCustomField(db.owner, a.tenant.id, field.id, { active: true }, actor);
    expect((await getCustomValues(db.app, a.tenant.id, "template", [t.id])).get(t.id)).toEqual({ supplier_ref: "S-1" });
  });

  it("refuses to restore a field whose type changed since (type is immutable)", async () => {
    const field = (await getTenantCustomization(db.app, a.tenant.id)).customFields[0]!;
    const [withText] = await adminListRevisions(db.owner, a.tenant.id);
    await adminDeleteCustomField(db.owner, a.tenant.id, field.id, actor);
    await adminCreateCustomField(db.owner, a.tenant.id, { form: "template", key: "supplier_ref", label: "مرجع", type: "integer" }, actor);
    const e = await rejects(adminRestoreRevision(db.owner, a.tenant.id, withText!.id, "after", actor));
    expect(e.code).toBe("CUSTOM_FIELD_RULE");
    // الرفض ذري: لا مراجعة جديدة ولا تغيير
    expect((await getTenantCustomization(db.app, a.tenant.id)).customFields.map((f) => f.type)).toEqual(["integer"]);
  });

  it("records feature toggles and undoes them", async () => {
    await adminSetFeature(db.owner, a.tenant.id, "labels", false, actor);
    const [rev] = await adminListRevisions(db.owner, a.tenant.id);
    expect(rev).toMatchObject({ kind: "feature" });
    expect(rev?.summary).toContain("قفل ميزة");
    expect((await getEnabledFeatures(db.app, a.tenant.id)).has("labels")).toBe(false);
    await adminRestoreRevision(db.owner, a.tenant.id, rev!.id, "before", actor);
    expect((await getEnabledFeatures(db.app, a.tenant.id)).has("labels")).toBe(true);
    expect((await getEnabledFeatures(db.app, b.tenant.id)).has("labels")).toBe(true);
  });

  it("cannot restore another store's revision by id", async () => {
    const [rev] = await adminListRevisions(db.owner, a.tenant.id);
    const e = await rejects(adminRestoreRevision(db.owner, b.tenant.id, rev!.id, "before", actor));
    expect(e.code).toBe("NOT_FOUND");
    expect(await adminListRevisions(db.owner, b.tenant.id)).toEqual([]);
  });

  it("is invisible to store users and append-only", async () => {
    await expect(withTenant(db.app, a.tenant.id, (tx) => tx.query("SELECT * FROM tenant_customization_revisions"))).rejects.toThrow(
      /permission denied/,
    );
    await expect(db.pg.query("UPDATE tenant_customization_revisions SET summary = 'x'")).rejects.toThrow(/append-only/);
  });
});

describe("draft then publish", () => {
  let c: Awaited<ReturnType<typeof seedStore>>;
  beforeAll(async () => {
    c = await seedStore(db.app);
  });

  it("collects edits in a draft that the store never sees until published", async () => {
    await adminStartDraft(db.owner, c.tenant.id, actor);
    await adminSaveFieldSettings(db.owner, c.tenant.id, "variant", [{ fieldKey: "core:barcode", hidden: true }], actor, "auto");
    const field = await adminCreateCustomField(db.owner, c.tenant.id, { form: "variant", key: "shelf_life", label: "مدة الصلاحية", type: "integer" }, actor, "auto");
    await adminSetFeature(db.owner, c.tenant.id, "labels", false, actor, "auto");
    // تعديل خانة جديدة في المسودة بمرجع النموذج/المفتاح (لا معرّف ثابت لها بعد)
    await adminUpdateCustomField(db.owner, c.tenant.id, "variant/shelf_life", { label: "الصلاحية (أيام)" }, actor, "auto");
    expect(field.label).toBe("مدة الصلاحية");

    // العميل لم يرَ شيئاً، ولا مراجعة بعد
    expect(await getTenantCustomization(db.app, c.tenant.id)).toEqual({ settings: [], customFields: [] });
    expect((await getEnabledFeatures(db.app, c.tenant.id)).has("labels")).toBe(true);
    expect(await adminListRevisions(db.owner, c.tenant.id)).toEqual([]);

    const draft = await adminGetDraft(db.owner, c.tenant.id);
    expect(draft?.changes.map((x) => x.text)).toEqual([
      "إخفاء «الباركود» في نموذج النسخة",
      "خانة مخصصة جديدة «الصلاحية (أيام)» (عدد صحيح) في نموذج النسخة",
      "قفل ميزة «الباركود والملصقات»",
    ]);
    expect(draft?.liveMoved).toBe(false);
  });

  it("validates draft edits with the same rules as live edits", async () => {
    const e = await rejects(adminSaveFieldSettings(db.owner, c.tenant.id, "variant", [{ fieldKey: "core:sku", hidden: true }], actor, "auto"));
    expect(e.code).toBe("VALIDATION");
    expect((await adminGetDraft(db.owner, c.tenant.id))?.changes).toHaveLength(3);
  });

  it("publishes everything at once as one revision that can be undone", async () => {
    const { revision } = await adminPublishDraft(db.owner, c.tenant.id, actor);
    expect(revision).toMatchObject({ seq: 1, kind: "publish" });
    expect(revision?.changes).toHaveLength(3);
    expect(await adminGetDraft(db.owner, c.tenant.id)).toBeNull();
    const live = await getTenantCustomization(db.app, c.tenant.id);
    expect(live.settings.map((s) => s.fieldKey)).toEqual(["core:barcode"]);
    expect(live.customFields.map((f) => [f.key, f.label])).toEqual([["shelf_life", "الصلاحية (أيام)"]]);
    expect((await getEnabledFeatures(db.app, c.tenant.id)).has("labels")).toBe(false);
    // المتجران الآخران لم يتأثرا
    expect((await getTenantCustomization(db.app, b.tenant.id)).customFields).toEqual([]);

    await adminRestoreRevision(db.owner, c.tenant.id, revision!.id, "before", actor);
    expect((await getEnabledFeatures(db.app, c.tenant.id)).has("labels")).toBe(true);
    expect((await getTenantCustomization(db.app, c.tenant.id)).customFields.map((f) => f.active)).toEqual([false]);
  });

  it("removing a live field in the draft archives it on publish (values kept)", async () => {
    const live = (await getTenantCustomization(db.app, c.tenant.id)).customFields[0]!;
    await adminUpdateCustomField(db.owner, c.tenant.id, live.id, { active: true }, actor);
    await adminStartDraft(db.owner, c.tenant.id, actor);
    await adminDeleteCustomField(db.owner, c.tenant.id, "variant/shelf_life", actor, "auto");
    expect((await getTenantCustomization(db.app, c.tenant.id)).customFields.map((f) => f.active)).toEqual([true]);
    await adminPublishDraft(db.owner, c.tenant.id, actor);
    expect((await getTenantCustomization(db.app, c.tenant.id)).customFields).toEqual([expect.objectContaining({ id: live.id, active: false })]);
  });

  it("flags a draft whose live settings moved, and discards without touching live", async () => {
    await adminStartDraft(db.owner, c.tenant.id, actor);
    await adminSaveFieldSettings(db.owner, c.tenant.id, "template", [{ fieldKey: "core:brand", label: "الماركة" }], actor, "auto");
    await adminSetFeature(db.owner, c.tenant.id, "voice", false, actor); // تعديل حي من لوحة /admin العامة
    expect((await adminGetDraft(db.owner, c.tenant.id))?.liveMoved).toBe(true);
    await adminDiscardDraft(db.owner, c.tenant.id);
    expect(await adminGetDraft(db.owner, c.tenant.id)).toBeNull();
    expect((await getTenantCustomization(db.app, c.tenant.id)).settings.some((s) => s.fieldKey === "core:brand")).toBe(false);
    expect((await getEnabledFeatures(db.app, c.tenant.id)).has("voice")).toBe(false);
  });

  it("without a draft, auto mode saves live immediately", async () => {
    await adminSaveFieldSettings(db.owner, c.tenant.id, "location", [{ fieldKey: "core:parent_id", label: "داخل" }], actor, "auto");
    expect((await getTenantCustomization(db.app, c.tenant.id)).settings.some((s) => s.fieldKey === "core:parent_id")).toBe(true);
  });
});

describe("snapshot diff (pure)", () => {
  it("describes changes in Arabic and treats equal snapshots as equal", () => {
    const after = parseSnapshot({
      settings: [{ form: "variant", fieldKey: "core:barcode", hidden: true, required: null, label: null, sortOrder: null }],
      customFields: [{ form: "location", key: "zone_temp", label: "الحرارة", type: "number", required: false, options: [], sortOrder: 1000, active: true }],
      features: { labels: false, bogus: true },
    });
    const changes = diffSnapshots(EMPTY_SNAPSHOT, after, [PRESETS.tools]);
    expect(changes.map((c) => c.text)).toEqual([
      "إخفاء «الباركود» في نموذج النسخة",
      "خانة مخصصة جديدة «الحرارة» (رقم عشري) في نموذج الموقع",
      "قفل ميزة «الباركود والملصقات»",
    ]);
    expect(summarizeChanges(changes)).toContain("وتغيير آخر");
    expect(after.features).toEqual({ labels: false });
    expect(sameSnapshot(after, parseSnapshot(JSON.parse(JSON.stringify(after))))).toBe(true);
  });

  it("describes a reorder as one change naming only the moved fields", () => {
    // نقل «الوحدة» (الرابعة) إلى الأعلى مع إعادة ترقيم كل الخانات كما يفعل المحرر
    const order = ["core:unit", "core:name", "core:category", "core:brand", "core:base_price", "core:base_cost"];
    const after = parseSnapshot({
      settings: order.map((fieldKey, i) => ({ form: "template", fieldKey, hidden: false, required: null, label: null, sortOrder: (i + 1) * 10 })),
      customFields: [],
      features: {},
    });
    const changes = diffSnapshots(EMPTY_SNAPSHOT, after, []);
    expect(changes.map((c) => c.text)).toEqual(["إعادة ترتيب نموذج الصنف: نقل «الوحدة»"]);
    // إعادة ترقيم بلا تغيير في التسلسل = لا تغيير
    const renumbered = parseSnapshot({
      settings: ["core:name", "core:category"].map((fieldKey, i) => ({ form: "template", fieldKey, hidden: false, required: null, label: null, sortOrder: (i + 1) * 5 })),
      customFields: [],
      features: {},
    });
    expect(diffSnapshots(EMPTY_SNAPSHOT, renumbered, [])).toEqual([]);
  });
});
