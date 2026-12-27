// ما اشتكى منه الزبون الحقيقي: الأرقام العربية، صنف على رف آخر، إجمالي الشاشة، والقوائم الطويلة.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { draftTotals } from "../src/core/accounting/totals";
import { packIds, unpackIds } from "../src/core/barcode/labels";
import { resolveScan } from "../src/core/barcode/scan";
import { memberDatabase } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { listAccounts } from "../src/core/services/accounting/accounts";
import { postInvoice } from "../src/core/services/accounting/documents";
import { createTaxRule } from "../src/core/services/accounting/parties";
import { posCatalog } from "../src/core/services/accounting/pos";
import { saveQuote } from "../src/core/services/accounting/quotes";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { receiveStock } from "../src/core/services/inventory";
import { createLocation } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { count } from "../src/lib/arabic";
import { numberText, parseNumber, readField } from "../src/lib/numbers";
import { interpretVoice } from "../src/lib/voice/interpret";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb, d: Database, t: string, cash: string, v: string;
const at: Record<string, string> = {};
beforeAll(async () => {
  db = await createTestDb();
  const o = await createTestUser(db, "owner");
  t = (await createTenant(db.app, { slug: "flows", name: "متجر", sectors: ["homeware"], ownerUserId: o.id })).id;
  d = memberDatabase(db.app, o.id, t);
  at.shop = (await createLocation(d, t, { code: "SHOP", name: "المحل", kind: "warehouse" })).id;
  at.a = (await createLocation(d, t, { code: "A", name: "رف أ", kind: "shelf", parentId: at.shop })).id;
  at.b = (await createLocation(d, t, { code: "B", name: "رف ب", kind: "shelf", parentId: at.shop })).id;
  at.far = (await createLocation(d, t, { code: "FAR", name: "فرع حلب", kind: "warehouse" })).id;
  cash = (await listAccounts(d, t)).find((a) => a.systemKey === "cash")!.id;
  const tpl = await createProductTemplate(d, t, { sector: "homeware", name: "كاسة", attributes: { material: "زجاج" } } as never);
  v = (await createProductVariant(d, t, { templateId: tpl.id, sku: "CUP", attributes: { color: "أبيض" } })).id;
  await receiveStock(d, t, { variantId: v, locationId: at.a!, quantity: 2 });
  await receiveStock(d, t, { variantId: v, locationId: at.b!, quantity: 5 });
  await receiveStock(d, t, { variantId: v, locationId: at.far!, quantity: 100 });
}, 60_000);
afterAll(() => db.close());

const sell = (quantity: number, idempotencyKey?: string) => postInvoice(d, t, { kind: "sale", paymentMode: "cash", cashAccountId: cash, locationId: at.a, idempotencyKey, lines: [{ variantId: v, quantity, unitPrice: "10" }] });

describe("selling from the shop, not from one shelf", () => {
  it("shows the whole shop and takes what is missing from the next shelf, once", async () => {
    expect(Number((await posCatalog(d, t, at.a!)).find((i) => i.id === v)!.onHand)).toBe(7);
    const first = await sell(4, "k1");
    expect((await sell(4, "k1")).id).toBe(first.id); // إعادة الإرسال لا تنقل ثانية
    expect(Number((await posCatalog(d, t, at.a!)).find((i) => i.id === v)!.onHand)).toBe(3);
  });
  it("never reaches into another branch", async () => {
    await expect(sell(50)).rejects.toMatchObject({ code: "INSUFFICIENT_STOCK" });
  });
});

describe("the total on screen is the total that is saved", () => {
  it.each([[false, "7.5", "3.33"], [true, "11", "0"], [false, "0", "10"]])("inclusive=%s rate=%s discount=%s", async (inclusive, rate, discount) => {
    const tax = Number(rate) ? await createTaxRule(d, t, { code: `T${rate.replace(".", "")}`, name: "ضريبة", scope: "sales", rate, priceIncludesTax: inclusive }) : null;
    const lines = [["3", "33.33", "1.11"], ["1", "0.07", "0"], ["2.5", "19.99", "0"]].map(([quantity, unitPrice, off]) => ({ quantity: quantity!, unitPrice: unitPrice!, discount: off! }));
    const q = await saveQuote(d, t, { customerName: "زبون", discount, lines: lines.map((l) => ({ ...l, variantId: v, taxRuleId: tax?.id })) });
    const s = draftTotals(lines.map((l) => ({ ...l, taxRate: rate, priceIncludesTax: inclusive })), discount, 2);
    expect([s.total, s.tax, s.discount].map(Number)).toEqual([q.total, q.taxTotal, q.discountTotal].map(Number));
  });
});

describe("what people type and say", () => {
  it("Arabic digits and separators", () => {
    expect([numberText("١٢٫٥"), numberText("٥٠٬٠٠٠"), numberText("1,250,000"), numberText("12,5")]).toEqual(["12.5", "50000", "1250000", "12.5"]);
    expect(parseNumber("abc")).toBeNull();
    expect(readField("name", "خط ٢٠٢٦")).toBe("خط ٢٠٢٦");
  });
  it("counts read as Arabic", () => {
    expect([1, 2, 5, 12, 100].map((n) => count(n, "item"))).toEqual(["صنف واحد", "صنفان", "5 أصناف", "12 صنفاً", "100 صنف"]);
  });
  it("stock movements in dialect", () => {
    const data = { variants: [{ id: "y", sku: "HLM-Y", label: "خوذة أمان أصفر" }, { id: "w", sku: "HLM-W", label: "خوذة أمان أبيض" }, { id: "t", sku: "TAPE", label: "شريط تغليف شفاف 48مم" }], locations: [{ id: "r", code: "RCV", path: "M/RCV", name: "منطقة الاستلام" }, { id: "2", code: "A2", path: "M/A2", name: "رف A2" }] };
    expect(interpretVoice("انقل تلات خوذ صفرا من منطقة الاستلام لرف A2", data)).toMatchObject({ kind: "transfer", quantity: 3, fromLocationId: "r", toLocationId: "2", variant: { id: "y" } });
    expect(interpretVoice("بعت تنين شريط تغليف", data)).toMatchObject({ kind: "issue", quantity: 2, variant: { id: "t" } });
  });
  it("a scanner on an Arabic keyboard still finds the item", () => {
    const variants = [{ id: "1", sku: "BOX-6040", barcode: null, label: "كرتون" }];
    expect(resolveScan("لاخء-6040", { variants, locations: [] })).toMatchObject({ type: "variant" });
  });
  it("label links stay short and exact", () => {
    const ids = Array.from({ length: 500 }, () => crypto.randomUUID());
    expect(packIds(ids).length).toBeLessThan(6000);
    expect(unpackIds(packIds(ids.slice(3, 9)), ids)).toEqual(ids.slice(3, 9));
    expect(unpackIds("all", ids)).toHaveLength(500);
  });
});
