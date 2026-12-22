// أدوات مشتركة لخدمات المحاسبة: التواريخ (نصوص YYYY-MM-DD بلا تحويل منطقة زمنية) وإشارة الأرصدة.
import { DomainError } from "../../db/errors";
import { assertUuid } from "../../db/tenant-context";
import { formatMoney, MONEY_SCALE, parseDecimal, parseMoney, RATE_SCALE } from "../../accounting/money";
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

export type Amount = string | number;

/** معرّف اختياري: فارغ = null، وإلا يجب أن يكون UUID. */
export function optionalUuid(v: string | null | undefined, label: string): string | null {
  if (v === undefined || v === null || v === "") return null;
  assertUuid(v, label);
  return v;
}

/** مبلغ اختياري بنص عشري (حتى 4 خانات) — الحدود الدقيقة لعملة المتجر تُفرض في قاعدة البيانات. */
export function moneyText(v: Amount | null | undefined, label: string): string | null {
  if (v === undefined || v === null || v === "") return null;
  parseDecimal(v, MONEY_SCALE, label);
  return typeof v === "number" ? String(v) : v.trim();
}

/** مبلغ موجب إلزامي. */
export function positiveMoney(v: Amount | null | undefined, label: string): string {
  const text = moneyText(v, label);
  if (text === null || parseDecimal(text, MONEY_SCALE, label) <= BigInt(0)) {
    throw new DomainError("VALIDATION", `${label} يجب أن يكون موجباً`);
  }
  return text;
}

/** سعر صرف موجب (حتى 10 خانات عشرية). */
export function rateText(v: Amount | null | undefined, label = "سعر الصرف"): string {
  const raw = v === undefined || v === null ? "" : String(v).trim();
  if (!/^\d{1,10}(\.\d{1,10})?$/.test(raw) || parseDecimal(raw, RATE_SCALE, label) <= BigInt(0)) {
    throw new DomainError("VALIDATION", `${label} رقم موجب (حتى 10 خانات عشرية)`);
  }
  return raw;
}

export function optionalDate(v: string | null | undefined, label?: string): string | null {
  return v ? assertIsoDate(v, label) : null;
}

export function optionalText(v: string | null | undefined, max: number, label: string): string | null {
  const t = v?.trim();
  if (!t) return null;
  if (t.length > max) throw new DomainError("VALIDATION", `${label} يتجاوز ${max} حرفاً`);
  return t;
}
