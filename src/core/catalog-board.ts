// منطق نقي (بلا قاعدة بيانات) للوحة الأصناف: التصنيفات بمستويين، حالة الرصيد، وحساب تعديل الأسعار.
// يُستخدم في الخادم والواجهة والاختبارات.

/** الفاصل المعروض بين التصنيف الرئيسي والفرعي. يُقبل عند الإدخال أيضاً: / و > و ». */
export const CATEGORY_SEPARATOR = " › ";
const SPLIT_RE = /\s*(?:›|»|>|\/)\s*/;

export interface CategoryPath {
  parent: string;
  child: string | null;
}

/** «المطبخ › أدوات التقطيع» أو «المطبخ/أدوات التقطيع» → { parent, child }. الفارغ → «بلا تصنيف». */
export function splitCategory(category: string | null | undefined): CategoryPath {
  const parts = (category ?? "").split(SPLIT_RE).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return { parent: UNCATEGORIZED, child: null };
  return { parent: parts[0]!, child: parts.length > 1 ? parts.slice(1).join(CATEGORY_SEPARATOR) : null };
}

/** الصيغة الموحّدة للتخزين والعرض. */
export function joinCategory(parent: string, child?: string | null): string {
  const p = parent.trim();
  const c = child?.trim();
  return c ? `${p}${CATEGORY_SEPARATOR}${c}` : p;
}

/** يوحّد ما يكتبه المستخدم (أي فاصل) إلى الصيغة المخزنة، أو null للفارغ. */
export function normalizeCategory(input: string | null | undefined): string | null {
  const { parent, child } = splitCategory(input);
  if (parent === UNCATEGORIZED && !input?.trim()) return null;
  return joinCategory(parent, child);
}

export const UNCATEGORIZED = "بلا تصنيف";

export type CategoryTone = "sky" | "amber" | "emerald" | "violet" | "rose" | "teal" | "orange" | "slate";
export type CategoryIcon = "pot" | "plug" | "spray" | "wrench" | "bulb" | "bath" | "gift" | "knife" | "vase" | "jar" | "plate" | "box";

const CATEGORY_LOOKS: readonly [RegExp, CategoryIcon, CategoryTone][] = [
  [/تقطيع|سكاكين|سكين|مقص|مبشر/, "knife", "sky"],
  [/كهرب|أجهز|اجهز/, "plug", "amber"],
  [/تنظيف|منظف|غسيل/, "spray", "emerald"],
  [/عدد|عُدد|أدوات يدوية|صيانة/, "wrench", "violet"],
  [/إنارة|انارة|إضاءة|مصباح|لمب/, "bulb", "amber"],
  [/حمام|حمّام/, "bath", "sky"],
  [/ضيافة|هدايا|هدية/, "gift", "rose"],
  [/ديكور|تحف|مزهري/, "vase", "teal"],
  [/حفظ|تخزين|علب/, "jar", "orange"],
  [/تقديم|سفرة|صحون|أطباق|أطقم/, "plate", "rose"],
  [/مطبخ|طبخ|أواني|طناجر/, "pot", "sky"],
];

/** أيقونة ولون ثابتان لكل تصنيف (من كلماته، وإلا من بصمة الاسم) — بلا إعدادات يدوية. */
export function categoryLook(name: string): { icon: CategoryIcon; tone: CategoryTone } {
  for (const [re, icon, tone] of CATEGORY_LOOKS) if (re.test(name)) return { icon, tone };
  const tones: CategoryTone[] = ["sky", "amber", "emerald", "violet", "rose", "teal", "orange"];
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { icon: "box", tone: tones[h % tones.length]! };
}

export type StockStatus = "in" | "low" | "out";

/** متوفر / منخفض (عند حد إعادة الطلب أو دونه) / نفد. */
export function stockStatus(onHand: number, reorderPoint: number | null): StockStatus {
  if (onHand <= 0) return "out";
  if (reorderPoint !== null && onHand <= reorderPoint) return "low";
  return "in";
}

export const STOCK_STATUS_LABELS: Readonly<Record<StockStatus, string>> = { in: "متوفر", low: "منخفض", out: "نفد" };

/** خطوات التقريب المسموحة للأسعار. */
export const ROUNDING_STEPS = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 5] as const;
export type RoundingStep = (typeof ROUNDING_STEPS)[number];

export function isRoundingStep(v: number): v is RoundingStep {
  return (ROUNDING_STEPS as readonly number[]).includes(v);
}

/** حدود النسبة: خصم حتى 90% أو رفع حتى 300% في عملية واحدة. */
export const PERCENT_MIN = -90;
export const PERCENT_MAX = 300;

/**
 * السعر الجديد = السعر × (1 + النسبة/100) مقرَّباً لأقرب خطوة. الحساب بالسنتات الصحيحة لتفادي أخطاء الفاصلة العائمة.
 * لا يقل عن خطوة واحدة متى كان السعر الأصلي موجباً (خصم كبير لا يجعل السعر صفراً).
 */
export function adjustedPrice(oldPrice: number, percent: number, step: RoundingStep): number {
  const cents = Math.round(oldPrice * 100);
  const stepCents = Math.round(step * 100);
  const raw = (cents * (100 + percent)) / 100;
  let rounded = Math.round(raw / stepCents) * stepCents;
  if (cents > 0 && rounded <= 0) rounded = stepCents;
  return rounded / 100;
}

/** تطبيع عربي للبحث: بلا تشكيل ولا تطويل، والهمزات ألف، والتاء المربوطة هاء، والألف المقصورة ياء. */
export function normalizeArabic(s: string): string {
  return s
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .toLowerCase()
    .trim();
}
