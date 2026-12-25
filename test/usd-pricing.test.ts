// التسعير بالدولار والليرة: سعر الصرف يعيد تسعير المرتبط فقط، والثابت لا يتحرك، وكل تغيير في سجل الأسعار.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { latestRates } from "../src/core/services/accounting/treasury";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { adjustPrices } from "../src/core/services/catalog-board";
import { createTenant } from "../src/core/services/tenants";
import { getUsdPricing, linkUsd, listPriceRows, savePrices, setUsdRate } from "../src/core/services/usd-pricing";
import { currencyUnit } from "../src/core/accounting/currency";
import { convertedPrice, parseAmount } from "../src/core/usd-pricing";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let a: Database;
let b: Database;
let ta: string;
let tb: string;
let template: string;
const row = async (sku: string) => (await listPriceRows(a, ta)).find((r) => r.sku === sku)!;

beforeAll(async () => {
  db = await createTestDb();
  const [u1, u2] = [await createTestUser(db, "fx1"), await createTestUser(db, "fx2")];
  ta = (await createTenant(db.app, { slug: "fx-a", name: "أ", sectors: ["warehouse"], ownerUserId: u1.id })).id;
  tb = (await createTenant(db.app, { slug: "fx-b", name: "ب", sectors: ["warehouse"], ownerUserId: u2.id })).id;
  a = memberDatabase(db.app, u1.id, ta);
  b = memberDatabase(db.app, u2.id, tb);
  template = (await createProductTemplate(a, ta, { sector: "warehouse", name: "إبريق", basePrice: 700 })).id;
  await createProductVariant(a, ta, { templateId: template, sku: "FIXED", price: 500 });
  await createProductVariant(a, ta, { templateId: template, sku: "BASE" });
}, 60_000);
afterAll(async () => {
  await db.close();
});

describe("pure conversion", () => {
  it("rounds to the step, never to zero, and reads Arabic digits", () => {
    expect(convertedPrice(10, 140.4, 1)).toBe(1404);
    expect(convertedPrice(3.3, 140, 50)).toBe(450);
    expect(convertedPrice(0.01, 140, 100)).toBe(100);
    expect(convertedPrice(0, 140, 100)).toBe(0);
    expect(parseAmount("١٤٬٠٠٠٫٥")).toBe(14000.5);
    expect(parseAmount("12a")).toBeNull();
    expect(parseAmount("")).toBeNull();
    expect([currencyUnit("SYP"), currencyUnit("AED"), currencyUnit("XYZ")]).toEqual(["ليرة سورية", "درهم إماراتي", "XYZ"]);
  });
});

describe("pricing service", () => {
  it("needs a rate before any dollar price", async () => {
    await expect(createProductVariant(a, ta, { templateId: template, sku: "NO", priceUsd: 5 })).rejects.toThrow("سعر صرف");
    await expect(savePrices(a, ta, [{ variantId: (await row("FIXED")).variantId, usd: 3, price: null }])).rejects.toBeInstanceOf(DomainError);
  });

  it("a new rate moves dollar prices only, exactly as the screen previews them", async () => {
    await setUsdRate(a, ta, { rate: 140, roundTo: 5 });
    for (const [sku, usd] of [["U1", 3.33], ["U2", 0.01], ["U3", 12.5]] as const) await createProductVariant(a, ta, { templateId: template, sku, priceUsd: usd });
    expect(await row("U1")).toMatchObject({ price: convertedPrice(3.33, 140, 5), priceUsd: 3.33 });
    const r = await setUsdRate(a, ta, { rate: 151.75, roundTo: 5 });
    expect(r.linked).toBe(3);
    for (const [sku, usd] of [["U1", 3.33], ["U2", 0.01], ["U3", 12.5]] as const) expect((await row(sku)).price).toBe(convertedPrice(usd, 151.75, 5));
    expect((await row("FIXED")).price).toBe(500);
    expect((await row("BASE")).price).toBe(700);
    expect(await getUsdPricing(a, ta)).toMatchObject({ rate: 151.75, roundTo: 5, linked: 3 });
    const log = await withTenant(a, ta, async (tx) => (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM price_changes WHERE reason LIKE 'سعر الصرف%'")).rows[0]!.n);
    expect(Number(log)).toBe(r.changed);
    expect((await latestRates(a, ta)).USD).toBe("151.75"); // نقطة البيع والسندات تقترح السعر نفسه
  });

  it("switches a product between dollar and fixed, all rows or none", async () => {
    const fixed = await row("FIXED");
    const u3 = await row("U3");
    await savePrices(a, ta, [{ variantId: fixed.variantId, usd: 4, price: null }, { variantId: u3.variantId, usd: null, price: 999 }]);
    expect(await row("FIXED")).toMatchObject({ priceUsd: 4, price: convertedPrice(4, 151.75, 5) });
    expect(await row("U3")).toMatchObject({ priceUsd: null, price: 999 });
    await expect(savePrices(a, ta, [{ variantId: u3.variantId, usd: null, price: 1 }, { variantId: crypto.randomUUID(), usd: null, price: 1 }])).rejects.toBeInstanceOf(DomainError);
    expect((await row("U3")).price).toBe(999);
  });

  it("linking keeps today's price, and a bulk percent change survives the next rate", async () => {
    const base = await row("BASE");
    await linkUsd(a, ta, { variantIds: [base.variantId] });
    expect((await row("BASE")).price).toBe(700);
    await adjustPrices(a, ta, { variantIds: [base.variantId], percent: 10, roundTo: 1 });
    await setUsdRate(a, ta, { rate: 151.75, roundTo: 1 });
    expect((await row("BASE")).price).toBe(770);
  });

  it("is isolated per store", async () => {
    expect((await getUsdPricing(b, tb)).rate).toBeNull();
    await expect(savePrices(b, tb, [{ variantId: (await row("U1")).variantId, usd: null, price: 1 }])).rejects.toBeInstanceOf(DomainError);
  });
});
