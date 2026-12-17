// القيود: الترحيل اليدوي والعكس عبر دوال قاعدة البيانات (التوازن، الفترة، الحسابات، الدور تُفرض هناك)،
// والقراءة تحت RLS. الدفتر للإلحاق فقط: لا يوجد في هذا الملف UPDATE ولا DELETE على القيود.
import { DomainError } from "../../db/errors";
import { assertUuid, withTenant } from "../../db/tenant-context";
import type { Database, SqlClient } from "../../db/types";
import { currencyDecimals, normalizeCurrency } from "../../accounting/currency";
import {
  convertToBase,
  exceedsDecimals,
  formatMoney,
  isPositive,
  isZero,
  parseDecimal,
  parseMoney,
  RATE_SCALE,
  sumMoney,
} from "../../accounting/money";
import type { EntrySource } from "../../accounting/types";
import { accountByKey } from "./accounts";
import { readSettings } from "./settings";
import { assertIsoDate, today, toDate } from "./shared";

export type Amount = string | number;

export interface JournalLineInput {
  accountId: string;
  /** بعملة القيد (الأساسية أو الأجنبية)؛ أحدهما فقط. */
  debit?: Amount;
  credit?: Amount;
  /** بُعد الفرع/المستودع (اختياري). */
  locationId?: string;
  memo?: string;
}

export interface ManualEntryInput {
  /** YYYY-MM-DD؛ الافتراضي اليوم المحلي للمتجر. */
  date?: string;
  memo: string;
  reference?: string;
  /** عملة أجنبية اختيارية؛ المبالغ عندها بهذه العملة وتُحوَّل بسعر الصرف. */
  currency?: string;
  exchangeRate?: Amount;
  lines: readonly JournalLineInput[];
  idempotencyKey?: string;
}

export interface JournalLine {
  lineNo: number;
  accountId: string;
  accountCode: string;
  accountName: string;
  /** بالعملة الأساسية. */
  debit: string;
  credit: string;
  /** بالعملة الأجنبية (موجب للمدين وسالب للدائن)، أو null. */
  amountCurrency: string | null;
  locationId: string | null;
  memo: string | null;
}

export interface JournalEntry {
  id: string;
  number: number;
  date: string;
  /** التاريخ الأصلي لقيد نظامي نُقل لأن فترته مقفلة. */
  originalDate: string | null;
  source: EntrySource;
  sourceId: string | null;
  reference: string | null;
  memo: string | null;
  /** null = العملة الأساسية. */
  currency: string | null;
  exchangeRate: string | null;
  total: string;
  reversesEntryId: string | null;
  reversedByEntryId: string | null;
  postedBy: string | null;
  postedAt: Date;
  lines: JournalLine[];
}

export type JournalEntrySummary = Omit<JournalEntry, "lines">;

interface EntryRow {
  id: string;
  number: string;
  entry_date: string;
  original_date: string | null;
  source_type: EntrySource;
  source_id: string | null;
  reference: string | null;
  memo: string | null;
  currency: string | null;
  exchange_rate: string | null;
  total: string;
  reverses_entry_id: string | null;
  reversed_by: string | null;
  posted_by: string | null;
  posted_at: Date | string;
}

const ENTRY_COLUMNS = `e.id, e.number::text AS number, e.entry_date::text AS entry_date, e.original_date::text AS original_date,
  e.source_type, e.source_id, e.reference, e.memo, e.currency, e.exchange_rate::text AS exchange_rate, e.total::text AS total,
  e.reverses_entry_id, e.posted_by, e.posted_at,
  (SELECT r.id FROM acc_journal_entries r WHERE r.tenant_id = e.tenant_id AND r.reverses_entry_id = e.id) AS reversed_by`;

function toSummary(r: EntryRow): JournalEntrySummary {
  return {
    id: r.id,
    number: Number(r.number),
    date: r.entry_date,
    originalDate: r.original_date,
    source: r.source_type,
    sourceId: r.source_id,
    reference: r.reference,
    memo: r.memo,
    currency: r.currency,
    exchangeRate: r.exchange_rate,
    total: r.total,
    reversesEntryId: r.reverses_entry_id,
    reversedByEntryId: r.reversed_by,
    postedBy: r.posted_by,
    postedAt: toDate(r.posted_at),
  };
}

export async function readEntry(tx: SqlClient, id: string): Promise<JournalEntry | null> {
  const { rows } = await tx.query<EntryRow>(`SELECT ${ENTRY_COLUMNS} FROM acc_journal_entries e WHERE e.id = $1`, [id]);
  if (!rows[0]) return null;
  const lines = await tx.query<{
    line_no: number;
    account_id: string;
    code: string;
    name: string;
    debit: string;
    credit: string;
    amount_currency: string | null;
    location_id: string | null;
    memo: string | null;
  }>(
    `SELECT l.line_no, l.account_id, a.code, a.name, l.debit::text AS debit, l.credit::text AS credit,
            l.amount_currency::text AS amount_currency, l.location_id, l.memo
       FROM acc_journal_lines l
       JOIN acc_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id
      WHERE l.entry_id = $1
      ORDER BY l.line_no`,
    [id],
  );
  return {
    ...toSummary(rows[0]),
    lines: lines.rows.map((l) => ({
      lineNo: Number(l.line_no),
      accountId: l.account_id,
      accountCode: l.code,
      accountName: l.name,
      debit: l.debit,
      credit: l.credit,
      amountCurrency: l.amount_currency,
      locationId: l.location_id,
      memo: l.memo,
    })),
  };
}

