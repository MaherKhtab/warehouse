// الإصدار الاحترافي (0050): وضع الكاشير، الصناديق بالعملات وإعادة التقييم، الشيكات، التقسيط، عروض الأسعار،
// الإقفال السنوي، وحارس فاتورة الشراء على أمر الاستلام. كل حالة تنتهي بدفاتر متوازنة ومخزون مطابق.
import { zonedDay } from "../src/core/time";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { listAccounts } from "../src/core/services/accounting/accounts";
import { applyChequeAction, chequeActions, chequeSummary, getCheque, listCheques, registerCheque } from "../src/core/services/accounting/cheques";
import { getInvoice, partyStatement, postInvoice, postVoucher } from "../src/core/services/accounting/documents";
import {
  cancelInstallmentPlan,
  createInstallmentPlan,
  dueInstallments,
  getInvoicePlan,
  scheduleState,
} from "../src/core/services/accounting/installments";
import { getEntry } from "../src/core/services/accounting/journal";
import { createParty, createTaxRule } from "../src/core/services/accounting/parties";
import { closeFiscalYear, fiscalYearEnd, listFiscalYearCloses, reopenFiscalYear } from "../src/core/services/accounting/periods";
import { convertQuote, getQuote, listQuotes, saveQuote, setQuoteStatus } from "../src/core/services/accounting/quotes";
import { trialBalance, verifyAccounting } from "../src/core/services/accounting/reports";
import { getAccountingSettings, setCashierMode } from "../src/core/services/accounting/settings";
import { balanceSheet, incomeStatement, monthlyPerformance } from "../src/core/services/accounting/statements";
import { createCashAccount, latestRates, listCashAccounts, postCashTransfer, revalueCurrency } from "../src/core/services/accounting/treasury";
import { reconcileInventory } from "../src/core/services/accounting/valuation";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { createReceivingOrder, receiveAgainstOrder } from "../src/core/services/inbound";
import { receiveStock } from "../src/core/services/inventory";
import { createLocation } from "../src/core/services/locations";
import { addMemberByEmail } from "../src/core/services/memberships";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let odb: Database; // مالك
let mdb: Database; // مدير
let sdb: Database; // موظف
let tenantId: string;
let acc: Record<string, string>;
let shelf: string;
let item: string;
let customer: string;
let supplier: string;
let vat: string;

const isCode = (code: DomainError["code"]) => (e: unknown) => e instanceof DomainError && e.code === code;
const rejects = (p: Promise<unknown>, code: DomainError["code"]) => expect(p).rejects.toSatisfy(isCode(code));
const rejectsWith = (p: Promise<unknown>, text: string) =>
  expect(p).rejects.toSatisfy((e: unknown) => e instanceof DomainError && e.message.includes(text));

function day(offset: number): string {
  return zonedDay(new Date(Date.now() + offset * 86_400_000));
}
const today = day(0);

async function linesOf(entryId: string) {
  const keyOf = Object.fromEntries(Object.entries(acc).map(([k, id]) => [id, k]));
  const e = (await getEntry(mdb, tenantId, entryId))!;
  return e.lines.map((l) => [keyOf[l.accountId] ?? l.accountName, l.debit, l.credit]);
}

async function balanceOf(key: string) {
  return (await listAccounts(mdb, tenantId)).find((a) => a.systemKey === key)!.balance;
}

async function expectHealthy() {
  expect((await verifyAccounting(mdb, tenantId)).ok).toBe(true);
  expect((await trialBalance(mdb, tenantId)).balanced).toBe(true);
  expect((await reconcileInventory(mdb, tenantId)).ok).toBe(true);
}

