// حساب سعر البيع من السعر الدولاري — نقي، يستعمله الخادم والواجهة معاً فلا يختلف المعروض عن المحفوظ.
import { parseNumber } from "../lib/numbers";

/** خطوات تقريب سعر البيع بعد التحويل (الليرة تحتاج خطوات كبيرة: 100، 500، 1000). */
export const FX_STEPS = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 5, 10, 50, 100, 500, 1000] as const;
export type FxStep = (typeof FX_STEPS)[number];
export const isFxStep = (v: number): v is FxStep => (FX_STEPS as readonly number[]).includes(v);

/** ما تحتاجه خانات السعر: rate = null حين لم يُحدَّد سعر صرف بعد (فيُسأل عنه في النموذج نفسه). */
export interface PriceFx {
  rate: number | null;
  step: FxStep;
  /** «ليرة سورية» */
  unit: string;
}

/** السعر بعملة البيع = الدولار × سعر الصرف، مقرَّباً لأقرب خطوة (بالسنتات الصحيحة)، ولا يقل عن خطوة متى كان موجباً. */
export function convertedPrice(usd: number, rate: number, step: FxStep): number {
  const cents = Math.round(usd * rate * 100);
  const stepCents = Math.round(step * 100);
  let rounded = Math.round(cents / stepCents) * stepCents;
  if (cents > 0 && rounded <= 0) rounded = stepCents;
  return rounded / 100;
}

/** رقم كما يكتبه الناس: أرقام عربية أو فارسية، وفواصل آلاف. الفارغ أو غير الصالح = null. */
export function parseAmount(raw: string | null | undefined): number | null {
  const n = parseNumber(raw);
  return n !== null && n >= 0 ? n : null;
}