export async function getEntry(db: Database, tenantId: string, id: string): Promise<JournalEntry | null> {
  assertUuid(id, "entryId");
  return withTenant(db, tenantId, (tx) => readEntry(tx, id));
}

export async function listEntries(
  db: Database,
  tenantId: string,
  filter: { from?: string; to?: string; source?: EntrySource; sourceId?: string; limit?: number; offset?: number } = {},
): Promise<JournalEntrySummary[]> {
  const from = filter.from ? assertIsoDate(filter.from, "تاريخ البداية") : null;
  const to = filter.to ? assertIsoDate(filter.to, "تاريخ النهاية") : null;
  const limit = Math.min(Math.max(filter.limit ?? 100, 1), 500);
  const offset = Math.max(filter.offset ?? 0, 0);
  if (filter.sourceId !== undefined) assertUuid(filter.sourceId, "sourceId");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<EntryRow>(
      `SELECT ${ENTRY_COLUMNS} FROM acc_journal_entries e
        WHERE ($1::date IS NULL OR e.entry_date >= $1::date)
          AND ($2::date IS NULL OR e.entry_date <= $2::date)
          AND ($3::text IS NULL OR e.source_type = $3)
          AND ($6::uuid IS NULL OR e.source_id = $6::uuid)
        ORDER BY e.entry_date DESC, e.number DESC
        LIMIT $4 OFFSET $5`,
      [from, to, filter.source ?? null, limit, offset, filter.sourceId ?? null],
    );
    return rows.map(toSummary);
  });
}

interface PreparedLine {
  account_id: string;
  debit: string | null;
  credit: string | null;
  amount_currency: string | null;
  location_id: string | null;
  memo: string | null;
}

/**
 * يحوّل أسطر الإدخال (بعملة القيد) إلى أسطر قاعدة البيانات (بالعملة الأساسية + المبلغ الأجنبي).
 * في القيد الأجنبي قد يختلف المجموعان بالعملة الأساسية بسبب التقريب رغم توازنهما بالعملة الأجنبية؛
 * الفرق يذهب تلقائياً إلى حساب «فروقات صرف العملات».
 */
async function prepareLines(
  lines: readonly JournalLineInput[],
  baseDecimals: number,
  foreign: { currency: string; rate: string; decimals: number } | null,
  fxAccountId: () => Promise<string>,
): Promise<PreparedLine[]> {
  if (lines.length < 2) throw new DomainError("VALIDATION", "القيد يحتاج سطرين على الأقل");
  if (lines.length > 500) throw new DomainError("VALIDATION", "القيد يتجاوز 500 سطر");
  const entryDecimals = foreign?.decimals ?? baseDecimals;
  const zero = parseMoney(0);
  const parsed = lines.map((line, i) => {
    const n = i + 1;
    assertUuid(line.accountId, `السطر ${n}: الحساب`);
    if (line.locationId !== undefined) assertUuid(line.locationId, `السطر ${n}: الموقع`);
    const debit = line.debit === undefined || line.debit === "" ? zero : parseMoney(line.debit, `السطر ${n}: المدين`);
    const credit = line.credit === undefined || line.credit === "" ? zero : parseMoney(line.credit, `السطر ${n}: الدائن`);
    if (debit < zero || credit < zero || isPositive(debit) === isPositive(credit)) {
      throw new DomainError("VALIDATION", `السطر ${n}: أدخل مبلغاً موجباً في المدين أو في الدائن (أحدهما فقط)`);
    }
    const amount = isPositive(debit) ? debit : credit;
    if (exceedsDecimals(amount, entryDecimals)) {
      throw new DomainError("VALIDATION", `السطر ${n}: المبلغ يتجاوز ${entryDecimals} خانات عشرية`);
    }
    return { line, isDebit: isPositive(debit), amount };
  });

  const debits = sumMoney(parsed.filter((p) => p.isDebit).map((p) => p.amount));
  const credits = sumMoney(parsed.filter((p) => !p.isDebit).map((p) => p.amount));
  if (debits !== credits) {
    throw new DomainError(
      "VALIDATION",
      `القيد غير متوازن: المدين ${formatMoney(debits, entryDecimals)} والدائن ${formatMoney(credits, entryDecimals)}`,
    );
  }

  const prepared = parsed.map(({ line, isDebit, amount }): PreparedLine & { base: bigint; isDebit: boolean } => {
    const base = foreign ? convertToBase(amount, foreign.rate, baseDecimals) : amount;
    if (foreign && isZero(base)) {
      throw new DomainError("VALIDATION", "مبلغ صغير جداً يصبح صفراً بعد التحويل إلى العملة الأساسية");
    }
    const baseText = formatMoney(base);
    return {
      account_id: line.accountId,
      debit: isDebit ? baseText : null,
      credit: isDebit ? null : baseText,
      amount_currency: foreign ? formatMoney(isDebit ? amount : -amount) : null,
      location_id: line.locationId ?? null,
      memo: line.memo?.trim() || null,
      base,
      isDebit,
    };
  });
  const strip = (p: PreparedLine & { base: bigint; isDebit: boolean }): PreparedLine => ({
    account_id: p.account_id,
    debit: p.debit,
    credit: p.credit,
    amount_currency: p.amount_currency,
    location_id: p.location_id,
    memo: p.memo,
  });

  if (!foreign) return prepared.map(strip);
  const diff =
    sumMoney(prepared.filter((p) => p.isDebit).map((p) => p.base)) - sumMoney(prepared.filter((p) => !p.isDebit).map((p) => p.base));
  if (isZero(diff)) return prepared.map(strip);
  return [
    ...prepared.map(strip),
    {
      account_id: await fxAccountId(),
      debit: diff < zero ? formatMoney(-diff) : null,
      credit: diff > zero ? formatMoney(diff) : null,
      amount_currency: null,
      location_id: null,
      memo: "فرق تقريب تحويل العملة",
    },
  ];
}

