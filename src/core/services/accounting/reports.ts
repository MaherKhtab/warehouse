// تقارير الدفتر: ميزان المراجعة، ودفتر أستاذ حساب برصيد جارٍ، وفحص سلامة الدفاتر.
// كل المبالغ نصوص numeric من قاعدة البيانات (لا أرقام عشرية عائمة)، والمجاميع تُحسب في SQL أو بـ bigint.
import { DomainError } from "../../db/errors";
import { assertUuid, withTenant } from "../../db/tenant-context";
import type { Database } from "../../db/types";
import { formatMoney, parseMoney, sumMoney } from "../../accounting/money";
import type { AccountType, EntrySource, NormalSide } from "../../accounting/types";
import { readAccount, type Account } from "./accounts";
import { assertIsoDate } from "./shared";

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  type: AccountType;
  normalSide: NormalSide;
  /** الرصيد الافتتاحي (قبل from) مفصولاً إلى طرف مدين أو دائن. */
  openingDebit: string;
  openingCredit: string;
  /** حركة الفترة. */
  periodDebit: string;
  periodCredit: string;
  /** الرصيد الختامي (حتى to). */
  closingDebit: string;
  closingCredit: string;
}

export interface TrialBalance {
  from: string | null;
  to: string | null;
  rows: TrialBalanceRow[];
  totals: Omit<TrialBalanceRow, "accountId" | "code" | "name" | "type" | "normalSide">;
  /** المدين = الدائن في الافتتاحي والحركة والختامي. */
  balanced: boolean;
}

/** ميزان المراجعة بالأرصدة والمجاميع للحسابات الفرعية التي لها رصيد أو حركة. */
export async function trialBalance(
  db: Database,
  tenantId: string,
  range: { from?: string; to?: string } = {},
): Promise<TrialBalance> {
  const from = range.from ? assertIsoDate(range.from, "تاريخ البداية") : null;
  const to = range.to ? assertIsoDate(range.to, "تاريخ النهاية") : null;
  if (from && to && from > to) throw new DomainError("VALIDATION", "تاريخ البداية بعد تاريخ النهاية");

  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      account_id: string;
      code: string;
      name: string;
      account_type: AccountType;
      normal_side: NormalSide;
      opening: string;
      period_debit: string;
      period_credit: string;
    }>(
      `SELECT a.id AS account_id, a.code, a.name, a.account_type, a.normal_side,
              coalesce(sum(l.debit - l.credit) FILTER (WHERE $1::date IS NOT NULL AND e.entry_date < $1::date), 0)::text AS opening,
              coalesce(sum(l.debit)  FILTER (WHERE $1::date IS NULL OR e.entry_date >= $1::date), 0)::text AS period_debit,
              coalesce(sum(l.credit) FILTER (WHERE $1::date IS NULL OR e.entry_date >= $1::date), 0)::text AS period_credit
         FROM acc_journal_lines l
         JOIN acc_journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
         JOIN acc_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id
        WHERE $2::date IS NULL OR e.entry_date <= $2::date
        GROUP BY a.tenant_id, a.id
        ORDER BY a.path`,
      [from, to],
    );

    const side = (net: bigint) => (net >= parseMoney(0) ? { debit: net, credit: parseMoney(0) } : { debit: parseMoney(0), credit: -net });
    const parsed = rows.map((r) => {
      const opening = side(parseMoney(r.opening));
      const pd = parseMoney(r.period_debit);
      const pc = parseMoney(r.period_credit);
      const closing = side(parseMoney(r.opening) + pd - pc);
      return { r, opening, pd, pc, closing };
    });

    const total = (pick: (p: (typeof parsed)[number]) => bigint) => sumMoney(parsed.map(pick));
    const t = {
      openingDebit: total((p) => p.opening.debit),
      openingCredit: total((p) => p.opening.credit),
      periodDebit: total((p) => p.pd),
      periodCredit: total((p) => p.pc),
      closingDebit: total((p) => p.closing.debit),
      closingCredit: total((p) => p.closing.credit),
    };

    return {
      from,
      to,
      rows: parsed.map(({ r, opening, pd, pc, closing }) => ({
        accountId: r.account_id,
        code: r.code,
        name: r.name,
        type: r.account_type,
        normalSide: r.normal_side,
        openingDebit: formatMoney(opening.debit),
        openingCredit: formatMoney(opening.credit),
        periodDebit: formatMoney(pd),
        periodCredit: formatMoney(pc),
        closingDebit: formatMoney(closing.debit),
        closingCredit: formatMoney(closing.credit),
      })),
      totals: {
        openingDebit: formatMoney(t.openingDebit),
        openingCredit: formatMoney(t.openingCredit),
        periodDebit: formatMoney(t.periodDebit),
        periodCredit: formatMoney(t.periodCredit),
        closingDebit: formatMoney(t.closingDebit),
        closingCredit: formatMoney(t.closingCredit),
      },
      balanced: t.openingDebit === t.openingCredit && t.periodDebit === t.periodCredit && t.closingDebit === t.closingCredit,
    };
  });
}

