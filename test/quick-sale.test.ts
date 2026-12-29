// البيع الفوري: متجر جديد بلا أصناف ولا أماكن ولا كميات يبيع من أول دقيقة، وكل ما يبيعه يُحفظ، ثم يصح الرصيد والربح مع أول شراء.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { listAccounts } from "../src/core/services/accounting/accounts";
import { postInvoice } from "../src/core/services/accounting/documents";
import { createParty } from "../src/core/services/accounting/parties";
import { posCatalog } from "../src/core/services/accounting/pos";
import { incomeStatement } from "../src/core/services/accounting/statements";
import { createProduct } from "../src/core/services/catalog";
import { receiveStock, recordCount } from "../src/core/services/inventory";
import { listLocations } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { getUsdPricing } from "../src/core/services/usd-pricing";
import { executeQueuedMovement } from "../src/server/outbox-sync";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let d: Database;
let t: string;
let user: string;
let cash: string;
let key = 0;
const day = new Date().toISOString().slice(0, 10);
type Line = { variantId?: string; quantity: string; unitPrice: string; fresh?: Record<string, string> };
const sell = (lines: Line[], over: { key?: string; locationId?: string } = {}) =>
  executeQueuedMovement(
    { db: d, tenantId: t, userId: user, role: "owner", accounting: true },
    { idempotencyKey: over.key ?? `quick-sale-${++key}`, userId: user, tenantId: t, payload: { kind: "sale", paymentMode: "cash", cashAccountId: cash, locationId: over.locationId ?? "", soldOn: day, lines: lines.map((l) => ({ variantId: "", ...l })) } },
  );
const items = async () => new Map((await posCatalog(d, t, null)).map((i) => [i.fullName, { ...i, price: String(Number(i.price)), onHand: String(Number(i.onHand)) }]));
const place = async () => (await listLocations(d, t)).filter((l) => !l.isVirtual);

beforeAll(async () => {
  db = await createTestDb();
  user = (await createTestUser(db, "quick")).id;
  // homeware: قطاعه يفرض مادة ولوناً على الصنف؛ البيع الفوري لا يسأل عنهما
  t = (await createTenant(db.app, { slug: "quick", name: "محل جديد", sectors: ["homeware"], ownerUserId: user })).id;
  d = memberDatabase(db.app, user, t);
  cash = (await listAccounts(d, t)).find((a) => a.systemKey === "cash")!.id;
}, 60_000);
afterAll(async () => {
  await db.close();
});

