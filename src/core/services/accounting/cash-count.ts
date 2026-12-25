// جرد الصندوق آخر اليوم: يعدّ صاحب المحل ما في الدرج، والفرق عن الدفتر يُقيَّد بسند واحد
// (زيادة ← إيرادات أخرى، عجز ← مصاريف عامة)، فيطابق الدفتر الدرج كل ليلة. بلا فرق: لا قيد.
import { formatMoney, parseMoney } from "../../accounting/money";
import type { Database } from "../../db/types";
import { DomainError } from "../../db/errors";
import { listAccounts } from "./accounts";
import { postVoucher, type Voucher } from "./documents";
import { latestRates, listCashAccounts } from "./treasury";

export interface CashCountInput {
  cashAccountId: string;
  /** المعدود فعلاً بعملة الصندوق. */
  counted: string;
  /** رصيد الدفتر الذي ظهر لمن عدّ: إن تغيّر أثناء العد (بيع جديد) يُرفض الجرد بدل قيد فرق وهمي. */
  expected?: string;
  date?: string;
  idempotencyKey?: string;
}

export interface CashCountResult {
  name: string;
  currency: string | null;
  book: string;
  counted: string;
  /** موجب = زيادة في الدرج، سالب = عجز. */
  difference: string;
  voucher: Voucher | null;
}

export async function countCash(db: Database, tenantId: string, input: CashCountInput): Promise<CashCountResult> {
  const box = (await listCashAccounts(db, tenantId)).find((b) => b.accountId === input.cashAccountId && b.isActive);
  if (!box) throw new DomainError("NOT_FOUND", "الصندوق غير موجود أو موقوف");
  const counted = parseMoney(input.counted, "المبلغ المعدود");
  if (counted < BigInt(0)) throw new DomainError("VALIDATION", "المبلغ المعدود لا يكون سالباً");
  const book = parseMoney(box.foreignBalance ?? box.baseBalance);
  if (input.expected !== undefined && input.expected !== "" && parseMoney(input.expected) !== book) {
    throw new DomainError("VALIDATION", "تغيّر رصيد الصندوق أثناء العدّ (حركة جديدة). راجع الرصيد وأعد الجرد");
  }
  const diff = counted - book;
  const result = { name: box.name, currency: box.currency, book: formatMoney(book), counted: formatMoney(counted), difference: formatMoney(diff) };
  if (diff === BigInt(0)) return { ...result, voucher: null };

  const over = diff > BigInt(0);
  const counter = (await listAccounts(db, tenantId)).find((a) => a.systemKey === (over ? "other_income" : "general_expense"));
  if (!counter) throw new DomainError("NOT_FOUND", "حساب فروقات الصندوق غير موجود");
  const rate = box.currency ? ((await latestRates(db, tenantId))[box.currency] ?? box.bookRate) : null;
  if (box.currency && !rate) throw new DomainError("VALIDATION", `أدخل سعر ${box.currency} اليوم أولاً`);
  const voucher = await postVoucher(db, tenantId, {
    kind: over ? "receipt" : "payment",
    counterAccountId: counter.id,
    cashAccountId: box.accountId,
    amount: formatMoney(over ? diff : -diff),
    exchangeRate: rate ?? undefined,
    date: input.date,
    memo: `${over ? "زيادة" : "عجز"} جرد الصندوق: عُدَّ ${formatMoney(counted, 2)} والدفتر ${formatMoney(book, 2)}`,
    idempotencyKey: input.idempotencyKey,
  });
  return { ...result, voucher };
}
