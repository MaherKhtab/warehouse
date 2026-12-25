// قواعد الخانة المخصصة (مالك المنصة): حدود القيمة وصيغتها، وشرط ظهور الخانة. وحدة نقية تستخدمها
// الواجهة (إظهار وإخفاء وتنبيه فوري) والخادم (الفرض قبل الكتابة) — القاعدة نفسها في المكانين.
import type { CustomFieldType } from "./customization";
import { normalizeArabic } from "../lib/voice/interpret";

export type FieldFormat = "digits" | "phone" | "email" | "latin";
export const FIELD_FORMAT_LABELS: Readonly<Record<FieldFormat, string>> = {
  digits: "أرقام فقط",
  phone: "رقم هاتف",
  email: "بريد إلكتروني",
  latin: "حروف إنجليزية وأرقام",
};
const FORMATS: Readonly<Record<FieldFormat, RegExp>> = {
  digits: /^\d+$/,
  phone: /^\+?\d[\d\s-]{6,16}\d$/,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  latin: /^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/,
};

/** تظهر الخانة فقط حين تساوي خانة أخرى في النموذج نفسه إحدى هذه القيم. */
export interface FieldCondition {
  /** core:category | attr:season | cf:fragile */
  readonly field: string;
  readonly in: readonly string[];
}

export interface FieldRules {
  /** للأرقام: أصغر وأكبر قيمة. للنص: أقل وأكثر عدد أحرف. */
  readonly min?: number;
  readonly max?: number;
  /** للتاريخ: لا قبل ولا بعد (YYYY-MM-DD). */
  readonly from?: string;
  readonly to?: string;
  readonly format?: FieldFormat;
  readonly when?: FieldCondition;
}

/** «حرف واحد»، «حرفان»، «5 أحرف»، «17 حرفاً». */
const letters = (n: number) => (n === 1 ? "حرف واحد" : n === 2 ? "حرفان" : `${n} ${n % 100 >= 3 && n % 100 <= 10 ? "أحرف" : "حرفاً"}`);

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (v: unknown): v is string => typeof v === "string" && DATE.test(v) && !Number.isNaN(Date.parse(v));
export const hasRules = (r: FieldRules | undefined): r is FieldRules => r !== undefined && Object.keys(r).length > 0;

/** يقرأ القواعد من النموذج أو قاعدة البيانات: ما لا يناسب نوع الخانة أو كان تالفاً يُسقط ويُذكر. */
export function parseRules(raw: unknown, type: CustomFieldType): { rules: FieldRules | undefined; errors: string[] } {
  const o = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const errors: string[] = [];
  const out: { -readonly [K in keyof FieldRules]: FieldRules[K] } = {};
  const numeric = type === "number" || type === "integer";
  if (numeric || type === "text") {
    for (const k of ["min", "max"] as const) {
      const v = o[k];
      if (v === undefined || v === null || v === "") continue;
      const n = Number(v);
      if (!Number.isFinite(n) || (!numeric && (!Number.isInteger(n) || n < 1 || n > 500))) errors.push(numeric ? "الحد يجب أن يكون رقماً" : "عدد الأحرف بين 1 و500");
      else out[k] = n;
    }
    if (out.min !== undefined && out.max !== undefined && out.min > out.max) errors.push("الحد الأدنى أكبر من الأعلى");
  }
  if (type === "date") {
    for (const k of ["from", "to"] as const) {
      const v = o[k];
      if (v === undefined || v === null || v === "") continue;
      if (isDate(v)) out[k] = v;
      else errors.push("تاريخ غير صالح");
    }
    if (out.from && out.to && out.from > out.to) errors.push("تاريخ البداية بعد النهاية");
  }
  if (type === "text" && o.format) {
    if (typeof o.format === "string" && o.format in FORMATS) out.format = o.format as FieldFormat;
    else errors.push("صيغة غير معروفة");
  }
  if (typeof o.when === "object" && o.when !== null) {
    const w = o.when as Record<string, unknown>;
    const values = [...new Set((Array.isArray(w.in) ? w.in : []).filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean))].slice(0, 50);
    if (typeof w.field === "string" && /^(?:core|attr|cf):[a-z][a-z0-9_]*$/.test(w.field) && values.length > 0) out.when = { field: w.field, in: values };
    else if (w.field) errors.push("اختر قيمة واحدة على الأقل لشرط الظهور");
  }
  return { rules: Object.keys(out).length > 0 ? out : undefined, errors };
}

/** مخالفة القيمة لحدودها أو صيغتها (بعد التحقق من نوعها)، أو null. */
export function ruleError(type: CustomFieldType, rules: FieldRules | undefined, value: string | number | boolean): string | null {
  if (!rules) return null;
  if (typeof value === "number") {
    if (rules.min !== undefined && value < rules.min) return `أقل قيمة ${rules.min}`;
    if (rules.max !== undefined && value > rules.max) return `أكبر قيمة ${rules.max}`;
    return null;
  }
  if (typeof value !== "string") return null;
  if (type === "date") {
    if (rules.from && value < rules.from) return `لا يسبق ${rules.from}`;
    if (rules.to && value > rules.to) return `لا يتجاوز ${rules.to}`;
    return null;
  }
  if (type === "text") {
    if (rules.min !== undefined && value.length < rules.min) return `${letters(rules.min)} على الأقل`;
    if (rules.max !== undefined && value.length > rules.max) return `${letters(rules.max)} على الأكثر`;
    if (rules.format && !FORMATS[rules.format].test(value)) return `المطلوب ${FIELD_FORMAT_LABELS[rules.format]}`;
  }
  return null;
}

const same = (v: unknown) => normalizeArabic(String(v)).trim().toLowerCase();

/** هل تظهر الخانة؟ values: قيم خانات السجل بمعرّفاتها. نعم/لا غير المؤشّرة = «لا». */
export function isShown(rules: FieldRules | undefined, values: Readonly<Record<string, unknown>>): boolean {
  const w = rules?.when;
  if (!w) return true;
  const raw = values[w.field];
  const v = raw === undefined || raw === null || raw === "" ? "false" : same(raw);
  return w.in.some((x) => same(x) === v);
}

/** القواعد بعبارة عربية قصيرة (للسجل والبطاقات). labelOf: اسم الخانة المشروطة. */
export function describeRules(type: CustomFieldType, r: FieldRules | undefined, labelOf: (id: string) => string): string {
  if (!r) return "بلا قواعد";
  const n = (v: number) => (type === "text" ? letters(v) : String(v));
  return [
    r.min !== undefined && r.max !== undefined ? `بين ${r.min} و${n(r.max)}` : r.min !== undefined ? `${n(r.min)} على الأقل` : r.max !== undefined ? `${n(r.max)} على الأكثر` : "",
    r.from ? `من ${r.from}` : "",
    r.to ? `حتى ${r.to}` : "",
    r.format ? FIELD_FORMAT_LABELS[r.format] : "",
    r.when ? `تظهر فقط إذا «${labelOf(r.when.field)}» = ${r.when.in.map((v) => (v === "true" ? "نعم" : v === "false" ? "لا" : v)).join(" أو ")}` : "",
  ].filter(Boolean).join("، ");
}
