// تخصيص نماذج المستندات: أمر الاستلام والحجز والمرتجع، لزبون واحد، ومفروض على ما يأتي من النموذج.
import { afterAll, beforeAll, expect, it } from "vitest";
import { withTenant } from "../src/core/db/tenant-context";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { createReservation } from "../src/core/services/controls";
import { adminCreateCustomField, adminSaveFieldSettings, getCustomValues, getTenantCustomization } from "../src/core/services/customization";
import { createReceivingOrder, createRma, receiveAgainstOrder } from "../src/core/services/inbound";
import { createLocation } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, type TestDb } from "./helpers/db";
import { toolTemplate } from "./helpers/fixtures";

let db: TestDb;
const store: Record<string, { id: string; variant: string }> = {};

beforeAll(async () => {
  db = await createTestDb();
  for (const k of ["a", "b"]) {
    const id = (await createTenant(db.app, { slug: `d-${k}`, name: k, sectors: ["tools"] })).id;
    const t = await createProductTemplate(db.app, id, { ...toolTemplate, trackSerial: false, trackLot: false });
    const v = await createProductVariant(db.app, id, { templateId: t.id, sku: "SKU-1" });
    store[k] = { id, variant: v.id };
  }
}, 60_000);
afterAll(() => db.close());

const receive = (k: string, reference: string, more: { supplier?: string; custom?: unknown } = {}) =>
  createReceivingOrder(db.app, store[k]!.id, { reference, lines: [{ variantId: store[k]!.variant, expectedQty: 5 }], ...more });

it("requires the supplier and a conditional field on receiving orders of that store only", async () => {
  const a = store.a!;
  await adminSaveFieldSettings(db.owner, a.id, "receiving", [{ fieldKey: "core:supplier", required: true, label: "التاجر" }]);
  await adminCreateCustomField(db.owner, a.id, { form: "receiving", key: "customs", label: "رقم البيان الجمركي", type: "text", required: true, rules: { format: "digits", when: { field: "core:supplier", in: ["مستورد"] } } });
  await expect(receive("a", "PO-1", { custom: {} })).rejects.toMatchObject({ code: "VALIDATION", message: expect.stringContaining("التاجر") });
  await expect(receive("a", "PO-1", { supplier: "مستورد", custom: {} })).rejects.toMatchObject({ code: "VALIDATION" });
  await receive("a", "PO-1", { supplier: "محلي", custom: {} });
  const { id } = await receive("a", "PO-2", { supplier: "مستورد", custom: { customs: "4471" } });
  expect((await getCustomValues(db.app, a.id, "receiving", [id])).get(id)).toEqual({ customs: "4471" });
  await receive("b", "PO-1", { custom: {} });
  expect((await getTenantCustomization(db.app, store.b!.id)).customFields).toEqual([]);
});

it("does not break API and internal calls that send no form", async () => {
  await receive("a", "PO-API");
});

it("stores values on reservations and returns, and a refused one leaves nothing behind", async () => {
  const a = store.a!;
  const wh = await createLocation(db.app, a.id, { code: "W", name: "م", kind: "warehouse" });
  const po = await receive("a", "PO-3", { supplier: "محلي", custom: {} });
  await receiveAgainstOrder(db.app, a.id, { orderId: po.id, variantId: a.variant, locationId: wh.id, quantity: 5 });
  await adminCreateCustomField(db.owner, a.id, { form: "reservation", key: "branch", label: "الفرع", type: "select", required: true, options: "حلب\nدمشق" });
  await adminCreateCustomField(db.owner, a.id, { form: "rma", key: "photos", label: "عدد الصور", type: "integer", rules: { max: 5 } });
  const count = (t: string) => withTenant(db.app, a.id, async (tx) => (await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`)).rows[0]!.n);
  await expect(createReservation(db.app, a.id, { variantId: a.variant, quantity: 1, orderRef: "SO-1", custom: {} })).rejects.toMatchObject({ code: "VALIDATION" });
  expect(await count("reservations")).toBe(0);
  const r = await createReservation(db.app, a.id, { variantId: a.variant, quantity: 1, orderRef: "SO-1", custom: { branch: "حلب" } });
  expect((await getCustomValues(db.app, a.id, "reservation", [r.id])).get(r.id)).toEqual({ branch: "حلب" });
  await expect(createRma(db.app, a.id, { reference: "R-1", lines: [{ variantId: a.variant, quantity: 1 }], custom: { photos: 9 } })).rejects.toMatchObject({ code: "VALIDATION" });
  expect(await count("rma_orders")).toBe(0);
  const m = await createRma(db.app, a.id, { reference: "R-1", lines: [{ variantId: a.variant, quantity: 1 }], custom: { photos: 2 } });
  expect((await getCustomValues(db.app, a.id, "rma", [m.id])).get(m.id)).toEqual({ photos: 2 });
});