export interface LedgerLine {
  entryId: string;
  number: number;
  date: string;
  source: EntrySource;
  reference: string | null;
  memo: string | null;
  accountCode: string;
  debit: string;
  credit: string;
  /** الرصيد الجاري بإشارة طبيعة الحساب (موجب = رصيد طبيعي). */
  balance: string;
}

export interface AccountLedger {
  account: Account;
  from: string | null;
  to: string | null;
  openingBalance: string;
  lines: LedgerLine[];
  totalDebit: string;
  totalCredit: string;
  closingBalance: string;
}

/** دفتر أستاذ حساب (أو حساب تجميعي بكل ما تحته، كمجموعة الصناديق) برصيد جارٍ. */
export async function accountLedger(
  db: Database,
  tenantId: string,
  accountId: string,
  range: { from?: string; to?: string } = {},
): Promise<AccountLedger> {
  assertUuid(accountId, "accountId");
  const from = range.from ? assertIsoDate(range.from, "تاريخ البداية") : null;
  const to = range.to ? assertIsoDate(range.to, "تاريخ النهاية") : null;
  if (from && to && from > to) throw new DomainError("VALIDATION", "تاريخ البداية بعد تاريخ النهاية");

  return withTenant(db, tenantId, async (tx) => {
    const account = await readAccount(tx, accountId);
    if (!account) throw new DomainError("NOT_FOUND", "الحساب غير موجود");
    const sign = account.normalSide === "debit" ? 1 : -1;
    const scope = `JOIN acc_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id
                    AND (a.path = $1 OR a.path LIKE $1 || '/%')`;

    const opening = await tx.query<{ net: string }>(
      `SELECT ($3::int * coalesce(sum(l.debit - l.credit), 0))::text AS net
         FROM acc_journal_lines l
         JOIN acc_journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
         ${scope}
        WHERE $2::date IS NOT NULL AND e.entry_date < $2::date`,
      [account.path, from, sign],
    );
    const openingNet = opening.rows[0]?.net ?? "0";

    const { rows } = await tx.query<{
      entry_id: string;
      number: string;
      entry_date: string;
      source_type: EntrySource;
      reference: string | null;
      memo: string | null;
      code: string;
      debit: string;
      credit: string;
      balance: string;
    }>(
      `SELECT e.id AS entry_id, e.number::text AS number, e.entry_date::text AS entry_date, e.source_type, e.reference,
              coalesce(l.memo, e.memo) AS memo, a.code, l.debit::text AS debit, l.credit::text AS credit,
              ($5::numeric + $4::int * sum(l.debit - l.credit) OVER (ORDER BY e.entry_date, e.number, l.line_no
                                                                     ROWS UNBOUNDED PRECEDING))::text AS balance
         FROM acc_journal_lines l
         JOIN acc_journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
         ${scope}
        WHERE ($2::date IS NULL OR e.entry_date >= $2::date) AND ($3::date IS NULL OR e.entry_date <= $3::date)
        ORDER BY e.entry_date, e.number, l.line_no`,
      [account.path, from, to, sign, openingNet],
    );

    const lines: LedgerLine[] = rows.map((r) => ({
      entryId: r.entry_id,
      number: Number(r.number),
      date: r.entry_date,
      source: r.source_type,
      reference: r.reference,
      memo: r.memo,
      accountCode: r.code,
      debit: r.debit,
      credit: r.credit,
      balance: formatMoney(parseMoney(r.balance)),
    }));
    const totalDebit = sumMoney(lines.map((l) => parseMoney(l.debit)));
    const totalCredit = sumMoney(lines.map((l) => parseMoney(l.credit)));
    const openingValue = parseMoney(openingNet);
    const closing = openingValue + BigInt(sign) * (totalDebit - totalCredit);
    return {
      account,
      from,
      to,
      openingBalance: formatMoney(openingValue),
      lines,
      totalDebit: formatMoney(totalDebit),
      totalCredit: formatMoney(totalCredit),
      closingBalance: formatMoney(closing),
    };
  });
}

export interface AccountingHealth {
  /** فروق بين جدول الأرصدة ومجموع الأسطر (يجب أن تكون صفراً). */
  balanceDiscrepancies: number;
  /** قيود غير متوازنة أو بأقل من سطرين (يجب أن تكون صفراً). */
  unbalancedEntries: number;
  ok: boolean;
}

export async function verifyAccounting(db: Database, tenantId: string): Promise<AccountingHealth> {
  return withTenant(db, tenantId, async (tx) => {
    const d = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM acc_ledger_discrepancies");
    const u = await tx.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM (
         SELECT e.id FROM acc_journal_entries e
           LEFT JOIN acc_journal_lines l ON l.tenant_id = e.tenant_id AND l.entry_id = e.id
          GROUP BY e.id, e.total
         HAVING count(l.id) < 2 OR coalesce(sum(l.debit), 0) <> coalesce(sum(l.credit), 0) OR coalesce(sum(l.debit), 0) <> e.total
       ) x`,
    );
    const balanceDiscrepancies = Number(d.rows[0]?.n ?? 0);
    const unbalancedEntries = Number(u.rows[0]?.n ?? 0);
    return { balanceDiscrepancies, unbalancedEntries, ok: balanceDiscrepancies === 0 && unbalancedEntries === 0 };
  });
}
