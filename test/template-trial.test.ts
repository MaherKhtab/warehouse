// كل قالب في متجر تجريبي جديد: يُطبَّق من غرفة التحكم، ثم يعمل صاحب المحل به يوماً كاملاً بكل خاناته.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveForm, visibleFields, type FormId, type ResolvedField } from "../src/core/customization";
import { EDITIONS, editionHasFeature } from "../src/core/editions";
import { getPreset } from "../src/core/presets";
import { createProduct, createProductVariant } from "../src/core/services/catalog";
import { listCustomers, previewCommand, runCommand, type ConsoleSite, type PlanReply } from "../src/core/services/console";
import { createReservation } from "../src/core/services/controls";
import { getCustomValues, getTenantCustomization } from "../src/core/services/customization";
import { createReceivingOrder, createRma, receiveAgainstOrder } from "../src/core/services/inbound";
import { createLocation } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { GALLERY } from "../src/core/template-gallery";
import { createTestDb, type TestDb } from "./helpers/db";

let db: TestDb;
beforeAll(async () => { db = await createTestDb(); }, 60_000);
afterAll(() => db.close());

/** قيمة مقبولة لأي خانة: كما يكتبها صاحب المحل. */
function fill(f: ResolvedField): unknown {
  const r = f.custom?.rules;
  switch (f.def?.type) {
    case "boolean": return true;
    // الخيار الذي يفتح الخانات المشروطة إن وُجد
    case "enum": return (f.def.options!.find((o) => ["cool", "مستعملة", "تركيب"].includes(o.value)) ?? f.def.options![0]!).value;
    case "integer": case "number": return String(r?.min ?? f.def.min ?? 5);
    case "date": return "2027-03-15";
    case "dimensions": return { length: "280", width: "90", height: "85" };
    default: return r?.format === "phone" ? "0944123456" : r?.format ? "7421053" : "قيمة تجربة";
  }
}

describe.each(GALLERY.flatMap((t) => t.sites.map((s) => [`${t.name} في ${EDITIONS[s].name}`, t, s] as const)))("%s", (_, t, siteId) => {
  it("works from the first item to the return, during the free trial", async () => {
    const site: ConsoleSite = { id: siteId, edition: EDITIONS[siteId], admin: db.owner };
    const { id } = await createTenant(db.app, { slug: `t-${t.id}-${siteId}`, name: `${t.name} ${siteId}`, sectors: [EDITIONS[siteId].sector] });
    const card = (await listCustomers([site])).customers.find((c) => c.tenantId === id)!;
    expect(card.status).toBe("trial");
    const say = `طبّق قالب ${t.name} على زبون ${card.no}`;
    const plan = (await previewCommand([site], say)) as PlanReply;
    expect(await runCommand([site], say, plan.token)).toMatchObject({ kind: "done", failed: [] });

    const c = await getTenantCustomization(db.app, id);
    const preset = getPreset(t.sector);
    const values = (form: FormId, source: "attr" | "custom") => Object.fromEntries(visibleFields(resolveForm(form, [preset], c)).filter((f) => f.source === source).map((f) => [f.key, fill(f)]));

    const { template } = await createProduct(db.app, id, { sector: t.sector, name: "صنف تجربة", brand: "ماركة", attributes: values("template", "attr"), custom: values("template", "custom") }, {});
    const v = await createProductVariant(db.app, id, { templateId: template.id, sku: "T-1", price: "100", cost: "60", attributes: values("variant", "attr"), custom: values("variant", "custom") });
    const savedKeys = new Set(Object.keys((await getCustomValues(db.app, id, "template", [template.id])).get(template.id) ?? {}));
    // قالب بأقسام: لا صنف واحد يفتح كل الخانات، فصنف لكل قسم، ولكلٍّ خانات قسمه وحدها
    const own = c.customFields.filter((f) => f.form === "template");
    for (const gate of own.filter((g) => g.type === "select")) {
      const under = own.filter((f) => f.rules?.when?.field === `cf:${gate.key}`);
      if (!under.length || gate.options.some((o) => under.every((f) => f.rules!.when!.in.includes(o.value)))) continue;
      for (const o of gate.options) {
        const part = await createProduct(db.app, id, { sector: t.sector, name: `صنف ${o.value}`, attributes: values("template", "attr"), custom: { ...values("template", "custom"), [gate.key]: o.value } }, {});
        const keys = Object.keys((await getCustomValues(db.app, id, "template", [part.template.id])).get(part.template.id) ?? {});
        expect(keys.sort()).toEqual(own.filter((f) => !f.rules?.when || f.rules.when.in.includes(o.value)).map((f) => f.key).sort());
        keys.forEach((k) => savedKeys.add(k));
      }
    }
    expect([...savedKeys].sort()).toEqual(c.customFields.filter((f) => f.form === "template").map((f) => f.key).sort());

    const place = await createLocation(db.app, id, { code: "W", name: "المحل", kind: "warehouse" });
    const po = await createReceivingOrder(db.app, id, { reference: "PO-1", supplier: "مورد", expectedOn: "2027-01-10", lines: [{ variantId: v.id, expectedQty: 5 }], custom: values("receiving", "custom") });
    await receiveAgainstOrder(db.app, id, { orderId: po.id, variantId: v.id, locationId: place.id, quantity: 5 });
    if (editionHasFeature(site.edition, "reservations")) await createReservation(db.app, id, { variantId: v.id, quantity: 1, orderRef: "SO-1", customer: "زبون", custom: values("reservation", "custom") });
    await createRma(db.app, id, { reference: "R-1", customer: "زبون", reason: "تجربة", lines: [{ variantId: v.id, quantity: 1 }], custom: values("rma", "custom") });
  }, 120_000);
});
