// بيع الأصناف المتتبَّعة من نقطة البيع: التشغيلات تُوزَّع تلقائياً (الأقرب انتهاءً أولاً)، والتسلسلي برقمه.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { memberDatabase } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { listAccounts } from "../src/core/services/accounting/accounts";
import { postInvoice } from "../src/core/services/accounting/documents";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { receiveStock } from "../src/core/services/inventory";
import { createLocation } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let d: Database;
let t: string;
let loc: string;
let cash: string;

beforeAll(async () => {
  db = await createTestDb();
  const o = await createTestUser(db, "owner");
  t = (await createTenant(db.app, { slug: "tracked", name: "تتبع", sectors: ["homeware"], ownerUserId: o.id })).id;
  d = memberDatabase(db.app, o.id, t);
  loc = (await createLocation(d, t, { code: "WH1", name: "المحل", kind: "warehouse" })).id;
  cash = (await listAccounts(d, t)).find((a) => a.systemKey === "cash")!.id;
}, 60_000);
afterAll(async () => {
  await db.close();
});

async function item(sku: string, flags: { trackSerial?: boolean; trackLot?: boolean }) {
  const tpl = await createProductTemplate(d, t, { sector: "homeware", name: sku, ...flags, attributes: { material: "زجاج" } } as never);
  return (await createProductVariant(d, t, { templateId: tpl.id, sku, attributes: { color: "أبيض" } })).id;
}

const sell = (variantId: string, quantity: number, extra: { serialNumber?: string; lotCode?: string } = {}) =>
  postInvoice(d, t, { kind: "sale", paymentMode: "cash", cashAccountId: cash, locationId: loc, lines: [{ variantId, quantity, unitPrice: "10", ...extra }] });

describe("selling tracked items", () => {
  it("lot-tracked stock sells without typing a lot", async () => {
    const v = await item("LOT-1", { trackLot: true });
    await receiveStock(d, t, { variantId: v, locationId: loc, quantity: 2, lotCode: "A", expiresOn: "2027-01-01" });
    await receiveStock(d, t, { variantId: v, locationId: loc, quantity: 5, lotCode: "B", expiresOn: "2028-01-01" });
    const inv = await sell(v, 3);
    expect(inv.total).toBe("30.0000");
  });

  it("serial-tracked stock sells by serial number", async () => {
    const v = await item("SER-1", { trackSerial: true });
    await receiveStock(d, t, { variantId: v, locationId: loc, quantity: 1, serialNumber: "SN-9" });
    await expect(sell(v, 1, { serialNumber: "SN-9" })).resolves.toMatchObject({ total: "10.0000" });
  });
});

describe("lot allocation limits", () => {
  it("says how much is missing instead of a lot error", async () => {
    const v = await item("LOT-2", { trackLot: true });
    await receiveStock(d, t, { variantId: v, locationId: loc, quantity: 1, lotCode: "C" });
    await expect(sell(v, 4)).rejects.toThrow("ينقص 3");
  });
});
