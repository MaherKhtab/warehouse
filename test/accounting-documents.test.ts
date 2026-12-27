// المستندات (0020): الفواتير الأربع وسندات القبض والصرف — المخزون والتكلفة والقيد المالي في معاملة واحدة.
import { zonedDay } from "../src/core/time";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { listAccounts } from "../src/core/services/accounting/accounts";
import { agingReport, getInvoice, partyStatement, postInvoice, postVoucher } from "../src/core/services/accounting/documents";
import { getEntry } from "../src/core/services/accounting/journal";
import { createParty, createTaxRule, getParty } from "../src/core/services/accounting/parties";
import { trialBalance, verifyAccounting } from "../src/core/services/accounting/reports";
import { getItemCost, reconcileInventory } from "../src/core/services/accounting/valuation";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { getStockOnHand } from "../src/core/services/inventory";
import { createLocation } from "../src/core/services/locations";
import { addMemberByEmail } from "../src/core/services/memberships";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let mdb: Database; // مدير
let odb: Database; // مالك
let sdb: Database; // موظف
let tenantId: string;
let acc: Record<string, string>;
let shelf: string;
let item: string;
let customer: string;
let supplier: string;
let salesVat: string;
let salesVatIncl: string;
let purchaseVat: string;

const isCode = (code: DomainError["code"]) => (e: unknown) => e instanceof DomainError && e.code === code;
const rejects = (p: Promise<unknown>, code: DomainError["code"]) => expect(p).rejects.toSatisfy(isCode(code));

function daysAgo(n: number): string {
  return zonedDay(new Date(Date.now() - n * 86_400_000));
}

/** أسطر قيد المستند بمفاتيح الحسابات: [مفتاح، مدين، دائن، طرف؟]. */
async function linesOf(entryId: string | null) {
  const keyOf = Object.fromEntries(Object.entries(acc).map(([k, id]) => [id, k]));
  const e = (await getEntry(mdb, tenantId, entryId!))!;
  return e.lines.map((l) => [keyOf[l.accountId], l.debit, l.credit]);
}

async function balanceOf(key: string) {
  return (await listAccounts(mdb, tenantId)).find((a) => a.systemKey === key)!.balance;
}

async function expectHealthy() {
  expect((await reconcileInventory(mdb, tenantId)).ok).toBe(true);
  expect((await verifyAccounting(mdb, tenantId)).ok).toBe(true);
  expect((await trialBalance(mdb, tenantId)).balanced).toBe(true);
}

beforeAll(async () => {
  db = await createTestDb();
  const [o, m, s] = await Promise.all([createTestUser(db, "owner"), createTestUser(db, "manager"), createTestUser(db, "staff")]);
  tenantId = (await createTenant(db.app, { slug: "docs", name: "مستندات", sectors: ["clothes"], ownerUserId: o.id })).id;
  odb = memberDatabase(db.app, o.id, tenantId);
  await addMemberByEmail(odb, tenantId, m.email, "manager");
  await addMemberByEmail(odb, tenantId, s.email, "staff");
  mdb = memberDatabase(db.app, m.id, tenantId);
  sdb = memberDatabase(db.app, s.id, tenantId);
  const wh = await createLocation(odb, tenantId, { code: "WH1", name: "المحل", kind: "warehouse" });
  shelf = (await createLocation(odb, tenantId, { code: "A", name: "A", kind: "shelf", parentId: wh.id })).id;
  const t = await createProductTemplate(odb, tenantId, { sector: "clothes", name: "قميص", attributes: { gender: "men", fabric: "قطن" } });
  item = (await createProductVariant(odb, tenantId, { templateId: t.id, sku: "SH-1", attributes: { size: "L", color: "أبيض" } })).id;
  acc = Object.fromEntries((await listAccounts(mdb, tenantId)).filter((a) => a.systemKey).map((a) => [a.systemKey as string, a.id]));

  customer = (await createParty(mdb, tenantId, { kind: "customer", code: "C1", name: "محل الأمل", creditLimit: "15000", paymentTermsDays: 30 })).id;
  supplier = (await createParty(mdb, tenantId, { kind: "supplier", code: "S1", name: "مصنع النور" })).id;
  salesVat = (await createTaxRule(mdb, tenantId, { code: "VAT10", name: "ضريبة مبيعات 10%", scope: "sales", rate: "10" })).id;
  salesVatIncl = (await createTaxRule(mdb, tenantId, { code: "VAT10I", name: "ضريبة شاملة 10%", scope: "sales", rate: "10", priceIncludesTax: true })).id;
  purchaseVat = (await createTaxRule(mdb, tenantId, { code: "PVAT10", name: "ضريبة مشتريات 10%", scope: "purchase", rate: "10" })).id;

  // تمويل الصندوق من رأس المال بسند قبض بحساب مقابل
  await postVoucher(mdb, tenantId, { kind: "receipt", counterAccountId: acc.capital!, cashAccountId: acc.cash!, amount: "50000", memo: "رأس مال" });
});
afterAll(async () => {
  await db.close();
});