beforeAll(async () => {
  db = await createTestDb();
  const [o, m, s] = await Promise.all([createTestUser(db, "owner"), createTestUser(db, "manager"), createTestUser(db, "staff")]);
  tenantId = (await createTenant(db.app, { slug: "pro", name: "احترافي", sectors: ["warehouse"], ownerUserId: o.id })).id;
  odb = memberDatabase(db.app, o.id, tenantId);
  await addMemberByEmail(odb, tenantId, m.email, "manager");
  await addMemberByEmail(odb, tenantId, s.email, "staff");
  mdb = memberDatabase(db.app, m.id, tenantId);
  sdb = memberDatabase(db.app, s.id, tenantId);
  const wh = await createLocation(odb, tenantId, { code: "WH1", name: "المحل", kind: "warehouse" });
  shelf = (await createLocation(odb, tenantId, { code: "A", name: "A", kind: "shelf", parentId: wh.id })).id;
  const t = await createProductTemplate(odb, tenantId, { sector: "warehouse", name: "طقم كاسات", baseCost: 100 });
  item = (await createProductVariant(odb, tenantId, { templateId: t.id, sku: "GL-6" })).id;
  await receiveStock(mdb, tenantId, { variantId: item, locationId: shelf, quantity: 100, unitCost: "100" });
  acc = Object.fromEntries((await listAccounts(mdb, tenantId)).filter((a) => a.systemKey).map((a) => [a.systemKey as string, a.id]));
  customer = (await createParty(mdb, tenantId, { kind: "customer", code: "C1", name: "أبو أحمد", phone: "0933 123 456" })).id;
  supplier = (await createParty(mdb, tenantId, { kind: "supplier", code: "S1", name: "معمل الزجاج" })).id;
  vat = (await createTaxRule(mdb, tenantId, { code: "V5", name: "رسم 5%", scope: "sales", rate: "5" })).id;
  await postVoucher(mdb, tenantId, { kind: "receipt", counterAccountId: acc.capital!, cashAccountId: acc.cash!, amount: "1000000", memo: "رأس مال" });
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe("new system accounts", () => {
  it("every store has the cheque accounts as control accounts", async () => {
    const all = await listAccounts(mdb, tenantId);
    const cr = all.find((a) => a.systemKey === "cheques_receivable")!;
    const cp = all.find((a) => a.systemKey === "cheques_payable")!;
    expect(cr).toMatchObject({ code: "117", type: "asset", allowManual: false });
    expect(cp).toMatchObject({ code: "214", type: "liability", allowManual: false });
  });
});

describe("cashier mode", () => {
  it("staff can sell and collect only after the owner turns cashier mode on", async () => {
    const sale = { kind: "sale" as const, paymentMode: "cash" as const, cashAccountId: acc.cash, locationId: shelf, lines: [{ variantId: item, quantity: 1, unitPrice: "150" }] };
    await rejects(postInvoice(sdb, tenantId, sale), "FORBIDDEN_ROLE");
    await rejects(setCashierMode(mdb, tenantId, true), "FORBIDDEN_ROLE"); // المالك فقط
    expect((await setCashierMode(odb, tenantId, true)).cashierStaff).toBe(true);

    const inv = await postInvoice(sdb, tenantId, sale);
    expect(inv.total).toBe("150.0000");
    await postVoucher(sdb, tenantId, { kind: "receipt", partyId: customer, cashAccountId: acc.cash!, amount: "10" });
    // ما زال ممنوعاً: المرتجعات والمشتريات والصرف والسندات بلا طرف
    await rejects(postInvoice(sdb, tenantId, { ...sale, kind: "purchase", partyId: supplier }), "FORBIDDEN_ROLE");
    await rejects(postVoucher(sdb, tenantId, { kind: "payment", partyId: supplier, cashAccountId: acc.cash!, amount: "5" }), "FORBIDDEN_ROLE");
    await rejects(postVoucher(sdb, tenantId, { kind: "receipt", counterAccountId: acc.other_income!, cashAccountId: acc.cash!, amount: "5" }), "FORBIDDEN_ROLE");

    await setCashierMode(odb, tenantId, false);
    expect((await getAccountingSettings(sdb, tenantId)).cashierStaff).toBe(false);
    await rejects(postInvoice(sdb, tenantId, sale), "FORBIDDEN_ROLE");
    await expectHealthy();
  });
});

describe("foreign-currency cash boxes", () => {
  let usdBox: string;
  let usdBox2: string;

  it("the owner opens a dollar box with an automatic code; its currency is frozen", async () => {
    await rejects(createCashAccount(mdb, tenantId, { name: "صندوق الدولار", kind: "cash", currency: "USD" }), "FORBIDDEN_ROLE");
    const box = await createCashAccount(odb, tenantId, { name: "صندوق الدولار", kind: "cash", currency: "usd" });
    expect(box).toMatchObject({ code: "1112", currency: "USD", cashKind: "cash", type: "asset" });
    usdBox = box.id;
    usdBox2 = (await createCashAccount(odb, tenantId, { name: "خزنة الدولار", kind: "cash", currency: "USD" })).id;
    expect((await createCashAccount(odb, tenantId, { name: "بنك محلي", kind: "bank" })).currency).toBeNull();
    await rejects(
      withTenant(odb, tenantId, (tx) => tx.query("UPDATE acc_accounts SET currency = 'EUR' WHERE id = $1", [usdBox])),
      "PERMISSION_DENIED",
    );
  });

  it("a receipt into the dollar box books both the dollars and their value at the rate", async () => {
    const v = await postVoucher(mdb, tenantId, { kind: "receipt", partyId: customer, cashAccountId: usdBox, amount: "100", exchangeRate: "130" });
    expect(v).toMatchObject({ currency: "USD", amountCurrency: "100.0000", exchangeRate: "130", amount: "13000.0000" });
    const e = (await getEntry(mdb, tenantId, v.journalEntryId!))!;
    expect(e).toMatchObject({ currency: "USD", exchangeRate: "130.0000000000" });
    expect(e.lines.map((l) => [l.debit, l.credit, l.amountCurrency])).toEqual([
      ["13000.0000", "0.0000", "100.0000"],
      ["0.0000", "13000.0000", "-100.0000"],
    ]);
    await rejectsWith(postVoucher(mdb, tenantId, { kind: "receipt", partyId: customer, cashAccountId: usdBox, amount: "10" }), "سعر صرف");
    const boxes = await listCashAccounts(mdb, tenantId);
    expect(boxes.find((b) => b.accountId === usdBox)).toMatchObject({ foreignBalance: "100.0000", baseBalance: "13000.0000", bookRate: "130" });
    expect((await latestRates(mdb, tenantId)).USD).toBe("130");
  });

  it("a dollar receipt allocated to an invoice without an amount allocates its base value, capped by what is open", async () => {
    const inv = await postInvoice(mdb, tenantId, {
      kind: "sale", paymentMode: "credit", partyId: customer, locationId: shelf, lines: [{ variantId: item, quantity: 1, unitPrice: "20000" }],
    });
    const v = await postVoucher(mdb, tenantId, {
      kind: "receipt", partyId: customer, cashAccountId: usdBox, amount: "50", exchangeRate: "130", allocations: [{ invoiceId: inv.id }],
    });
    expect(v).toMatchObject({ amount: "6500.0000", allocated: "6500.0000" });
    expect((await getInvoice(mdb, tenantId, inv.id))!.openAmount).toBe("13500.0000");
    const v2 = await postVoucher(mdb, tenantId, { kind: "receipt", partyId: customer, cashAccountId: acc.cash!, amount: "20000", allocations: [{ invoiceId: inv.id }] });
    expect(v2.allocated).toBe("13500.0000"); // الباقي من السند يبقى رصيداً للعميل
    // نعيد الصندوق كما كان لبقية الاختبارات
    await postCashTransfer(mdb, tenantId, { fromAccountId: usdBox, toAccountId: acc.cash!, fromAmount: "50", toAmount: "6500" });
  });

  it("documents in the base currency cannot touch a dollar box", async () => {
    await rejectsWith(
      postInvoice(mdb, tenantId, { kind: "sale", paymentMode: "cash", cashAccountId: usdBox, locationId: shelf, lines: [{ variantId: item, quantity: 1, unitPrice: "1" }] }),
      "صندوق بعملة USD",
    );
    await rejectsWith(
      postVoucher(mdb, tenantId, { kind: "payment", counterAccountId: usdBox, cashAccountId: acc.cash!, amount: "1" }),
      "تحويل بين الصناديق",
    );
  });

  it("exchange: buying dollars with pounds, moving dollars between boxes at book value, and selling them", async () => {
    // شراء 50$ بـ 7000 ل.س (140)
    const buy = await postCashTransfer(mdb, tenantId, { fromAccountId: acc.cash!, toAccountId: usdBox, fromAmount: "7000", toAmount: "50" });
    expect(buy).toMatchObject({ source: "exchange", currency: "USD", total: "7000.0000" });
    let usd = (await listCashAccounts(mdb, tenantId)).find((b) => b.accountId === usdBox)!;
    expect(usd).toMatchObject({ foreignBalance: "150.0000", baseBalance: "20000.0000" }); // متوسط 133.33

    // نقل 30$ لخزنة أخرى بالقيمة الدفترية (30 × 20000 ÷ 150 = 4000)
    const move = await postCashTransfer(mdb, tenantId, { fromAccountId: usdBox, toAccountId: usdBox2, fromAmount: "30" });
    expect(move.total).toBe("4000.0000");
    await rejectsWith(postCashTransfer(mdb, tenantId, { fromAccountId: usdBox, toAccountId: usdBox2, fromAmount: "500" }), "لا يكفي");

    // بيع 20$ بـ 2900 ل.س
    await postCashTransfer(mdb, tenantId, { fromAccountId: usdBox, toAccountId: acc.cash!, fromAmount: "20", toAmount: "2900" });
    usd = (await listCashAccounts(mdb, tenantId)).find((b) => b.accountId === usdBox)!;
    expect(usd).toMatchObject({ foreignBalance: "100.0000", baseBalance: "13100.0000" });
    await expectHealthy();
  });

  it("revaluation at today's rate books the difference to FX gains/losses for every box of the currency", async () => {
    const r = await revalueCurrency(mdb, tenantId, { currency: "USD", rate: "148" });
    // صندوق 1: 100 × 148 = 14800 − 13100 = +1700 ؛ خزنة 2: 30 × 148 = 4440 − 4000 = +440 ؛ ربح 2140
    expect(r.entry).not.toBeNull();
    expect(await linesOf(r.entry!.id)).toEqual([
      ["صندوق الدولار", "1700.0000", "0.0000"],
      ["خزنة الدولار", "440.0000", "0.0000"],
      ["fx_difference", "0.0000", "2140.0000"],
    ]);
    expect(await balanceOf("fx_difference")).toBe("-2140.0000"); // مصروف بإشارة سالبة = ربح
    // مرة ثانية بالسعر نفسه: لا فرق، لا قيد
    expect((await revalueCurrency(mdb, tenantId, { currency: "USD", rate: "148" })).entry).toBeNull();
    expect((await latestRates(mdb, tenantId)).USD).toBe("148");
    await rejectsWith(revalueCurrency(mdb, tenantId, { currency: "SYP", rate: "1" }), "عملة أجنبية");
    await expectHealthy();
  });
});

describe("cheques", () => {
  let bank: string;

  beforeAll(async () => {
    bank = (await listAccounts(mdb, tenantId)).find((a) => a.name === "بنك محلي")!.id;
  });

  it("a customer's post-dated cheque moves the debt to cheques receivable, then clears into the bank", async () => {
    const before = await balanceOf("receivable");
    const c = await registerCheque(mdb, tenantId, {
      direction: "in", chequeNumber: "445566", bankName: "التجاري السوري", partyId: customer, amount: "5000", dueDate: day(20),
    });
    expect(c).toMatchObject({ displayNumber: "CR-1", status: "portfolio", partyName: "أبو أحمد" });
    expect(chequeActions("in", "portfolio")).toEqual(["deposit", "clear", "endorse", "bounce"]);
    expect(await balanceOf("cheques_receivable")).toBe("5000.0000");
    expect(Number(await balanceOf("receivable"))).toBe(Number(before) - 5000);

    await rejects(applyChequeAction(sdb, tenantId, c.id, "deposit", { bankAccountId: bank }), "FORBIDDEN_ROLE");
    const deposited = await applyChequeAction(mdb, tenantId, c.id, "deposit", { bankAccountId: bank });
    expect(deposited).toMatchObject({ status: "deposited", bankAccountId: bank });
    await rejectsWith(applyChequeAction(mdb, tenantId, c.id, "endorse", { partyId: supplier }), "غير متاح");
    const cleared = await applyChequeAction(mdb, tenantId, c.id, "clear");
    expect(cleared.status).toBe("cleared");
    expect(await balanceOf("cheques_receivable")).toBe("0.0000");
    const full = (await getCheque(mdb, tenantId, c.id))!;
    expect(full.events.map((e) => e.event)).toEqual(["registered", "deposited", "cleared"]);
    expect(full.events[2]!.entryId).not.toBeNull();
    await expectHealthy();
  });

  it("a bounced cheque puts the debt back on the customer", async () => {
    const before = await balanceOf("receivable");
    const c = await registerCheque(mdb, tenantId, { direction: "in", chequeNumber: "777", partyId: customer, amount: "1200", dueDate: day(3) });
    await applyChequeAction(mdb, tenantId, c.id, "bounce");
    expect(await balanceOf("receivable")).toBe(before);
    const st = await partyStatement(mdb, tenantId, customer);
    expect(st.lines.slice(-2).map((l) => [l.source, l.debit, l.credit])).toEqual([
      ["cheque", "0.0000", "1200.0000"],
      ["cheque", "1200.0000", "0.0000"],
    ]);
  });

  it("a customer's cheque can be endorsed to a supplier, settling what we owe", async () => {
    const c = await registerCheque(mdb, tenantId, { direction: "in", chequeNumber: "888", partyId: customer, amount: "900", dueDate: day(10) });
    const e = await applyChequeAction(mdb, tenantId, c.id, "endorse", { partyId: supplier });
    expect(e).toMatchObject({ status: "endorsed", endorsedToName: "معمل الزجاج" });
    expect(await balanceOf("payable")).toBe("-900.0000"); // المورد مدين لنا بها حتى نشتري منه
    await rejectsWith(applyChequeAction(mdb, tenantId, c.id, "clear", { bankAccountId: bank }), "غير متاح");
  });

  it("our own cheque to a supplier is paid from the bank or cancelled back to the debt", async () => {
    const out = await registerCheque(mdb, tenantId, { direction: "out", chequeNumber: "A-1", partyId: supplier, amount: "400", dueDate: day(5) });
    expect(out).toMatchObject({ displayNumber: "CP-1", status: "issued" });
    expect(await balanceOf("cheques_payable")).toBe("400.0000");
    await applyChequeAction(mdb, tenantId, out.id, "clear", { bankAccountId: bank });
    expect(await balanceOf("cheques_payable")).toBe("0.0000");

    const out2 = await registerCheque(mdb, tenantId, { direction: "out", chequeNumber: "A-2", partyId: supplier, amount: "250", dueDate: day(5) });
    await applyChequeAction(mdb, tenantId, out2.id, "cancel");
    expect((await getCheque(mdb, tenantId, out2.id))!.status).toBe("cancelled");
    await rejectsWith(registerCheque(mdb, tenantId, { direction: "in", chequeNumber: "1", partyId: supplier, amount: "1", dueDate: today }), "ليس عميلاً");

    const summary = await chequeSummary(mdb, tenantId, today);
    expect(summary).toMatchObject({ inPortfolio: { count: 0 }, outIssued: { count: 0 } });
    expect(await listCheques(mdb, tenantId, { direction: "out" })).toHaveLength(2);
    await expectHealthy();
  });
});

describe("installments", () => {
  it("the schedule state is computed oldest-first from what was paid", () => {
    const s = scheduleState(
      [
        { seq: 1, dueDate: "2026-01-01", amount: "100" },
        { seq: 2, dueDate: "2026-02-01", amount: "100" },
        { seq: 3, dueDate: "2026-03-01", amount: "100" },
      ],
      "150",
      "2026-02-01",
    );
    expect(s.map((x) => [x.state, x.paid, x.remaining])).toEqual([
      ["paid", "100.0000", "0.0000"],
      ["due", "50.0000", "50.0000"],
      ["upcoming", "0.0000", "100.0000"],
    ]);
  });

  it("a credit sale is split into monthly installments that receipts settle in order", async () => {
    const inv = await postInvoice(mdb, tenantId, {
      kind: "sale", date: day(-40), paymentMode: "credit", partyId: customer, locationId: shelf, lines: [{ variantId: item, quantity: 10, unitPrice: "100" }],
    });
    // دفعة أولى 100 ثم 3 أقساط على الباقي (900)
    await postVoucher(mdb, tenantId, { kind: "receipt", partyId: customer, cashAccountId: acc.cash!, amount: "100", allocations: [{ invoiceId: inv.id, amount: "100" }] });
    const plan = await createInstallmentPlan(mdb, tenantId, { invoiceId: inv.id, count: 3, firstDue: day(-20) }, today);
    expect(plan).toMatchObject({ total: "900.0000", paid: "0.0000", remaining: "900.0000", frequency: "month" });
    expect(plan.installments.map((i) => i.amount)).toEqual(["300.0000", "300.0000", "300.0000"]);
    expect(plan.installments[0]!.state).toBe("overdue");
    expect(plan.overdueAmount).toBe("300.0000");
    await rejectsWith(createInstallmentPlan(mdb, tenantId, { invoiceId: inv.id, count: 2, firstDue: today }, today), "خطة تقسيط قائمة");

    const due = await dueInstallments(mdb, tenantId, today, 40);
    expect(due[0]).toMatchObject({ invoiceNumber: inv.displayNumber, seq: 1, state: "overdue", partyPhone: "0933 123 456" });

    await postVoucher(mdb, tenantId, { kind: "receipt", partyId: customer, cashAccountId: acc.cash!, amount: "450", allocations: [{ invoiceId: inv.id, amount: "450" }] });
    const after = (await getInvoicePlan(mdb, tenantId, inv.id, today))!;
    expect(after.installments.map((i) => [i.state, i.remaining])).toEqual([
      ["paid", "0.0000"],
      ["partial", "150.0000"],
      ["upcoming", "300.0000"],
    ]);
    expect(after.paid).toBe("450.0000");

    // إعادة الجدولة: إلغاء ثم خطة بمبالغ مخصصة لمجموع المتبقي
    await cancelInstallmentPlan(mdb, tenantId, after.id);
    await rejectsWith(createInstallmentPlan(mdb, tenantId, { invoiceId: inv.id, firstDue: today, amounts: ["100", "100"] }, today), "يجب أن يساوي");
    const custom = await createInstallmentPlan(mdb, tenantId, { invoiceId: inv.id, firstDue: today, frequency: "week", amounts: ["250", "200"] }, today);
    expect(custom.installments.map((i) => [i.dueDate, i.amount])).toEqual([[today, "250.0000"], [day(7), "200.0000"]]);
    await rejectsWith(createInstallmentPlan(mdb, tenantId, { invoiceId: (await postInvoice(mdb, tenantId, {
      kind: "sale", paymentMode: "cash", cashAccountId: acc.cash, locationId: shelf, lines: [{ variantId: item, quantity: 1, unitPrice: "1" }],
    })).id, count: 2, firstDue: today }, today), "فاتورة بيع آجلة");
  });
});

describe("quotations", () => {
  it("a quote is edited while open, totals follow invoice rules, and converting it posts the same invoice once", async () => {
    let q = await saveQuote(mdb, tenantId, {
      customerName: "زبون عابر", customerPhone: "0944000000", validUntil: day(7), discount: "10",
      lines: [{ variantId: item, quantity: 3, unitPrice: "200", discount: "20", taxRuleId: vat }],
    });
    expect(q).toMatchObject({ displayNumber: "Q-1", status: "draft", customerName: "زبون عابر" });
    // 600 − 20 − 10 = 570 ؛ رسم 5% = 28.50 ؛ الإجمالي 598.50
    expect(q).toMatchObject({ grossTotal: "600.0000", discountTotal: "30.0000", netTotal: "570.0000", taxTotal: "28.5000", total: "598.5000" });

    q = await saveQuote(mdb, tenantId, {
      id: q.id, partyId: customer, discount: "10",
      lines: [{ variantId: item, quantity: 4, unitPrice: "200", discount: "20", taxRuleId: vat }],
    });
    expect(q).toMatchObject({ displayNumber: "Q-1", total: "808.5000", customerName: "أبو أحمد" });
    await setQuoteStatus(mdb, tenantId, q.id, "sent");
    await rejects(saveQuote(sdb, tenantId, { customerName: "x", lines: [{ variantId: item, quantity: 1, unitPrice: "1" }] }), "FORBIDDEN_ROLE");

    const invoiceId = await convertQuote(mdb, tenantId, q.id, { paymentMode: "cash", cashAccountId: acc.cash, locationId: shelf });
    const inv = (await getInvoice(mdb, tenantId, invoiceId))!;
    expect(inv).toMatchObject({ total: q.total, netTotal: q.netTotal, taxTotal: q.taxTotal, discountTotal: q.discountTotal });
    expect((await getQuote(mdb, tenantId, q.id))!).toMatchObject({ status: "accepted", invoiceId });
    await rejectsWith(convertQuote(mdb, tenantId, q.id, { paymentMode: "cash", cashAccountId: acc.cash, locationId: shelf }), "مغلق");
    await rejectsWith(saveQuote(mdb, tenantId, { id: q.id, partyId: customer, lines: [{ variantId: item, quantity: 1, unitPrice: "1" }] }), "لا يُعدَّل");
    expect((await listQuotes(mdb, tenantId))[0]).toMatchObject({ displayNumber: "Q-1", status: "accepted", customer: "أبو أحمد" });
    await expectHealthy();
  });
});

describe("purchase invoice against a receiving order", () => {
  it("cannot bill more than was actually received", async () => {
    const ro = await createReceivingOrder(mdb, tenantId, { reference: "PO-9", lines: [{ variantId: item, expectedQty: 10 }] });
    await receiveAgainstOrder(mdb, tenantId, { orderId: ro.id, variantId: item, locationId: shelf, quantity: 6 });
    await rejectsWith(
      postInvoice(mdb, tenantId, { kind: "purchase", paymentMode: "credit", partyId: supplier, receivingOrderId: ro.id, lines: [{ variantId: item, quantity: 8, unitPrice: "100" }] }),
      "تتجاوز المستلمة",
    );
    await postInvoice(mdb, tenantId, { kind: "purchase", paymentMode: "credit", partyId: supplier, receivingOrderId: ro.id, lines: [{ variantId: item, quantity: 4, unitPrice: "100" }] });
    await rejectsWith(
      postInvoice(mdb, tenantId, { kind: "purchase", paymentMode: "credit", partyId: supplier, receivingOrderId: ro.id, lines: [{ variantId: item, quantity: 3, unitPrice: "100" }] }),
      "تتجاوز المستلمة",
    );
    await postInvoice(mdb, tenantId, { kind: "purchase", paymentMode: "credit", partyId: supplier, receivingOrderId: ro.id, lines: [{ variantId: item, quantity: 2, unitPrice: "100" }] });
    await expectHealthy();
  });
});

describe("fiscal year close", () => {
  it("computes the fiscal year end from the start month", () => {
    expect(fiscalYearEnd("2026-03-15", 1)).toBe("2026-12-31");
    expect(fiscalYearEnd("2026-03-15", 7)).toBe("2026-06-30");
    expect(fiscalYearEnd("2026-08-01", 7)).toBe("2027-06-30");
  });

  it("closing a past year moves its profit to retained earnings and keeps the income statement intact", async () => {
    // سنة مالية تبدأ في الشهر الحالي، فالسنة السابقة انتهت أمس-الشهر
    const startMonth = Number(today.slice(5, 7));
    await withTenant(odb, tenantId, (tx) => tx.query("SELECT app.acc_update_settings(NULL, NULL, $1::int, false)", [startMonth]));
    const lastYearEnd = new Date(Date.UTC(Number(today.slice(0, 4)), startMonth - 1, 1));
    lastYearEnd.setUTCDate(0);
    const yearEnd = lastYearEnd.toISOString().slice(0, 10);
    const yearStart = new Date(Date.UTC(Number(yearEnd.slice(0, 4)) - 1, Number(yearEnd.slice(5, 7)), Number(yearEnd.slice(8, 10)) + 1)).toISOString().slice(0, 10);

    // بيع في السنة المنتهية
    await postInvoice(mdb, tenantId, {
      kind: "sale", date: yearEnd, paymentMode: "cash", cashAccountId: acc.cash, locationId: shelf, lines: [{ variantId: item, quantity: 2, unitPrice: "500" }],
    });
    const before = await incomeStatement(mdb, tenantId, { from: yearStart, to: yearEnd });
    expect(Number(before.netProfit)).not.toBe(0);

    await rejects(closeFiscalYear(mdb, tenantId, yearEnd), "FORBIDDEN_ROLE");
    await rejectsWith(closeFiscalYear(odb, tenantId, day(-400).slice(0, 8) + "15"), "آخر يوم");
    const entryId = await closeFiscalYear(odb, tenantId, yearEnd);
    const closes = await listFiscalYearCloses(odb, tenantId);
    expect(closes[0]).toMatchObject({ yearEnd, entryId, netProfit: before.netProfit, reversed: false });
    expect((await getAccountingSettings(odb, tenantId)).lockDate).toBe(yearEnd);

    // قائمة الدخل للسنة لم تتغير، والميزانية بعدها: الربح صار في الأرباح المحتجزة
    expect((await incomeStatement(mdb, tenantId, { from: yearStart, to: yearEnd })).netProfit).toBe(before.netProfit);
    const bs = await balanceSheet(mdb, tenantId, yearEnd);
    expect(bs.balanced).toBe(true);
    expect(bs.equity.find((r) => r.systemKey === "retained_earnings")?.amount).toBe(before.netProfit);
    await rejectsWith(closeFiscalYear(odb, tenantId, yearEnd), "مقفلة سابقاً");

    // التراجع: يفتح الفترة ويعكس القيد، ثم يمكن الإقفال مجدداً
    await reopenFiscalYear(odb, tenantId, yearEnd);
    expect((await listFiscalYearCloses(odb, tenantId))[0]!.reversed).toBe(true);
    expect((await balanceSheet(mdb, tenantId, yearEnd)).equity.find((r) => r.systemKey === "retained_earnings")).toBeUndefined();
    expect((await incomeStatement(mdb, tenantId, { from: yearStart, to: yearEnd })).netProfit).toBe(before.netProfit);
    await closeFiscalYear(odb, tenantId, yearEnd, false);
    await expectHealthy();
  });
});

describe("monthly performance (3D overview)", () => {
  it("returns every month of the window, with this month's sales and a profit = income − expenses", async () => {
    const perf = await monthlyPerformance(mdb, tenantId, 12, today);
    expect(perf).toHaveLength(12);
    expect(perf[11]!.month).toBe(today.slice(0, 7));
    const m = perf[11]!;
    expect(Number(m.sales)).toBeGreaterThan(0);
    expect(Number(m.profit)).toBeCloseTo(Number(m.income) - Number(m.expenses), 4);
  });
});
