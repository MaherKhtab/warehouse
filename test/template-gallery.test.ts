// قوالب المهن: كل خانة وميزة فيها موجودة فعلاً، تُفهم بالاسم، وتُطبَّق على متجر حقيقي دون إسقاط شيء.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conditionError, resolveForm, validateCustomFieldInput } from "../src/core/customization";
import { customizationOf } from "../src/core/customization-snapshot";
import { EDITIONS, editionHasFeature } from "../src/core/editions";
import { FORM_FEATURES } from "../src/core/customization";
import { getPreset } from "../src/core/presets";
import { GALLERY } from "../src/core/template-gallery";
import { sanitizeSnapshot, getTenantCustomization } from "../src/core/services/customization";
import { getEnabledFeatures } from "../src/core/services/features";
import { listCustomers, previewCommand, runCommand, type ConsoleSite, type PlanReply } from "../src/core/services/console";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, type TestDb } from "./helpers/db";

describe.each(GALLERY.map((t) => [t.name, t] as const))("%s", (_, t) => {
  const presets = [getPreset(t.sector)];
  const c = customizationOf(t.snapshot);

  it("only uses fields and rules that exist, and nothing is dropped when applied", () => {
    expect(sanitizeSnapshot(t.snapshot, presets).dropped).toEqual([]);
    const known = (["template", "variant", "receiving", "reservation", "rma"] as const).flatMap((f) => resolveForm(f, presets, c).map((x) => `${f}/${x.id}`));
    expect(t.snapshot.settings.map((s) => `${s.form}/${s.fieldKey}`).filter((k) => !known.includes(k))).toEqual([]);
    for (const f of t.snapshot.customFields) {
      expect(validateCustomFieldInput({ ...f, options: f.options.map((o) => o.value).join("\n") }, [], presets)).toMatchObject({ ok: true });
      expect(conditionError(f, presets, c)).toBeNull();
    }
  });

  it("does not promise a form whose feature is off or absent from the site", () => {
    for (const site of t.sites.filter((s) => s !== "accounting")) {
      for (const f of t.snapshot.customFields) {
        const need = FORM_FEATURES[f.form];
        if (need) expect([f.label, editionHasFeature(EDITIONS[site], need), t.snapshot.features[need] !== false]).toEqual([f.label, true, true]);
      }
    }
  });
});

describe("applying to a real store", () => {
  let db: TestDb;
  let site: ConsoleSite;
  beforeAll(async () => {
    db = await createTestDb();
    site = { id: "warehouse", edition: EDITIONS.warehouse, admin: db.owner };
    await createTenant(db.app, { slug: "g-1", name: "محل الشام", sectors: ["warehouse", "homeware"] });
    await createTenant(db.app, { slug: "g-2", name: "متجر حلب", sectors: ["warehouse"] });
  }, 60_000);
  afterAll(() => db.close());

  it("understands every template by name and shows a plan", async () => {
    for (const t of GALLERY.filter((x) => x.sites.includes("warehouse"))) {
      const p = await previewCommand([site], `طبّق قالب ${t.name} على زبون 1`);
      expect([t.name, p.kind, "doubts" in p ? p.doubts : []]).toEqual([t.name, "plan", []]);
      expect(p).toMatchObject({ customers: [{ no: 1 }], mustClick: true });
    }
  }, 60_000);

  it("applies one, keeps the paid accounting module, touches nobody else, and can be undone", async () => {
    const run = async (text: string) => {
      const p = (await previewCommand([site], text)) as PlanReply;
      return runCommand([site], text, p.token);
    };
    const [one, two] = (await listCustomers([site])).customers.map((c) => c.tenantId) as [string, string];
    await run("ضيف المحاسبة لزبون 1");
    expect(await run("طبّق قالب قطع سيارات على زبون 1")).toMatchObject({ kind: "done", failed: [] });
    const on = await getEnabledFeatures(db.app, one);
    expect([on.has("accounting"), on.has("dock"), on.has("returns")]).toEqual([true, false, true]);
    expect((await getTenantCustomization(db.app, one)).customFields.map((f) => f.key).sort()).toEqual(["car", "chassis", "condition", "wear", "year_from", "year_to"]);
    expect((await getTenantCustomization(db.app, two)).customFields).toEqual([]);
    expect((await getEnabledFeatures(db.app, two)).has("dock")).toBe(true);
    await run("تراجع عن آخر تغيير عند زبون 1");
    expect((await getTenantCustomization(db.app, one)).customFields.filter((f) => f.active)).toEqual([]);
  }, 60_000);
});