describe("parties and tax rules", () => {
  it("staff cannot create parties; tax rates are frozen after creation", async () => {
    await rejects(createParty(sdb, tenantId, { kind: "customer", code: "C9", name: "x" }), "FORBIDDEN_ROLE");
    await rejects(
      withTenant(mdb, tenantId, (tx) => tx.query("UPDATE acc_tax_rules SET rate = 5 WHERE id = $1", [salesVat])),
      "PERMISSION_DENIED",
    );
    await rejects(createParty(mdb, tenantId, { kind: "customer", code: "C1", name: "مكرر" }), "ALREADY_EXISTS");
  });
});

describe("purchase invoices", () => {
  let purchaseId: string;
  let purchaseLine: string;

  it("a cash purchase receives stock at net cost and books input tax", async () => {
    const inv = await postInvoice(mdb, tenantId, {
      kind: "purchase", paymentMode: "cash", partyId: supplier, cashAccountId: acc.cash, locationId: shelf,
      lines: [{ variantId: item, quantity: 10, unitPrice: "1000", taxRuleId: purchaseVat }],
    });
    purchaseId = inv.id;
    purchaseLine = inv.lines[0]!.id;
    expect(inv).toMatchObject({ displayNumber: "P-1", netTotal: "10000.0000", taxTotal: "1000.0000", total: "11000.0000", openAmount: "0" });
    expect(await linesOf(inv.journalEntryId)).toEqual([
      ["cash", "0.0000", "11000.0000"],
      ["grni", "10000.0000", "0.0000"],
      ["tax_input", "1000.0000", "0.0000"],
    ]);
    expect((await getStockOnHand(mdb, tenantId, { variantId: item, locationId: shelf }))[0]?.quantity).toBe("10.0000");
    expect(await getItemCost(mdb, tenantId, item)).toMatchObject({ quantity: "10.0000", value: "10000.0000", averageCost: "1000.0000" });
    expect(await balanceOf("grni")).toBe("0.0000"); // الاستلام والفوترة تقابلا
    await expectHealthy();
  });

  it("a purchase return sends stock back at cost and recovers the money and tax", async () => {
    const ret = await postInvoice(mdb, tenantId, {
      kind: "purchase_return", paymentMode: "cash", cashAccountId: acc.cash, locationId: shelf, originalInvoiceId: purchaseId,
      lines: [{ originalLineId: purchaseLine, quantity: 2 }],
    });
    expect(ret).toMatchObject({ displayNumber: "PR-1", netTotal: "2000.0000", taxTotal: "200.0000", total: "2200.0000" });
    expect(await linesOf(ret.journalEntryId)).toEqual([
      ["cash", "2200.0000", "0.0000"],
      ["grni", "0.0000", "2000.0000"],
      ["tax_input", "0.0000", "200.0000"],
    ]);
    expect(await getItemCost(mdb, tenantId, item)).toMatchObject({ quantity: "8.0000", value: "8000.0000" });
    await rejects(
      postInvoice(mdb, tenantId, {
        kind: "purchase_return", paymentMode: "cash", cashAccountId: acc.cash, locationId: shelf, originalInvoiceId: purchaseId,
        lines: [{ originalLineId: purchaseLine, quantity: 9 }],
      }),
      "ACCOUNTING_RULE",
    );
    await expectHealthy();
  });

  it("a credit purchase is owed to the supplier and a payment voucher settles it", async () => {
    const inv = await postInvoice(mdb, tenantId, {
      kind: "purchase", paymentMode: "credit", partyId: supplier, locationId: shelf,
      lines: [{ variantId: item, quantity: 2, unitPrice: "1300" }],
    });
    expect(await linesOf(inv.journalEntryId)).toEqual([
      ["payable", "0.0000", "2600.0000"],
      ["grni", "2600.0000", "0.0000"],
    ]);
    expect((await getParty(mdb, tenantId, supplier))!.balance).toBe("-2600.0000"); // له علينا
    expect(await getItemCost(mdb, tenantId, item)).toMatchObject({ quantity: "10.0000", value: "10600.0000", averageCost: "1060.0000" });

    const pv = await postVoucher(mdb, tenantId, {
      kind: "payment", partyId: supplier, cashAccountId: acc.cash!, amount: "2600", allocations: [{ invoiceId: inv.id, amount: "2600" }],
    });
    expect(await linesOf(pv.journalEntryId)).toEqual([
      ["payable", "2600.0000", "0.0000"],
      ["cash", "0.0000", "2600.0000"],
    ]);
    expect((await getInvoice(mdb, tenantId, inv.id))!.openAmount).toBe("0.0000");
    expect((await getParty(mdb, tenantId, supplier))!.balance).toBe("0.0000");
  });
});

