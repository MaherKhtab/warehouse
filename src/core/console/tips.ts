// الأمثلة الجاهزة فوق شريط الكلام. تُختار بحسب حال الزبون، وكلها جمل يفهمها المحرّك (يثبت ذلك اختبار).
// المنتهي بـ«…» يُكمله المالك قبل الإرسال.
export interface TipContext {
  readonly status: "active" | "trial" | "trial_ended" | "suspended" | "expired";
  /** له تغيير سابق يمكن التراجع عنه. */
  readonly changed: boolean;
  /** المحاسبة مقفلة عنده الآن. */
  readonly noAccounting: boolean;
  readonly hasPhone: boolean;
}

export function customerTips(c: TipContext): string[] {
  return [
    "شو عنده؟",
    ...(c.changed ? ["تراجع عن آخر تغيير"] : []),
    c.status === "trial" ? "مدّد تجربته أسبوعين" : c.status === "active" ? "جدّد اشتراكه" : "فعّل اشتراكه",
    ...(c.noAccounting ? ["ضيف المحاسبة لمدة شهر"] : []),
    "ضيف خانة…",
    "خلّي الفئة إلزامية",
    ...(c.hasPhone ? [] : ["رقمه واتساب…"]),
  ];
}

export const ROOM_TIPS: readonly string[] = [
  "مين عنده المحاسبة؟",
  "مين بتخلص تجربته هالأسبوع؟",
  "كم زبون عندي؟",
  "شو أكثر شي مطلوب؟",
  "آخر التغييرات",
  "زبون رقم 1 ضيف…",
];
