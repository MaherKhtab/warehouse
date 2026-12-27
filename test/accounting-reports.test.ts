// القوائم المجمّعة (المرحلة 4): كل رقم محسوب يدوياً من سيناريو معروف.
//   رأس مال 50,000 نقداً · شراء نقدي 10 × 1,000 · بيع آجل 4 × 2,500 بخصم فاتورة 1,000
//   مرتجع بيع 1 · مصروف عام 700 نقداً · صنف آخر استُلم بلا تكلفة.
import { zonedDay } from "../src/core/time";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { memberDatabase } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { listAccounts } from "../src/core/services/accounting/accounts";
import { postInvoice, postVoucher } from "../src/core/services/accounting/documents";
import { createParty } from "../src/core/services/accounting/parties";
import {
  balanceSheet,
  cashMovement,
  incomeStatement,
  inventoryByBranch,
  itemProfitability,
  uncostedItems,
} from "../src/core/services/accounting/statements";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { receiveStock } from "../src/core/services/inventory";
import { createLocation } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let mdb: Database;
let tenantId: string;
let wh: string;
let item: string;
let uncosted: string;
const today = zonedDay(new Date());

beforeAll(async () => {
  db = await createTestDb();
  const owner = await createTestUser(db, "owner");
  tenantId = (await createTenant(db.app, { slug: "reports", name: "تقارير", sectors: ["warehouse"], ownerUserId: owner.id })).id;
  mdb = memberDatabase(db.app, owner.id, tenantId);
  wh = (await createLocation(mdb, tenantId, { code: "WH1", name: "الفرع الرئيسي", kind: "warehouse" })).id;
  const t = await createProductTemplate(mdb, tenantId, { sector: "warehouse", name: "طقم صحون" });
  item = (await createProductVariant(mdb, tenantId, { templateId: t.id, sku: "PLATE" })).id;
  const u = await createProductTemplate(mdb, tenantId, { sector: "warehouse", name: "كوب" });
  uncosted = (await createProductVariant(mdb, tenantId, { templateId: u.id, sku: "CUP" })).id;
  const acc = Object.fromEntries((await listAccounts(mdb, tenantId)).filter((a) => a.systemKey).map((a) => [a.systemKey as string, a.id]));
  const customer = (await createParty(mdb, tenantId, { kind: "customer", code: "C1", name: "زبون" })).id;

  await postVoucher(mdb, tenantId, { kind: "receipt", counterAccountId: acc.capital!, cashAccountId: acc.cash!, amount: "50000" });
  await postInvoice(mdb, tenantId, {
    kind: "purchase", paymentMode: "cash", cashAccountId: acc.cash, locationId: wh, lines: [{ variantId: item, quantity: 10, unitPrice: "1000" }],
  });
  const sale = await postInvoice(mdb, tenantId, {
    kind: "sale", paymentMode: "credit", partyId: customer, locationId: wh, discount: "1000",
    lines: [{ variantId: item, quantity: 4, unitPrice: "2500" }],
  });
  await postInvoice(mdb, tenantId, {
    kind: "sale_return", paymentMode: "credit", locationId: wh, originalInvoiceId: sale.id, lines: [{ originalLineId: sale.lines[0]!.id, quantity: 1 }],
  });
  await postVoucher(mdb, tenantId, { kind: "payment", counterAccountId: acc.general_expense!, cashAccountId: acc.cash!, amount: "700" });
  await receiveStock(mdb, tenantId, { variantId: uncosted, locationId: wh, quantity: 3 });
});
afterAll(async () => {
  await db.close();
});

describe("financial statements", () => {
  it("income statement: net sales, cost of sales, gross and net profit", async () => {
    const s = await incomeStatement(mdb, tenantId, { to: today });
    expect(s).toMatchObject({
      netSales: "6750.0000", // 10,000 − 2,500 مردودات − 750 خصم صافٍ
      costOfSales: "3000.0000", // 4,000 − 1,000 عاد
      grossProfit: "3750.0000",
      totalIncome: "6750.0000",
      totalExpenses: "3700.0000",
      netProfit: "3050.0000",
    });
    expect(s.income.map((r) => [r.systemKey, r.amount])).toEqual([
      ["sales", "10000.0000"],
      ["sales_returns", "-2500.0000"],
      ["sales_discount", "-750.0000"],
    ]);
  });

  it("balance sheet: assets equal liabilities + equity + current earnings", async () => {
    const b = await balanceSheet(mdb, tenantId, today);
    expect(b.assets.map((r) => [r.systemKey, r.amount])).toEqual([
      ["cash", "39300.0000"],
      ["receivable", "6750.0000"],
      ["inventory", "7000.0000"],
    ]);
    expect(b.liabilities).toEqual([]); // البضاعة المستلمة فُوترت بالكامل
    expect(b).toMatchObject({ currentEarnings: "3050.0000", totalAssets: "53050.0000", totalLiabilitiesAndEquity: "53050.0000", balanced: true });
  });

  it("cash movement per cash box", async () => {
    expect(await cashMovement(mdb, tenantId)).toEqual([
      expect.objectContaining({ code: "1111", kind: "cash", opening: "0.0000", received: "50000.0000", paid: "10700.0000", closing: "39300.0000" }),
    ]);
  });

  it("item profitability uses the real cost from the valuation engine", async () => {
    expect(await itemProfitability(mdb, tenantId)).toEqual([
      { variantId: item, sku: "PLATE", name: "طقم صحون", quantity: "3.0000", netSales: "6750.0000", costOfSales: "3000.0000", grossProfit: "3750.0000", marginPercent: "55.56" },
    ]);
  });

  it("inventory value by branch, and items held with no cost", async () => {
    expect(await inventoryByBranch(mdb, tenantId)).toEqual([{ branchId: wh, branchName: "الفرع الرئيسي", value: "7000.0000" }]);
    expect(await uncostedItems(mdb, tenantId)).toEqual([{ variantId: uncosted, sku: "CUP", name: "كوب", quantity: "3.0000" }]);
  });
});
