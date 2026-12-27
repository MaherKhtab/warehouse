// قوالب المهن: كل خانة وميزة فيها موجودة فعلاً، تُفهم بالاسم، وتُطبَّق على متجر حقيقي دون إسقاط شيء.
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { statSync } from "node:fs";
import { firstVariant } from "../src/components/catalog/first-variant";
import { galleryMeta } from "../src/components/gallery/meta";
import { sampleOf, signatureOf } from "../src/components/gallery/sample";
import { conditionError, EMPTY_CUSTOMIZATION, FORM_FEATURES, resolveForm, validateCustomFieldInput, visibleFields } from "../src/core/customization";
import { customizationOf } from "../src/core/customization-snapshot";
import { EDITIONS, editionHasFeature } from "../src/core/editions";
import { isShown } from "../src/core/field-rules";
import { getPreset } from "../src/core/presets";
import { GALLERY } from "../src/core/template-gallery";
import { sanitizeSnapshot, getTenantCustomization } from "../src/core/services/customization";
import { getEnabledFeatures } from "../src/core/services/features";
import { listCustomers, previewCommand, runCommand, type ConsoleSite, type PlanReply } from "../src/core/services/console";
import { createTenant } from "../src/core/services/tenants";
import { proxy } from "../src/proxy";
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

  it("shows an example a customer could really type: visible fields, listed choices, conditions met", () => {
    expect(t.sample).toHaveLength(6);
    const chosen = Object.fromEntries(t.sample.map(([k, v]) => [k.split("/")[1]!, v]));
    for (const [key, value] of t.sample) {
      const [form, id] = key.split("/") as [Parameters<typeof resolveForm>[0], string];
      const f = visibleFields(resolveForm(form, presets, c)).find((x) => x.id === id);
      expect([key, f !== undefined]).toEqual([key, true]);
      if (f!.def?.options?.length) expect(f!.def.options.map((o) => o.label)).toContain(value);
      if (f!.def?.type === "boolean") expect(value).toBe("نعم");
      if (f!.def?.type === "integer" || f!.def?.type === "number") expect(Number(value)).not.toBeNaN();
      // القيمة المخزّنة لا المعروضة: «نعم» ← true، و«مبرّدة» ← cool
      const stored = Object.fromEntries(Object.entries(chosen).map(([k, v]) => {
        const def = resolveForm(form, presets, c).find((x) => x.id === k)?.def;
        return [k, v === "نعم" ? true : (def?.options?.find((o) => o.label === v)?.value ?? v)];
      }));
      expect([key, isShown(f!.custom?.rules, stored)]).toEqual([key, true]);
    }
    expect(sampleOf(t).map((f) => f.value)).toEqual(t.sample.map(([, v]) => v));
    expect(signatureOf(t)).toHaveLength(3);
  });

  it("puts the trade's own item fields right after the name", () => {
    const ids = visibleFields(resolveForm("template", presets, c)).map((f) => f.id);
    const own = t.snapshot.customFields.filter((f) => f.form === "template").map((f) => ids.indexOf(`cf:${f.key}`));
    expect(ids[0]).toBe("core:name");
    if (own.length) expect(Math.max(...own)).toBeLessThan(ids.indexOf("core:base_price"));
  });

  it("has a link-safe id and a share picture WhatsApp will show", () => {
    expect(t.id).toMatch(/^[a-z]+(-[a-z]+)*$/);
    expect(statSync(`public${galleryMeta(t).cover}`).size).toBeLessThan(300_000);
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

it("opens the public pages and their pictures without a session, and nothing next to them", () => {
  const goesToLogin = (path: string) => proxy(new NextRequest(`https://x.test${path}`)).headers.get("location")?.includes("/login") ?? false;
  expect(["/templates", "/templates/auto-parts", "/templates/covers/auto-parts.jpg"].map(goesToLogin)).toEqual([false, false, false]);
  expect(["/templatesx", "/admin/templates", "/catalog"].map(goesToLogin)).toEqual([true, true, true]);
});

it("never asks for a barcode it would drop: the quick item form follows the store's own variant fields", () => {
  const quick = (id: string) => {
    const t = GALLERY.find((x) => x.id === id)!;
    const { ask, missing } = firstVariant(getPreset(t.sector), customizationOf(t.snapshot));
    return [ask.map((f) => f.label), missing];
  };
  expect(firstVariant(getPreset("warehouse"), EMPTY_CUSTOMIZATION)).toEqual({ ask: [], missing: [] });
  expect(firstVariant(getPreset("homeware"), EMPTY_CUSTOMIZATION).ask.map((f) => f.key)).toEqual(["color", "capacity"]);
  expect(quick("clothing")).toEqual([[], ["المقاس", "اللون"]]);
  expect(quick("auto-parts")).toEqual([[], []]);
  expect(quick("appliances")).toEqual([["السعة (لتر أو كغ)", "اللون"], []]);
  expect(quick("furnishing")).toEqual([["اللون"], ["أبعاد القطعة"]]);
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

  it("tells the owner what an accounting store will not get, and does not write it", async () => {
    const shop = await createTenant(db.app, { slug: "g-3", name: "محل حمص", sectors: ["warehouse"] });
    const accounting: ConsoleSite = { id: "accounting", edition: EDITIONS.accounting, admin: db.owner };
    const { no } = (await listCustomers([accounting])).customers.find((c) => c.tenantId === shop.id)!;
    const text = `طبّق قالب مواد بناء وعدد على زبون ${no}`;
    const p = (await previewCommand([accounting], text)) as PlanReply;
    expect(p.customers[0]!.warnings).toContain("«نموذج الحجز» ليس في قسم كايروس للمحاسبة، فلا تُضاف خاناته.");
    await runCommand([accounting], text, p.token);
    expect((await getTenantCustomization(db.app, shop.id)).customFields.map((f) => f.key)).toEqual(["section"]);
  }, 60_000);
});