/** قيد يدوي متوازن (مدير فأعلى — يُفرض في قاعدة البيانات). */
export async function postManualEntry(db: Database, tenantId: string, input: ManualEntryInput): Promise<JournalEntry> {
  const memo = input.memo.trim();
  if (memo.length === 0) throw new DomainError("VALIDATION", "اكتب بيان القيد");
  if (memo.length > 500) throw new DomainError("VALIDATION", "البيان يتجاوز 500 حرف");
  const reference = input.reference?.trim() || null;
  if (reference && reference.length > 100) throw new DomainError("VALIDATION", "المرجع يتجاوز 100 حرف");
  const requested = input.date ? assertIsoDate(input.date) : null;

  return withTenant(db, tenantId, async (tx) => {
    const settings = await readSettings(tx);
    const date = requested ?? today(settings.timezone);
    let foreign: { currency: string; rate: string; decimals: number } | null = null;
    if (input.currency !== undefined && input.currency !== "") {
      const currency = normalizeCurrency(input.currency);
      if (!currency) throw new DomainError("VALIDATION", "رمز العملة غير صالح");
      if (currency !== settings.baseCurrency) {
        if (input.exchangeRate === undefined || input.exchangeRate === "") {
          throw new DomainError("VALIDATION", `أدخل سعر صرف ${currency}`);
        }
        const rate = normalizeRate(input.exchangeRate);
        foreign = { currency, rate, decimals: currencyDecimals(currency) };
      }
    }
    const lines = await prepareLines(input.lines, settings.decimals, foreign, async () => (await accountByKey(tx, "fx_difference")).id);
    const { rows } = await tx.query<{ id: string }>(
      "SELECT app.acc_post_manual_entry($1::date, $2, $3, $4, $5::numeric, $6::jsonb, $7) AS id",
      [date, memo, reference, foreign?.currency ?? null, foreign?.rate ?? null, JSON.stringify(lines), input.idempotencyKey ?? null],
    );
    const entry = rows[0] ? await readEntry(tx, rows[0].id) : null;
    if (!entry) throw new DomainError("NOT_FOUND", "تعذر ترحيل القيد");
    return entry;
  });
}

/** سعر الصرف نصاً موجباً بحد أقصى 10 خانات عشرية. */
function normalizeRate(rate: Amount): string {
  const scaled = parseDecimal(rate, RATE_SCALE, "سعر الصرف");
  if (scaled <= parseDecimal(0, RATE_SCALE)) throw new DomainError("VALIDATION", "سعر الصرف يجب أن يكون موجباً");
  return typeof rate === "number" ? String(rate) : rate.trim();
}

/** قيد عكسي مطابق لقيد يدوي (مدير فأعلى)، مرة واحدة. الافتراضي: اليوم أو تاريخ القيد الأصلي أيهما أحدث. */
export async function reverseEntry(
  db: Database,
  tenantId: string,
  entryId: string,
  options: { date?: string; reason?: string } = {},
): Promise<JournalEntry> {
  assertUuid(entryId, "entryId");
  const date = options.date ? assertIsoDate(options.date) : null;
  return withTenant(db, tenantId, async (tx) => {
    let effective = date;
    if (!effective) {
      const now = today((await readSettings(tx)).timezone);
      const { rows } = await tx.query<{ entry_date: string }>("SELECT entry_date::text AS entry_date FROM acc_journal_entries WHERE id = $1", [entryId]);
      const original = rows[0]?.entry_date;
      effective = original && original > now ? original : now;
    }
    const { rows } = await tx.query<{ id: string }>("SELECT app.acc_reverse_entry($1, $2::date, $3) AS id", [
      entryId,
      effective,
      options.reason?.trim() || null,
    ]);
    const entry = rows[0] ? await readEntry(tx, rows[0].id) : null;
    if (!entry) throw new DomainError("NOT_FOUND", "تعذر ترحيل القيد العكسي");
    return entry;
  });
}
