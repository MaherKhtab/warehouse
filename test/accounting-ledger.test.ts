// نواة الدفتر المحاسبي (0018): التوازن، الإلحاق فقط، العكس، الفترات، الأرصدة، العملات، والعزل.
// PostgreSQL حقيقي (PGlite) بدور warehouse_app وعضويات موثّقة — كما في الإنتاج.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { currencyDecimals } from "../src/core/accounting/currency";
import { SYSTEM_ACCOUNT_KEYS } from "../src/core/accounting/types";
import { createAccount, getAccount, listAccounts, updateAccount } from "../src/core/services/accounting/accounts";
import { getEntry, listEntries, postManualEntry, reverseEntry } from "../src/core/services/accounting/journal";
import { closePeriod, listPeriods, reopenPeriod } from "../src/core/services/accounting/periods";
import { accountLedger, trialBalance, verifyAccounting } from "../src/core/services/accounting/reports";
import { getAccountingSettings, updateAccountingSettings } from "../src/core/services/accounting/settings";
import { addMemberByEmail } from "../src/core/services/memberships";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";
import { seedStore } from "./helpers/fixtures";

let db: TestDb;
let seq = 0;

const isCode = (code: DomainError["code"]) => (e: unknown) => e instanceof DomainError && e.code === code;
const rejects = (p: Promise<unknown>, code: DomainError["code"]) => expect(p).rejects.toSatisfy(isCode(code));

/** يوم في شهر سابق (بتوقيت UTC، بعيداً عن حدود منتصف الليل). */
function monthsAgo(n: number, day = 15): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, day)).toISOString().slice(0, 10);
}

interface Store {
  tenantId: string;
  owner: Database;
  manager: Database;
  staff: Database;
  /** معرّف كل حساب نظامي بمفتاحه. */
  acc: Record<string, string>;
}

/** متجر بمالك ومدير وموظف موثّقين. */
async function newStore(): Promise<Store> {
  seq += 1;
  const [o, m, s] = await Promise.all([
    createTestUser(db, `owner${seq}`),
    createTestUser(db, `manager${seq}`),
    createTestUser(db, `staff${seq}`),
  ]);
  const tenantId = (await createTenant(db.app, { slug: `acc-${seq}-${Date.now()}`, name: `متجر ${seq}`, sectors: ["warehouse"], ownerUserId: o.id })).id;
  const owner = memberDatabase(db.app, o.id, tenantId);
  await addMemberByEmail(owner, tenantId, m.email, "manager");
  await addMemberByEmail(owner, tenantId, s.email, "staff");
  const accounts = await listAccounts(owner, tenantId);
  const acc = Object.fromEntries(accounts.filter((a) => a.systemKey).map((a) => [a.systemKey as string, a.id]));
  return { tenantId, owner, manager: memberDatabase(db.app, m.id, tenantId), staff: memberDatabase(db.app, s.id, tenantId), acc };
}

/** قيد بسيط: من ح/ debitKey إلى ح/ creditKey. */
function simple(st: Store, debitKey: string, creditKey: string, amount: string, extra: { date?: string; memo?: string } = {}) {
  return postManualEntry(st.manager, st.tenantId, {
    date: extra.date,
    memo: extra.memo ?? "قيد اختبار",
    lines: [
      { accountId: st.acc[debitKey]!, debit: amount },
      { accountId: st.acc[creditKey]!, credit: amount },
    ],
  });
}

function balanceOf(st: Store, key: string) {
  return listAccounts(st.owner, st.tenantId).then((all) => all.find((a) => a.systemKey === key)?.balance);
}

/** استدعاء محرك الترحيل الداخلي بصلاحية النظام (كما سيفعل محرك التقييم في المرحلة 2). */
function systemEntry(tenantId: string, date: string, lines: object[], policy: "reject" | "shift" = "shift") {
  return withTenant(db.owner, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `SELECT app.acc_insert_entry($1::date, 'opening', NULL, NULL, 'قيد نظامي', NULL, NULL, $2::jsonb, NULL, NULL, $3, false) AS id`,
      [date, JSON.stringify(lines), policy],
    );
    return rows[0]!.id;
  });
}

beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

describe("bootstrap: every store gets its books", () => {
  it("a new store starts in Syrian pounds with the full default chart", async () => {
    const st = await newStore();
    const settings = await getAccountingSettings(st.owner, st.tenantId);
    expect(settings).toMatchObject({ baseCurrency: "SYP", decimals: 2, costingMethod: "avco", uiLevel: "basic", activatedAt: null, lockDate: null });

    const accounts = await listAccounts(st.owner, st.tenantId);
    expect(accounts).toHaveLength(35); // 33 + حسابا الشيكات (0050)
    expect(accounts.map((a) => a.systemKey).sort()).toEqual([...SYSTEM_ACCOUNT_KEYS].sort());
    const byKey = (k: string) => accounts.find((a) => a.systemKey === k)!;
    expect(byKey("cash")).toMatchObject({ code: "1111", path: "1/11/111/1111", depth: 3, type: "asset", normalSide: "debit", cashKind: "cash" });
    expect(byKey("sales")).toMatchObject({ type: "income", normalSide: "credit" });
    expect(byKey("sales_returns")).toMatchObject({ type: "income", normalSide: "debit" }); // حساب مقابل
    for (const k of ["inventory", "inventory_transit", "grni", "receivable", "payable"]) {
      expect(byKey(k).allowManual, k).toBe(false); // حسابات رقابية
    }
    expect(accounts.every((a) => a.balance === "0.0000")).toBe(true);
  });

  it("stores created without an owner get books too, and bootstrapping again changes nothing", async () => {
    const s = await seedStore(db.app);
    await withTenant(db.owner, s.tenant.id, (tx) => tx.query("SELECT app.acc_bootstrap_tenant($1)", [s.tenant.id]));
    const n = await withTenant(db.app, s.tenant.id, async (tx) =>
      (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM acc_accounts")).rows[0]!.n);
    expect(n).toBe(35);
  });

  it("automatic setup leaves no trace in the store's audit log (the module stays invisible)", async () => {
    const st = await newStore();
    const { rows } = await withTenant(st.owner, st.tenantId, (tx) =>
      tx.query<{ n: number }>("SELECT count(*)::int AS n FROM audit_events WHERE entity LIKE 'acc\\_%'"));
    expect(rows[0]!.n).toBe(0);
  });

  it("currency decimals match between the database and the application", async () => {
    const codes = ["SYP", "USD", "EUR", "TRY", "KWD", "JOD", "IQD", "JPY", "KRW", "LBP"];
    const { rows } = await withTenant(db.app, (await seedStore(db.app)).tenant.id, (tx) =>
      tx.query<{ code: string; d: number }>("SELECT c AS code, app.acc_currency_decimals(c) AS d FROM unnest($1::text[]) AS c", [codes]));
    for (const r of rows) expect(Number(r.d), r.code).toBe(currencyDecimals(r.code));
  });
});

describe("chart of accounts", () => {
  let st: Store;
  beforeAll(async () => {
    st = await newStore();
  });

  it("the owner adds a bank under «البنوك»; type and side come from the parent", async () => {
    const bank = await createAccount(st.owner, st.tenantId, { parentId: st.acc.banks!, code: "1121", name: "بنك البركة", cashKind: "bank" });
    expect(bank).toMatchObject({ type: "asset", normalSide: "debit", path: "1/11/112/1121", depth: 3, isGroup: false, cashKind: "bank" });
    const audit = await withTenant(st.owner, st.tenantId, (tx) =>
      tx.query<{ action: string }>("SELECT action FROM audit_events WHERE entity = 'acc_accounts' AND entity_id = $1", [bank.id]));
    expect(audit.rows.map((r) => r.action)).toEqual(["insert"]);
  });

  it("enforces the hierarchy: code prefix, groups only as parents, unique codes", async () => {
    await rejects(createAccount(st.owner, st.tenantId, { parentId: st.acc.banks!, code: "1191", name: "رمز خاطئ" }), "ACCOUNTING_RULE");
    await rejects(createAccount(st.owner, st.tenantId, { parentId: st.acc.cash!, code: "11111", name: "تحت حساب فرعي" }), "ACCOUNTING_RULE");
    await rejects(createAccount(st.owner, st.tenantId, { parentId: st.acc.banks!, code: "1121", name: "مكرر" }), "ALREADY_EXISTS");
    await rejects(createAccount(st.owner, st.tenantId, { parentId: st.acc.banks!, code: "11a", name: "حروف" }), "VALIDATION");
  });

  it("only the owner edits the chart, and never by direct writes", async () => {
    await rejects(createAccount(st.manager, st.tenantId, { parentId: st.acc.banks!, code: "1122", name: "بنك" }), "FORBIDDEN_ROLE");
    await rejects(
      withTenant(st.owner, st.tenantId, (tx) => tx.query("INSERT INTO acc_accounts (tenant_id, code, name, account_type, normal_side) VALUES ($1, '6', 'x', 'asset', 'debit')", [st.tenantId])),
      "PERMISSION_DENIED",
    );
    await rejects(withTenant(st.owner, st.tenantId, (tx) => tx.query("UPDATE acc_accounts SET name = 'x'")), "PERMISSION_DENIED");
  });

  it("system accounts and accounts with a balance cannot be switched off", async () => {
    await rejects(updateAccount(st.owner, st.tenantId, st.acc.cash!, { isActive: false }), "ACCOUNTING_RULE");
    const box = await createAccount(st.owner, st.tenantId, { parentId: st.acc.cash_boxes!, code: "1112", name: "صندوق الفرع", cashKind: "cash" });
    await postManualEntry(st.manager, st.tenantId, {
      memo: "تمويل صندوق الفرع",
      lines: [{ accountId: box.id, debit: "500" }, { accountId: st.acc.capital!, credit: "500" }],
    });
    await rejects(updateAccount(st.owner, st.tenantId, box.id, { isActive: false }), "ACCOUNTING_RULE");
    await rejects(updateAccount(st.owner, st.tenantId, box.id, { isGroup: true }), "ACCOUNTING_RULE"); // عليه قيود

    const spare = await createAccount(st.owner, st.tenantId, { parentId: st.acc.cash_boxes!, code: "1113", name: "صندوق احتياطي" });
    expect(await updateAccount(st.owner, st.tenantId, spare.id, { isActive: false, name: "صندوق قديم" })).toMatchObject({ isActive: false, name: "صندوق قديم" });
    await rejects(
      postManualEntry(st.manager, st.tenantId, { memo: "x", lines: [{ accountId: spare.id, debit: "1" }, { accountId: st.acc.capital!, credit: "1" }] }),
      "ACCOUNTING_RULE",
    );
  });
});

describe("manual journal entries", () => {
  let st: Store;
  beforeAll(async () => {
    st = await newStore();
  });

  it("posts a balanced entry and updates balances, groups and the trial balance", async () => {
    const e = await simple(st, "cash", "capital", "1000000", { memo: "رأس المال المدفوع" });
    expect(e).toMatchObject({ number: 1, source: "manual", total: "1000000.0000", currency: null, reversedByEntryId: null });
    expect(e.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([
      ["1111", "1000000.0000", "0.0000"],
      ["31", "0.0000", "1000000.0000"],
    ]);
    const e2 = await simple(st, "general_expense", "cash", "25000.50");
    expect(e2.number).toBe(2);

    expect(await balanceOf(st, "cash")).toBe("974999.5000");
    expect(await balanceOf(st, "capital")).toBe("1000000.0000"); // رصيد دائن طبيعي = موجب
    expect(await balanceOf(st, "assets")).toBe("974999.5000"); // التجميعي = مجموع ما تحته
    expect(await balanceOf(st, "expenses")).toBe("25000.5000");

    const tb = await trialBalance(st.owner, st.tenantId);
    expect(tb.balanced).toBe(true);
    expect(tb.totals).toMatchObject({ periodDebit: "1025000.5000", periodCredit: "1025000.5000" });
    expect(await verifyAccounting(st.owner, st.tenantId)).toEqual({ balanceDiscrepancies: 0, unbalancedEntries: 0, ok: true });
  });

  it("refuses unbalanced, one-sided, single-line and over-precise entries", async () => {
    const cash = st.acc.cash!;
    const capital = st.acc.capital!;
    await rejects(postManualEntry(st.manager, st.tenantId, { memo: "x", lines: [{ accountId: cash, debit: "10" }, { accountId: capital, credit: "9" }] }), "VALIDATION");
    await rejects(postManualEntry(st.manager, st.tenantId, { memo: "x", lines: [{ accountId: cash, debit: "10" }] }), "VALIDATION");
    await rejects(postManualEntry(st.manager, st.tenantId, { memo: "x", lines: [{ accountId: cash, debit: "10", credit: "10" }, { accountId: capital, credit: "10" }] }), "VALIDATION");
    await rejects(postManualEntry(st.manager, st.tenantId, { memo: "x", lines: [{ accountId: cash, debit: "1.005" }, { accountId: capital, credit: "1.005" }] }), "VALIDATION");
    await rejects(postManualEntry(st.manager, st.tenantId, { memo: " ", lines: [{ accountId: cash, debit: "1" }, { accountId: capital, credit: "1" }] }), "VALIDATION");
  });

  it("the database itself refuses an unbalanced entry even if the application is bypassed", async () => {
    const lines = [{ account_id: st.acc.cash, debit: "10" }, { account_id: st.acc.capital, credit: "9" }];
    await rejects(
      withTenant(st.manager, st.tenantId, (tx) =>
        tx.query("SELECT app.acc_post_manual_entry(NULL, 'x', NULL, NULL, NULL, $1::jsonb)", [JSON.stringify(lines)])),
      "UNBALANCED_ENTRY",
    );
  });

  it("posts only to active leaf accounts, never to control accounts by hand", async () => {
    await rejects(simple(st, "current_assets", "capital", "1"), "ACCOUNTING_RULE"); // تجميعي
    await rejects(simple(st, "inventory", "capital", "1"), "ACCOUNTING_RULE"); // رقابي: تُرحّله المستندات
    await rejects(simple(st, "receivable", "sales", "1"), "ACCOUNTING_RULE");
  });

  it("staff cannot post journal entries", async () => {
    await rejects(
      postManualEntry(st.staff, st.tenantId, { memo: "x", lines: [{ accountId: st.acc.cash!, debit: "1" }, { accountId: st.acc.capital!, credit: "1" }] }),
      "FORBIDDEN_ROLE",
    );
  });

  it("the same idempotency key never posts twice", async () => {
    const input = {
      memo: "مزامنة مكررة",
      idempotencyKey: "offline:entry:1",
      lines: [{ accountId: st.acc.cash!, debit: "7" }, { accountId: st.acc.other_income!, credit: "7" }],
    };
    const a = await postManualEntry(st.manager, st.tenantId, input);
    const b = await postManualEntry(st.manager, st.tenantId, input);
    expect(b.id).toBe(a.id);
    const same = (await listEntries(st.owner, st.tenantId)).filter((e) => e.memo === "مزامنة مكررة");
    expect(same).toHaveLength(1);
  });

  it("stores are isolated: no shared entries, and no posting to another store's accounts", async () => {
    const other = await newStore();
    expect(await listEntries(other.owner, other.tenantId)).toHaveLength(0);
    const mine = (await listEntries(st.owner, st.tenantId))[0]!;
    expect(await getEntry(other.owner, other.tenantId, mine.id)).toBeNull();
    expect(await getAccount(other.owner, other.tenantId, st.acc.cash!)).toBeNull();
    await rejects(
      postManualEntry(other.manager, other.tenantId, {
        memo: "حساب متجر آخر",
        lines: [{ accountId: st.acc.cash!, debit: "1" }, { accountId: other.acc.capital!, credit: "1" }],
      }),
      "ACCOUNTING_RULE",
    );
    await rejects(withTenant(st.owner, other.tenantId, (tx) => tx.query("SELECT 1")), "TENANT_MISMATCH");
  });
});

describe("the journal is append-only", () => {
  let st: Store;
  beforeAll(async () => {
    st = await newStore();
    await simple(st, "cash", "capital", "100");
  });

  it("the app role cannot update or delete entries, lines or balances", async () => {
    for (const sql of [
      "UPDATE acc_journal_entries SET memo = 'x'",
      "DELETE FROM acc_journal_lines",
      "UPDATE acc_account_balances SET debit_total = 0",
      "INSERT INTO acc_journal_entries (tenant_id, number, entry_date, period_start, source_type, total) VALUES (app.current_tenant_id(), 99, current_date, date_trunc('month', current_date)::date, 'manual', 1)",
    ]) {
      await rejects(withTenant(st.owner, st.tenantId, (tx) => tx.query(sql)), "PERMISSION_DENIED");
    }
  });

  it("even the table owner cannot rewrite posted entries or balances", async () => {
    await rejects(withTenant(db.owner, st.tenantId, (tx) => tx.query("UPDATE acc_journal_entries SET memo = 'x'")), "JOURNAL_IMMUTABLE");
    await rejects(withTenant(db.owner, st.tenantId, (tx) => tx.query("DELETE FROM acc_journal_lines")), "JOURNAL_IMMUTABLE");
    await rejects(withTenant(db.owner, st.tenantId, (tx) => tx.query("UPDATE acc_account_balances SET debit_total = 0")), "ACCOUNT_BALANCE_WRITE");
  });

  it("a raw unbalanced insert by the owner fails at COMMIT and leaves nothing behind", async () => {
    const before = (await listEntries(st.owner, st.tenantId)).length;
    await rejects(
      withTenant(db.owner, st.tenantId, async (tx) => {
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO acc_journal_entries (tenant_id, number, entry_date, period_start, source_type, total)
           VALUES ($1, 9999, current_date, date_trunc('month', current_date)::date, 'manual', 50) RETURNING id`,
          [st.tenantId],
        );
        await tx.query("INSERT INTO acc_journal_lines (tenant_id, entry_id, line_no, account_id, debit) VALUES ($1, $2, 1, $3, 50)", [
          st.tenantId,
          rows[0]!.id,
          st.acc.cash,
        ]);
      }),
      "UNBALANCED_ENTRY",
    );
    expect(await listEntries(st.owner, st.tenantId)).toHaveLength(before);
    expect((await verifyAccounting(st.owner, st.tenantId)).ok).toBe(true);
  });
});

describe("reversing entries", () => {
  let st: Store;
  beforeAll(async () => {
    st = await newStore();
  });

  it("a reversal mirrors the entry, restores the balances, and happens once", async () => {
    const e = await simple(st, "general_expense", "cash", "300", { memo: "مصروف خاطئ" });
    const r = await reverseEntry(st.manager, st.tenantId, e.id, { reason: "أُدخل مرتين" });
    expect(r).toMatchObject({ source: "reversal", reversesEntryId: e.id, total: "300.0000" });
    expect(r.memo).toContain(`عكس القيد رقم ${e.number}`);
    expect(r.lines.map((l) => [l.accountId, l.debit, l.credit])).toEqual([
      [st.acc.general_expense, "0.0000", "300.0000"],
      [st.acc.cash, "300.0000", "0.0000"],
    ]);
    expect((await getEntry(st.owner, st.tenantId, e.id))?.reversedByEntryId).toBe(r.id);
    expect(await balanceOf(st, "cash")).toBe("0.0000");
    expect(await balanceOf(st, "general_expense")).toBe("0.0000");

    await rejects(reverseEntry(st.manager, st.tenantId, e.id), "ACCOUNTING_RULE"); // مرة واحدة
    await rejects(reverseEntry(st.manager, st.tenantId, r.id), "ACCOUNTING_RULE"); // لا يُعكس العكسي
  });

  it("automatic entries are corrected from their documents, not reversed directly", async () => {
    const id = await systemEntry(st.tenantId, monthsAgo(0, 1), [
      { account_id: st.acc.inventory, debit: "40" },
      { account_id: st.acc.opening_balance, credit: "40" },
    ]);
    await rejects(reverseEntry(st.manager, st.tenantId, id), "ACCOUNTING_RULE");
  });

  it("staff cannot reverse, and a reversal cannot predate its entry", async () => {
    const e = await simple(st, "cash", "capital", "10", { date: monthsAgo(0, 2) });
    await rejects(reverseEntry(st.staff, st.tenantId, e.id), "FORBIDDEN_ROLE");
    await rejects(reverseEntry(st.manager, st.tenantId, e.id, { date: monthsAgo(1, 1) }), "ACCOUNTING_RULE");
  });
});

describe("periods and closing", () => {
  let st: Store;
  beforeAll(async () => {
    st = await newStore();
    await simple(st, "cash", "capital", "1000", { date: monthsAgo(3) });
    await simple(st, "general_expense", "cash", "200", { date: monthsAgo(2) });
  });

  it("closing a month closes everything before it", async () => {
    const lock = await closePeriod(st.owner, st.tenantId, monthsAgo(2).slice(0, 7));
    const end = new Date(Date.UTC(Number(monthsAgo(2).slice(0, 4)), Number(monthsAgo(2).slice(5, 7)), 0)).toISOString().slice(0, 10);
    expect(lock).toBe(end);
    expect((await getAccountingSettings(st.owner, st.tenantId)).lockDate).toBe(end);
    const periods = await listPeriods(st.owner, st.tenantId);
    const byMonth = (d: string) => periods.find((p) => p.startsOn === `${d.slice(0, 7)}-01`);
    expect(byMonth(monthsAgo(3))).toMatchObject({ status: "closed", entries: 1 });
    expect(byMonth(monthsAgo(2))).toMatchObject({ status: "closed", entries: 1 });
  });

  it("users cannot post into a closed period", async () => {
    await rejects(simple(st, "cash", "capital", "5", { date: monthsAgo(3, 20) }), "PERIOD_CLOSED");
    const ok = await simple(st, "cash", "capital", "5", { date: monthsAgo(1) });
    expect(ok.date).toBe(monthsAgo(1));
  });

  it("system postings into a closed period move to the first open day and keep their original date", async () => {
    const lock = (await getAccountingSettings(st.owner, st.tenantId)).lockDate!;
    const id = await systemEntry(st.tenantId, monthsAgo(3, 10), [
      { account_id: st.acc.inventory, debit: "12" },
      { account_id: st.acc.inventory_gain, credit: "12" },
    ]);
    const e = await getEntry(st.owner, st.tenantId, id);
    const firstOpen = new Date(Date.parse(`${lock}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    expect(e).toMatchObject({ date: firstOpen, originalDate: monthsAgo(3, 10) });
    await rejects(systemEntry(st.tenantId, monthsAgo(3, 10), [
      { account_id: st.acc.inventory, debit: "1" },
      { account_id: st.acc.inventory_gain, credit: "1" },
    ], "reject"), "PERIOD_CLOSED");
  });

  it("only the owner closes or reopens, and an unfinished month cannot be closed", async () => {
    await rejects(closePeriod(st.manager, st.tenantId, monthsAgo(1)), "FORBIDDEN_ROLE");
    await rejects(reopenPeriod(st.manager, st.tenantId, monthsAgo(2)), "FORBIDDEN_ROLE");
    await rejects(closePeriod(st.owner, st.tenantId, monthsAgo(0)), "ACCOUNTING_RULE");
    await rejects(reopenPeriod(st.owner, st.tenantId, monthsAgo(1)), "ACCOUNTING_RULE"); // ليس مقفلاً
  });

  it("reopening a month reopens everything after it, and the change is audited", async () => {
    expect(await reopenPeriod(st.owner, st.tenantId, monthsAgo(3))).toBeNull();
    expect((await listPeriods(st.owner, st.tenantId)).every((p) => p.status === "open")).toBe(true);
    const e = await simple(st, "cash", "capital", "5", { date: monthsAgo(3, 20) });
    expect(e.date).toBe(monthsAgo(3, 20));
    const audit = await withTenant(st.owner, st.tenantId, (tx) =>
      tx.query<{ n: number }>("SELECT count(*)::int AS n FROM audit_events WHERE entity = 'acc_periods' AND action = 'update'"));
    expect(audit.rows[0]!.n).toBeGreaterThanOrEqual(4); // إقفال شهرين ثم فتحهما
  });
});

describe("reports", () => {
  let st: Store;
  beforeAll(async () => {
    st = await newStore();
    await simple(st, "cash", "capital", "1000", { date: monthsAgo(2, 5) });
    await simple(st, "general_expense", "cash", "150", { date: monthsAgo(1, 5) });
    await simple(st, "cash", "other_income", "40", { date: monthsAgo(1, 6) });
    await simple(st, "general_expense", "cash", "90", { date: monthsAgo(0, 1) });
  });

  it("the trial balance splits opening, period and closing balances and always balances", async () => {
    const tb = await trialBalance(st.owner, st.tenantId, { from: monthsAgo(1, 1), to: monthsAgo(1, 28) });
    expect(tb.balanced).toBe(true);
    const cash = tb.rows.find((r) => r.accountId === st.acc.cash)!;
    expect(cash).toMatchObject({
      openingDebit: "1000.0000",
      openingCredit: "0.0000",
      periodDebit: "40.0000",
      periodCredit: "150.0000",
      closingDebit: "890.0000",
      closingCredit: "0.0000",
    });
    const capital = tb.rows.find((r) => r.accountId === st.acc.capital)!;
    expect(capital).toMatchObject({ openingCredit: "1000.0000", periodDebit: "0.0000", closingCredit: "1000.0000" });
    expect(tb.totals.closingDebit).toBe(tb.totals.closingCredit);
  });

  it("an account ledger carries a running balance from its opening balance", async () => {
    const l = await accountLedger(st.owner, st.tenantId, st.acc.cash!, { from: monthsAgo(1, 1) });
    expect(l.openingBalance).toBe("1000.0000");
    expect(l.lines.map((x) => [x.debit, x.credit, x.balance])).toEqual([
      ["0.0000", "150.0000", "850.0000"],
      ["40.0000", "0.0000", "890.0000"],
      ["0.0000", "90.0000", "800.0000"],
    ]);
    expect(l).toMatchObject({ totalDebit: "40.0000", totalCredit: "240.0000", closingBalance: "800.0000" });

    // الحساب التجميعي يجمع ما تحته (مجموعة الصناديق)، والدائن الطبيعي يظهر موجباً
    expect((await accountLedger(st.owner, st.tenantId, st.acc.cash_boxes!)).closingBalance).toBe("800.0000");
    expect((await accountLedger(st.owner, st.tenantId, st.acc.capital!)).closingBalance).toBe("1000.0000");
  });
});

describe("foreign currency entries", () => {
  let st: Store;
  beforeAll(async () => {
    st = await newStore();
  });

  it("converts at the given rate, keeps the foreign amounts, and books rounding to «فروقات صرف العملات»", async () => {
    const e = await postManualEntry(st.manager, st.tenantId, {
      memo: "إيداع بالدولار",
      currency: "usd",
      exchangeRate: "13000.5",
      lines: [
        { accountId: st.acc.cash!, debit: "1.00" },
        { accountId: st.acc.capital!, credit: "0.33" },
        { accountId: st.acc.capital!, credit: "0.33" },
        { accountId: st.acc.capital!, credit: "0.34" },
      ],
    });
    expect(e).toMatchObject({ currency: "USD", exchangeRate: "13000.5000000000", total: "13000.5100" });
    expect(e.lines.map((l) => [l.debit, l.credit, l.amountCurrency])).toEqual([
      ["13000.5000", "0.0000", "1.0000"],
      ["0.0000", "4290.1700", "-0.3300"],
      ["0.0000", "4290.1700", "-0.3300"],
      ["0.0000", "4420.1700", "-0.3400"],
      ["0.0100", "0.0000", null], // فرق التقريب
    ]);
    expect(e.lines[4]!.accountId).toBe(st.acc.fx_difference);
    expect((await verifyAccounting(st.owner, st.tenantId)).ok).toBe(true);
  });

  it("requires a rate, and the database rejects base amounts that do not match the rate", async () => {
    await rejects(
      postManualEntry(st.manager, st.tenantId, { memo: "x", currency: "USD", lines: [{ accountId: st.acc.cash!, debit: "1" }, { accountId: st.acc.capital!, credit: "1" }] }),
      "VALIDATION",
    );
    const lines = [
      { account_id: st.acc.cash, debit: "100", amount_currency: "1" },
      { account_id: st.acc.capital, credit: "100", amount_currency: "-1" },
    ];
    await rejects(
      withTenant(st.manager, st.tenantId, (tx) =>
        tx.query("SELECT app.acc_post_manual_entry(NULL, 'x', NULL, 'USD', 13000, $1::jsonb)", [JSON.stringify(lines)])),
      "ACCOUNTING_RULE",
    );
  });
});

describe("settings and activation", () => {
  it("the owner picks another base currency at activation until real documents exist", async () => {
    const st = await newStore();
    await rejects(updateAccountingSettings(st.manager, st.tenantId, { baseCurrency: "USD" }), "FORBIDDEN_ROLE");
    // قيد نظامي (أرقام الكتالوج بعملة المتجر نفسها) لا يمنع اختيار العملة
    await systemEntry(st.tenantId, monthsAgo(0, 1), [
      { account_id: st.acc.inventory, debit: "10" },
      { account_id: st.acc.opening_balance, credit: "10" },
    ]);
    const s = await updateAccountingSettings(st.owner, st.tenantId, { baseCurrency: "usd", activate: true, uiLevel: "standard" });
    expect(s).toMatchObject({ baseCurrency: "USD", decimals: 2, uiLevel: "standard" });
    expect(s.activatedAt).toBeInstanceOf(Date);

    await simple(st, "cash", "capital", "10");
    await rejects(updateAccountingSettings(st.owner, st.tenantId, { baseCurrency: "SYP" }), "ACCOUNTING_RULE");
    await rejects(updateAccountingSettings(st.owner, st.tenantId, { baseCurrency: "US" }), "VALIDATION");
    expect((await updateAccountingSettings(st.owner, st.tenantId, { uiLevel: "advanced" })).uiLevel).toBe("advanced");
  });

  it("an expired store is read-only for accounting too, but its books stay readable", async () => {
    const st = await newStore();
    await simple(st, "cash", "capital", "10");
    await db.owner.transaction((tx) => tx.query("UPDATE tenants SET trial_ends_at = now() - interval '1 minute' WHERE id = $1", [st.tenantId]));
    await rejects(simple(st, "cash", "capital", "10"), "TRIAL_EXPIRED");
    expect((await trialBalance(st.owner, st.tenantId)).balanced).toBe(true);
  });
});

describe("the accounting UI is opt-in per store", () => {
  it("is hidden by default while the engine keeps the books; the platform owner turns it on per store", async () => {
    const { adminSetFeature, getEnabledFeatures, adminListTenants } = await import("../src/core/services/features");
    const st = await newStore();
    expect((await getEnabledFeatures(st.owner, st.tenantId)).has("accounting")).toBe(false);
    expect((await getEnabledFeatures(st.owner, st.tenantId)).has("returns")).toBe(true); // بقية الميزات كما هي
    expect((await adminListTenants(db.owner)).find((t) => t.id === st.tenantId)?.disabled).toContain("accounting");
    expect(await listAccounts(st.owner, st.tenantId)).toHaveLength(35); // الدفاتر موجودة والوحدة مخفية

    await adminSetFeature(db.owner, st.tenantId, "accounting", true);
    expect((await getEnabledFeatures(st.owner, st.tenantId)).has("accounting")).toBe(true);
    expect((await adminListTenants(db.owner)).find((t) => t.id === st.tenantId)?.disabled).not.toContain("accounting");
    await adminSetFeature(db.owner, st.tenantId, "accounting", false);
    expect((await getEnabledFeatures(st.owner, st.tenantId)).has("accounting")).toBe(false);
  });
});
