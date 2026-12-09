// الخطط — بنية تحتية للفوترة لاحقاً. إصدار المستودعات الحالي: التجريبية مفتوحة بالكامل بلا أقفال
// (أُزيلت قيود قاعدة البيانات في 0011). تغيير الخطة لمالك الجداول فقط (المسار الإداري).

export type Plan = "trial" | "pro";

export const PLAN_LABELS: Readonly<Record<Plan, string>> = {
  trial: "تجريبي — كل الميزات مفتوحة",
  pro: "Pro",
};

export function isPlan(v: unknown): v is Plan {
  return v === "trial" || v === "pro";
}

/** حدود تشغيلية (لا تجارية): أقصى عدد ملصقات في دفعة طباعة واحدة حفاظاً على المتصفح. */
export const LIMITS: Readonly<Record<Plan, { labelsPerPrint: number }>> = {
  trial: { labelsPerPrint: 600 },
  pro: { labelsPerPrint: 600 },
};