describe("sales invoices", () => {
  let saleId: string;
  let saleLine: string;

  it("a credit sale: receivable with due date, discount allowed, output tax, and cost of goods at average", async () => {
    const date = daysAgo(45);
    const inv = await postInvoice(mdb, tenantId, {
      kind: "sale", date, paymentMode: "credit", partyId: customer, locationId: shelf, discount: "1000",
      lines: [{ variantId: item, quantity: 4, unitPrice: "2500", taxRuleId: salesVat }],
    });
    saleId = inv.id;
    saleLine = inv.lines[0]!.id;
    expect(inv).toMatchObject({
      displayNumber: "S-1", grossTotal: "10000.0000", discountTotal: "1000.0000", netTotal: "9000.0000",
      taxTotal: "900.0000", total: "9900.0000", openAmount: "9900.0000",
      dueDate: new Date(Date.parse(`${date}T00:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10),
    });
    expect(await linesOf(inv.journalEntryId)).toEqual([
      ["receivable", "9900.0000", "0.0000"],
      ["sales_discount", "1000.0000", "0.0000"],
      ["sales", "0.0000", "10000.0000"],
      ["tax_output", "0.0000", "900.0000"],
    ]);
    expect(await balanceOf("cogs")).toBe("4240.0000"); // 4 × 1060
    expect((await getParty(mdb, tenantId, customer))!.balance).toBe("9900.0000");
    await expectHealthy();
  });

  it("enforces the customer's credit limit and the party type", async () => {
    await rejects(
      postInvoice(mdb, tenantId, {
        kind: "sale", paymentMode: "credit", partyId: customer, locationId: shelf,
        lines: [{ variantId: item, quantity: 2, unitPrice: "3000", taxRuleId: salesVat }],
      }),
      "ACCOUNTING_RULE",
    );
    await rejects(
      postInvoice(mdb, tenantId, { kind: "sale", paymentMode: "credit", partyId: supplier, locationId: shelf, lines: [{ variantId: item, quantity: 1, unitPrice: "1" }] }),
      "ACCOUNTING_RULE",
    );
    await rejects(
      postInvoice(mdb, tenantId, { kind: "sale", paymentMode: "credit", locationId: shelf, lines: [{ variantId: item, quantity: 1, unitPrice: "1" }] }),
      "ACCOUNTING_RULE",
    );
    await rejects(
      postInvoice(sdb, tenantId, { kind: "sale", paymentMode: "cash", cashAccountId: acc.cash, locationId: shelf, lines: [{ variantId: item, quantity: 1, unitPrice: "1" }] }),
      "FORBIDDEN_ROLE",
    );
  });

  it("a linked sales return takes its share of price, discount and tax, and returns stock at its sale cost", async () => {
    const ret = await postInvoice(mdb, tenantId, {
      kind: "sale_return", paymentMode: "credit", locationId: shelf, originalInvoiceId: saleId,
      lines: [{ originalLineId: saleLine, quantity: 1 }],
    });
    expect(ret).toMatchObject({ partyId: customer, netTotal: "2250.0000", taxTotal: "225.0000", total: "2475.0000" });
    expect(await linesOf(ret.journalEntryId)).toEqual([
      ["receivable", "0.0000", "2475.0000"],
      ["sales_discount", "0.0000", "250.0000"],
      ["sales_returns", "2500.0000", "0.0000"],
      ["tax_output", "225.0000", "0.0000"],
    ]);
    expect(await balanceOf("cogs")).toBe("3180.0000"); // 4240 − 1060
    expect((await getInvoice(mdb, tenantId, saleId))!.openAmount).toBe("7425.0000");

    // ما تبقى (3) يُرتجع بالباقي تماماً، ولا يُرتجع أكثر منه
    await rejects(
      postInvoice(mdb, tenantId, { kind: "sale_return", paymentMode: "credit", locationId: shelf, originalInvoiceId: saleId, lines: [{ originalLineId: saleLine, quantity: 4 }] }),
      "ACCOUNTING_RULE",
    );
    await expectHealthy();
  });

  it("a receipt voucher allocated to the invoice reduces what is open; the statement runs a balance", async () => {
    await rejects(
      postVoucher(mdb, tenantId, { kind: "receipt", partyId: customer, cashAccountId: acc.cash!, amount: "9000", allocations: [{ invoiceId: saleId, amount: "9000" }] }),
      "ACCOUNTING_RULE",
    );
    const rv = await postVoucher(mdb, tenantId, {
      kind: "receipt", partyId: customer, cashAccountId: acc.cash!, amount: "5000", allocations: [{ invoiceId: saleId, amount: "5000" }],
    });
    expect(rv).toMatchObject({ displayNumber: "RV-2", allocated: "5000.0000" });
    expect(await linesOf(rv.journalEntryId)).toEqual([
      ["cash", "5000.0000", "0.0000"],
      ["receivable", "0.0000", "5000.0000"],
    ]);
    expect((await getInvoice(mdb, tenantId, saleId))!.openAmount).toBe("2425.0000");

    const st = await partyStatement(mdb, tenantId, customer);
    expect(st.lines.map((l) => [l.debit, l.credit, l.balance])).toEqual([
      ["9900.0000", "0.0000", "9900.0000"],
      ["0.0000", "2475.0000", "7425.0000"],
      ["0.0000", "5000.0000", "2425.0000"],
    ]);
    expect(st.closingBalance).toBe("2425.0000");

    const aging = await agingReport(mdb, tenantId, "receivable", daysAgo(0));
    expect(aging).toEqual([expect.objectContaining({ partyId: customer, days1to30: "2425.0000", total: "2425.0000", current: "0" })]);
  });

  it("a cash sale with tax included in the price", async () => {
    const inv = await postInvoice(mdb, tenantId, {
      kind: "sale", paymentMode: "cash", cashAccountId: acc.cash, locationId: shelf,
      lines: [{ variantId: item, quantity: 1, unitPrice: "1100", taxRuleId: salesVatIncl }],
    });
    expect(inv).toMatchObject({ netTotal: "1000.0000", taxTotal: "100.0000", total: "1100.0000", openAmount: "0" });
    expect(await linesOf(inv.journalEntryId)).toEqual([
      ["cash", "1100.0000", "0.0000"],
      ["sales", "0.0000", "1000.0000"],
      ["tax_output", "0.0000", "100.0000"],
    ]);
    await expectHealthy();
  });

  it("a payment voucher to an expense account, and the cash box balance adds up", async () => {
    await postVoucher(mdb, tenantId, { kind: "payment", counterAccountId: acc.general_expense!, cashAccountId: acc.cash!, amount: "700", memo: "كهرباء" });
    // 50000 − 11000 + 2200 − 2600 + 5000 + 1100 − 700
    expect(await balanceOf("cash")).toBe("44000.0000");
    await rejects(
      postVoucher(mdb, tenantId, { kind: "payment", counterAccountId: acc.inventory!, cashAccountId: acc.cash!, amount: "1" }),
      "ACCOUNTING_RULE",
    );
  });
});

describe("documents are final", () => {
  it("cannot be edited or deleted; the same idempotency key posts once", async () => {
    await rejects(withTenant(mdb, tenantId, (tx) => tx.query("UPDATE acc_invoices SET total = 1")), "PERMISSION_DENIED");
    await rejects(withTenant(db.owner, tenantId, (tx) => tx.query("DELETE FROM acc_voucher_allocations")), "JOURNAL_IMMUTABLE");
    const input = {
      kind: "sale" as const, paymentMode: "cash" as const, cashAccountId: acc.cash, locationId: shelf, idempotencyKey: "pos:42",
      lines: [{ variantId: item, quantity: 1, unitPrice: "2000" }],
    };
    const a = await postInvoice(mdb, tenantId, input);
    const b = await postInvoice(mdb, tenantId, input);
    expect(b.id).toBe(a.id);
    expect((await getStockOnHand(mdb, tenantId, { variantId: item, locationId: shelf }))[0]?.quantity).toBe("5.0000");
    await expectHealthy();
  });
});
