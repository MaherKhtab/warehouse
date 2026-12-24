import { afterAll, beforeAll, expect, it } from "vitest";
import { memberDatabase } from "../src/core/db/tenant-context";
import { listAccounts } from "../src/core/services/accounting/accounts";
import { postInvoice } from "../src/core/services/accounting/documents";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { receiveStock } from "../src/core/services/inventory";
import { createLocation } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";
let db: TestDb;
beforeAll(async () => { db = await createTestDb(); }, 60000);
afterAll(async () => { await db.close(); });
it("probe", async () => {
  const o = await createTestUser(db, "owner");
  const t = (await createTenant(db.app, { slug: "p", name: "p", sectors: ["homeware"], ownerUserId: o.id })).id;
  const d = memberDatabase(db.app, o.id, t);
  const wh = await createLocation(d, t, { code: "W", name: "w", kind: "warehouse" });
  const cash = (await listAccounts(d, t)).find((a) => a.systemKey === "cash")!.id;
  for (const flags of [{ sku: "SER", serial: true }, { sku: "LOT", serial: false }]) {
    const tpl = await createProductTemplate(d, t, { sector: "homeware", name: flags.sku, ...(flags.serial ? { trackSerial: true } : { trackLot: true }), attributes: {} } as never).catch((e) => { console.log("tpl", e.message, JSON.stringify(e.details)); return null; });
    if (!tpl) continue;
    const v = await createProductVariant(d, t, { templateId: tpl.id, sku: flags.sku, attributes: {} }).catch((e) => { console.log("var", e.message, JSON.stringify(e.details)); return null; });
    if (!v) continue;
    console.log(flags.sku, tpl.id, "trackSerial", (tpl as never as { trackSerial: boolean }).trackSerial, (tpl as never as { trackLot: boolean }).trackLot);
    await receiveStock(d, t, { variantId: v.id, locationId: wh.id, quantity: 1, ...(flags.serial ? { serialNumber: "SN1" } : { lotCode: "L1" }) }).catch((e) => console.log("recv", e.message));
    await postInvoice(d, t, { kind: "sale", paymentMode: "cash", cashAccountId: cash, locationId: wh.id, lines: [{ variantId: v.id, quantity: 1, unitPrice: "10" }] }).then(() => console.log(flags.sku, "SOLD"), (e) => console.log(flags.sku, "FAIL", e.code, e.message));
  }
  expect(true).toBe(true);
});
