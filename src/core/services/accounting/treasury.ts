// الخزينة: الصناديق والبنوك بكل العملات، التحويل والصرافة بينها، وإعادة تقييم العملات الأجنبية بسعر اليوم.
// الصندوق الأجنبي يحمل رصيدين: بعملته (مجموع amount_currency) وبالعملة الأساسية (المدين − الدائن).
import { DomainError } from "../../db/errors";
import { withTenant } from "../../db/tenant-context";
import type { Database } from "../../db/types";
import { normalizeCurrency } from "../../accounting/currency";
import { formatMoney, parseMoney } from "../../accounting/money";
import type { CashKind } from "../../accounting/types";
import { readAccount, type Account } from "./accounts";
import { readEntry, type JournalEntry } from "./journal";
import { assertIsoDate, optionalUuid, optionalText, positiveMoney, rateText, toDate, type Amount } from "./shared";

export interface CashAccountBalance {
  accountId: string;
  code: string;
  name: string;
  kind: CashKind;
  /** null = العملة الأساسية. */
  currency: string | null;
  isActive: boolean;
  /** الرصيد بعملة الصندوق (للأجنبي)، أو null. */
  foreignBalance: string | null;
  /** القيمة الدفترية بالعملة الأساسية. */
  baseBalance: string;
  /** القيمة الدفترية ÷ الرصيد الأجنبي (متوسط سعر الشراء الفعلي). */
  bookRate: string | null;
}

/** كل الصناديق والبنوك وأرصدتها حتى تاريخ (اختياري). */
export async function listCashAccounts(db: Database, tenantId: string, asOf?: string): Promise<CashAccountBalance[]> {
  const at = asOf ? assertIsoDate(asOf) : null;
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; code: string; name: string; cash_kind: CashKind; currency: string | null; is_active: boolean;
      foreign_balance: string; base_balance: string;
    }>(
      `SELECT a.id, a.code, a.name, a.cash_kind, a.currency, a.is_active,
              b.foreign_balance::text AS foreign_balance, b.base_balance::text AS base_balance
         FROM acc_accounts a, LATERAL app.acc_cash_balances(a.id, $1::date) b
        WHERE a.cash_kind IS NOT NULL
        ORDER BY a.path`,
      [at],
    );
    return rows.map((r) => {
      const fb = parseMoney(r.foreign_balance);
      const bb = parseMoney(r.base_balance);
      return {
        accountId: r.id,
        code: r.code,
        name: r.name,
        kind: r.cash_kind,
        currency: r.currency,
        isActive: r.is_active,
        foreignBalance: r.currency ? formatMoney(fb) : null,
        baseBalance: formatMoney(bb),
        bookRate: r.currency && fb !== BigInt(0) ? rateFrom(bb, fb) : null,
      };
    });
  });
}