describe("instant sale", () => {
  it("sells by name and price in an empty store, and keeps the item", async () => {
    expect(await place()).toHaveLength(0);
    const r = await sell([{ quantity: "2", unitPrice: "50", fresh: { name: "كاسة  شاي" } }]);
    expect(r).toMatchObject({ status: "synced", receipt: { number: "S-1", total: "100.0000" } });
    expect((await place()).map((l) => l.name)).toEqual(["المحل"]);
    expect((await items()).get("كاسة شاي")).toMatchObject({ price: "50", onHand: "0", counted: false });
  });

  it("the same name, or a resend, never makes a second item or invoice", async () => {
    const again: Line[] = [{ quantity: "1", unitPrice: "60", fresh: { name: " كاسة شاي " } }];
    const a = await sell(again, { key: "quick-resend-1" });
    const b = await sell(again, { key: "quick-resend-1" });
    expect(a.status === "synced" && b.status === "synced" && a.receipt!.id === b.receipt!.id).toBe(true);
    const all = await items();
    expect(all.size).toBe(1);
    expect(all.get("كاسة شاي")!.price).toBe("50"); // سعر بيعة واحدة لا يغيّر السعر المحفوظ
  });

  it("keeps a scanned barcode, a dollar price and the first exchange rate", async () => {
    expect(await sell([{ quantity: "1", unitPrice: "420", fresh: { name: "صحن", barcode: "4006381333931", priceUsd: "3", usdRate: "140" } }])).toMatchObject({ status: "synced" });
    expect((await items()).get("صحن")).toMatchObject({ barcode: "4006381333931", price: "420" });
    expect(await getUsdPricing(d, t)).toMatchObject({ rate: 140, linked: 1 });
    // الباركود نفسه باسم آخر: الصنف نفسه
    await sell([{ quantity: "1", unitPrice: "420", fresh: { name: "صحن آخر", barcode: "4006381333931" } }]);
    expect((await items()).size).toBe(2);
    expect(await sell([{ quantity: "1", unitPrice: "5", fresh: { name: "ملعقة", barcode: "4006381333932" } }])).toMatchObject({ status: "synced" });
    expect((await items()).get("ملعقة")!.barcode).toBeNull();
  });

  it("learns the price of an item saved without one", async () => {
    const { variant } = await createProduct(d, t, { sector: "homeware", name: "إبريق", attributes: { material: "زجاج" } }, { attributes: { color: "أبيض" } });
    expect(await sell([{ variantId: variant!.id, quantity: "1", unitPrice: "75" }])).toMatchObject({ status: "synced" });
    expect((await items()).get("إبريق أبيض")!.price).toBe("75");
  });

  it("the first purchase deducts what was already sold, and its cost reaches the profit", async () => {
    const before = await incomeStatement(d, t, { from: day, to: day });
    const loc = (await place())[0]!.id;
    const cup = (await items()).get("كاسة شاي")!; // بيع منها 3
    const supplier = await createParty(d, t, { kind: "supplier", code: "S-1", name: "مورد" });
    const purchase = { kind: "purchase", paymentMode: "credit", partyId: supplier.id, locationId: loc, idempotencyKey: "quick-buy-1", lines: [{ variantId: cup.id, quantity: 10, unitPrice: "30" }] } as const;
    await postInvoice(d, t, purchase);
    await postInvoice(d, t, purchase);
    expect(Number((await items()).get("كاسة شاي")!.onHand)).toBe(7);
    const after = await incomeStatement(d, t, { from: day, to: day });
    expect(Number(after.netProfit) - Number(before.netProfit)).toBe(-90); // تكلفة 3 كاسات بيعت قبل إدخالها
    expect((await items()).get("كاسة شاي")!.counted).toBe(true);
    // صار للصنف كمية معروفة: لا يُباع أكثر منها
    expect(await sell([{ variantId: cup.id, quantity: "8", unitPrice: "50" }], { locationId: loc })).toMatchObject({ status: "rejected", error: { code: "INSUFFICIENT_STOCK" } });
    expect(await sell([{ variantId: cup.id, quantity: "7", unitPrice: "50" }], { locationId: loc })).toMatchObject({ status: "synced" });
    expect(Number((await items()).get("كاسة شاي")!.onHand)).toBe(0);
  });

  it("a plain receipt settles too, but a stock count is taken as the truth", async () => {
    const loc = (await place())[0]!.id;
    const all = await items();
    await receiveStock(d, t, { variantId: all.get("صحن")!.id, locationId: loc, quantity: 5 }); // بيع 2
    expect(Number((await items()).get("صحن")!.onHand)).toBe(3);
    const spoon = all.get("ملعقة")!.id; // بيع 1
    await recordCount(d, t, { variantId: spoon, locationId: loc, counted: 20 });
    await receiveStock(d, t, { variantId: spoon, locationId: loc, quantity: 5 });
    expect(Number((await items()).get("ملعقة")!.onHand)).toBe(25);
  });

  it("two devices selling the same new name at once share one item", async () => {
    const r = await Promise.all([1, 2].map(() => sell([{ quantity: "1", unitPrice: "9", fresh: { name: "شوكة" } }])));
    expect(r.map((x) => x.status)).toEqual(["synced", "synced"]);
    const n = await withTenant(d, t, async (tx) => (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM product_templates WHERE name = 'شوكة'")).rows[0]!.n);
    expect(Number(n)).toBe(1);
  });

  it("rejects a line with neither an item nor a name", async () => {
    expect(await sell([{ quantity: "1", unitPrice: "9" }])).toMatchObject({ status: "rejected" });
  });
});
