// التحقق من عمود JSONB (attributes) وفق قالب حقول القطاع.
// يُستخدم نفسه في الواجهة (فوري) وفي طبقة الخدمة (قبل الكتابة) — مصدر حقيقة واحد.
import { fieldText, numberText } from "../../lib/numbers";
import type { AttributeValue, Attributes, FieldDef, FieldLevel, SectorPreset } from "./types";

export interface AttributeIssue {
  readonly key: string;
  readonly message: string;
}

export type ValidationResult = { ok: true; value: Attributes } | { ok: false; issues: readonly AttributeIssue[] };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function checkRange(field: FieldDef, n: number): string | null {
  if (field.min !== undefined && n < field.min) return `يجب ألا تقل عن ${field.min}`;
  if (field.max !== undefined && n > field.max) return `يجب ألا تزيد عن ${field.max}`;
  return null;
}

/** يعيد القيمة المطبّعة أو رسالة خطأ. القيم الفارغة تُعامل كغير موجودة. */
export function coerceField(field: FieldDef, raw: unknown): { value?: AttributeValue; error?: string } {
  switch (field.type) {
    case "text": {
      if (typeof raw !== "string") return { error: "يجب أن تكون نصاً" };
      const s = fieldText(raw);
      if (field.maxLength !== undefined && s.length > field.maxLength) {
        return { error: `الحد الأقصى ${field.maxLength} حرفاً` };
      }
      return { value: s };
    }
    case "number":
    case "integer": {
      const n = typeof raw === "string" && raw.trim() !== "" ? Number(numberText(raw)) : raw;
      if (typeof n !== "number" || !Number.isFinite(n)) return { error: "يجب أن تكون رقماً" };
      if (field.type === "integer" && !Number.isInteger(n)) return { error: "يجب أن تكون عدداً صحيحاً" };
      const rangeError = checkRange(field, n);
      return rangeError ? { error: rangeError } : { value: n };
    }
    case "boolean":
      if (typeof raw !== "boolean") return { error: "يجب أن تكون نعم/لا" };
      return { value: raw };
    case "date": {
      if (typeof raw !== "string" || !DATE_RE.test(raw) || Number.isNaN(Date.parse(raw))) {
        return { error: "تاريخ غير صالح (YYYY-MM-DD)" };
      }
      return { value: raw };
    }
    case "enum": {
      if (typeof raw !== "string" || !field.options?.some((o) => o.value === raw)) {
        return { error: "قيمة غير مسموحة" };
      }
      return { value: raw };
    }
    case "dimensions": {
      if (!isRecord(raw)) return { error: "يجب إدخال الطول والعرض والارتفاع" };
      const dims: Record<"length" | "width" | "height", number> = { length: 0, width: 0, height: 0 };
      for (const axis of ["length", "width", "height"] as const) {
        const v = typeof raw[axis] === "string" ? Number(numberText(raw[axis])) : raw[axis];
        if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return { error: "الأبعاد يجب أن تكون أرقاماً موجبة" };
        dims[axis] = v;
      }
      const extra = Object.keys(raw).filter((k) => !(k in dims));
      if (extra.length > 0) return { error: "مفاتيح أبعاد غير معروفة" };
      return { value: dims };
    }
  }
}

export function isEmptyValue(raw: unknown): boolean {
  return raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "");
}

/**
 * يتحقق من خصائص مستوى (قالب/نسخة) لقطاع معيّن:
 * - يرفض أي مفتاح غير معرّف أو تابع لميزة معطّلة (الحقول المخفية لا تُخزَّن).
 * - يفرض الحقول الإلزامية والأنواع والمدى.
 */
export function validateAttributes(preset: SectorPreset, level: FieldLevel, input: unknown): ValidationResult {
  if (input === undefined || input === null) input = {};
  if (!isRecord(input)) return { ok: false, issues: [{ key: "*", message: "الخصائص يجب أن تكون كائناً" }] };

  const fields = preset.fields.filter((f) => f.level === level);
  const issues: AttributeIssue[] = [];
  const value: Record<string, AttributeValue> = {};

  for (const key of Object.keys(input)) {
    const field = fields.find((f) => f.key === key);
    if (!field) {
      issues.push({ key, message: `حقل غير معروف في قطاع ${preset.nameAr}` });
    } else if (field.feature && !preset.features[field.feature] && !isEmptyValue(input[key])) {
      issues.push({ key, message: `الحقل "${field.label}" غير مفعّل في هذا القطاع` });
    }
  }

  for (const field of fields) {
    if (field.feature && !preset.features[field.feature]) continue;
    const raw = input[field.key];
    if (isEmptyValue(raw)) {
      if (field.required) issues.push({ key: field.key, message: `"${field.label}" إلزامي` });
      continue;
    }
    const { value: v, error } = coerceField(field, raw);
    if (error) issues.push({ key: field.key, message: `"${field.label}": ${error}` });
    else if (v !== undefined) value[field.key] = v;
  }

  return issues.length > 0 ? { ok: false, issues } : { ok: true, value };
}