/** نسبة مبلغين بمقياس 4 إلى سعر بست خانات (للعرض فقط). */
function rateFrom(base: bigint, foreign: bigint): string {
  const scaled = (base * BigInt(1_000_000)) / foreign;
  const neg = scaled < BigInt(0);
  const abs = neg ? -scaled : scaled;
  const units = abs / BigInt(1_000_000);
  const frac = (abs % BigInt(1_000_000)).toString().padStart(6, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${units}${frac ? `.${frac}` : ""}`;
}

export interface CreateCashAccountInput {
  name: string;
  kind: CashKind;
  /** فارغ = العملة الأساسية؛ وإلا رمز ISO مثل USD. */
  currency?: string;
}

/** صندوق أو بنك جديد (المالك) برمز تلقائي تحت «الصندوق والنقدية» أو «البنوك». */
export async function createCashAccount(db: Database, tenantId: string, input: CreateCashAccountInput): Promise<Account> {
  const name = input.name?.trim();
  if (!name || name.length > 120) throw new DomainError("VALIDATION", "اسم الصندوق بين 1 و120 حرفاً");
  if (input.kind !== "cash" && input.kind !== "bank") throw new DomainError("VALIDATION", "النوع: صندوق أو بنك");
  let currency: string | null = null;
  if (input.currency && input.currency.trim()) {
    currency = normalizeCurrency(input.currency);
    if (!currency) throw new DomainError("VALIDATION", "رمز العملة غير صالح (ثلاثة أحرف لاتينية مثل USD)");
  }
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>("SELECT app.acc_create_cash_account($1, $2, $3) AS id", [name, input.kind, currency]);
    const account = await readAccount(tx, rows[0]!.id);
    if (!account) throw new DomainError("NOT_FOUND", "تعذر إنشاء الصندوق");
    return account;
  });
}

export interface CashTransferInput {
  date?: string;
  fromAccountId: string;
  toAccountId: string;
  /** بعملة الصندوق المرسل. */
  fromAmount: Amount;
  /** بعملة الصندوق المستقبل (للصرافة بين عملتين؛ يساوي المرسل لنفس العملة). */
  toAmount?: Amount;
  reference?: string;
  memo?: string;
}

/** تحويل بين الصناديق والبنوك، أو صرافة بين العملة الأساسية وعملة أجنبية. يعيد القيد. */
export async function postCashTransfer(db: Database, tenantId: string, input: CashTransferInput): Promise<JournalEntry> {
  const doc = {
    date: input.date ? assertIsoDate(input.date) : null,
    from_account_id: optionalUuid(input.fromAccountId, "الصندوق المرسل"),
    to_account_id: optionalUuid(input.toAccountId, "الصندوق المستقبل"),
    from_amount: positiveMoney(input.fromAmount, "المبلغ المرسل"),
    to_amount: input.toAmount === undefined || input.toAmount === "" ? null : positiveMoney(input.toAmount, "المبلغ المستلم"),
    reference: optionalText(input.reference, 100, "المرجع"),
    memo: optionalText(input.memo, 300, "البيان"),
  };
  if (!doc.from_account_id || !doc.to_account_id) throw new DomainError("VALIDATION", "اختر الصندوقين");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>("SELECT app.acc_post_cash_transfer($1::jsonb) AS id", [JSON.stringify(doc)]);
    return (await readEntry(tx, rows[0]!.id))!;
  });
}

export interface RevaluationResult {
  currency: string;
  rate: string;
  date: string;
  /** null = القيم مطابقة للسعر، لا قيد. */
  entry: JournalEntry | null;
}

/** إعادة تقييم كل صناديق عملة أجنبية بسعر اليوم؛ الفرق إلى «فروقات صرف العملات». */
export async function revalueCurrency(
  db: Database,
  tenantId: string,
  input: { currency: string; rate: Amount; date?: string },
): Promise<RevaluationResult> {
  const currency = normalizeCurrency(input.currency);
  if (!currency) throw new DomainError("VALIDATION", "رمز العملة غير صالح");
  const rate = rateText(input.rate);
  const date = input.date ? assertIsoDate(input.date) : null;
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string | null; d: string }>(
      "SELECT app.acc_revalue_currency($1, $2::numeric, $3::date) AS id, coalesce($3::date, app.acc_local_date(now()))::text AS d",
      [currency, rate, date],
    );
    const id = rows[0]?.id ?? null;
    return { currency, rate, date: rows[0]!.d, entry: id ? await readEntry(tx, id) : null };
  });
}

export interface RevaluationRecord {
  currency: string;
  rate: string;
  date: string;
  entryId: string | null;
  postedAt: Date;
}

/** آخر أسعار إعادة التقييم (لكل عملة الأحدث أولاً). */
export async function listRevaluations(db: Database, tenantId: string, limit = 20): Promise<RevaluationRecord[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ currency: string; rate: string; revalued_on: string; entry_id: string | null; posted_at: Date | string }>(
      `SELECT currency, trim_scale(rate)::text AS rate, revalued_on::text AS revalued_on, entry_id, posted_at
         FROM acc_revaluations ORDER BY posted_at DESC LIMIT $1`,
      [Math.min(Math.max(limit, 1), 200)],
    );
    return rows.map((r) => ({ currency: r.currency, rate: r.rate, date: r.revalued_on, entryId: r.entry_id, postedAt: toDate(r.posted_at) }));
  });
}

/** آخر سعر مستخدم لكل عملة (لاقتراح السعر في النماذج والحاسبة). */
export async function latestRates(db: Database, tenantId: string): Promise<Record<string, string>> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ currency: string; rate: string }>(
      `SELECT DISTINCT ON (currency) currency, trim_scale(rate)::text AS rate FROM (
         SELECT currency, rate, posted_at FROM acc_revaluations
         UNION ALL
         SELECT currency, rate, set_at FROM fx_rates -- سعر صرف التسعير (0040)
         UNION ALL
         SELECT currency, exchange_rate, posted_at FROM acc_vouchers WHERE currency IS NOT NULL
         UNION ALL
         SELECT currency, exchange_rate, posted_at FROM acc_journal_entries WHERE currency IS NOT NULL
       ) x ORDER BY currency, posted_at DESC`,
    );
    return Object.fromEntries(rows.map((r) => [r.currency, r.rate]));
  });
}
