// أدوات مشتركة لخدمات المحاسبة: التواريخ (نصوص YYYY-MM-DD بلا تحويل منطقة زمنية) وإشارة الأرصدة.
import { DomainError } from "../../db/errors";
import { formatMoney, parseMoney } from "../../accounting/money";
import type { NormalSide } from "../../accounting/types";
import { zonedDay } from "../../time";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** يتحقق من تاريخ حقيقي "YYYY-MM-DD" ويعيده كما هو. */
export function assertIsoDate(value: string, label = "التاريخ"): string {
  const m = ISO_DATE_RE.exec(value);
  if (m) {
    const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
    if (d.getUTCFullYear() === +m[1]! && d.getUTCMonth() === +m[2]! - 1 && d.getUTCDate() === +m[3]!) return value;
  }
  throw new DomainError("VALIDATION", `${label} غير صالح (الصيغة YYYY-MM-DD)`);
}

/** "2026-11" أو "2026-11-20" → "2026-11-01". */
export function toMonthStart(value: string): string {
  const v = /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : value;
  assertIsoDate(v, "الشهر");
  return `${v.slice(0, 7)}-01`;
}

/** اليوم المحلي للمتجر (منطقته في إعدادات المحاسبة، وإلا APP_TIMEZONE)، لا يوم الخادم. */
export function today(timezone?: string): string {
  return zonedDay(new Date(), timezone);
}

/** الرصيد بإشارة طبيعة الحساب: موجب = رصيد طبيعي (مدين لحساب مدين، دائن لحساب دائن). */
export function signedBalance(side: NormalSide, debit: string, credit: string, decimals = 4): string {
  const d = parseMoney(debit);
  const c = parseMoney(credit);
  return formatMoney(side === "debit" ? d - c : c - d, decimals);
}

/** يقبل Date أو نصاً من قاعدة البيانات. */
export function toDate(v: Date | string): Date {
  return v instanceof Date ? v : new Date(v);
}
