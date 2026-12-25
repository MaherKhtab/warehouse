// قاموس غرفة التحكم: أفعال مالك المنصة، وأسماء الميزات والخانات كما تُقال فعلاً (فصحى وشامية).
// كل العبارات تُوحَّد عند البناء (ة→ه، أ→ا، بلا «ال»)، فلا حاجة لكتابة كل إملاء.
import type { CustomFieldType, FormId } from "../customization";
import type { EditionId } from "../editions";
import type { FeatureId } from "../features";
import { bareWords, wordSet } from "./text";

// ── الأفعال ──

export type Verb =
  | "add" | "remove" | "hide" | "show" | "make" | "rename" | "apply" | "copy" | "undo" | "renew" | "suspend" | "extend" | "ask" | "reset" | "note" | "contact";

/** لواحق الضمائر من الأطول إلى الأقصر: «ضيفله»، «شيلو»، «احذفها». تُجرَّب كلها: «شيلو» = شيل + و. */
const SUFFIXES = ["يله", "يلو", "يلها", "له", "لو", "لها", "لهم", "لهن", "لنا", "لي", "ها", "هم", "هن", "ه", "و"] as const;

const VERBS: Readonly<Record<Verb, readonly string[]>> = {
  add: ["ضيف", "اضف", "أضف", "ضف", "زيد", "زد", "حط", "حطلي", "فعل", "فعّل", "شغل", "شغّل", "افتح", "فتح", "اعطي", "أعط", "عطي", "عطيه", "ركب", "نزل", "ادخل", "بدي", "اريد", "ثبت", "إضافة", "اضافة", "تفعيل", "فتح"],
  remove: ["احذف", "حذف", "شيل", "اشيل", "امسح", "الغي", "الغ", "ألغِ", "اقفل", "أقفل", "قفل", "سكر", "سكّر", "عطل", "عطّل", "طفي", "اطفي", "اسحب", "انزع", "اطلع", "طلع", "حذفلي", "ازل", "أزل", "إزالة", "اغلق"],
  hide: ["اخفي", "أخفِ", "اخف", "خبي", "خبّي", "ضبي", "إخفاء"],
  show: ["اظهر", "أظهر", "ظهر", "بين", "بيّن", "ورجي", "إظهار"],
  make: ["خلي", "خلّي", "خل", "اجعل", "اعمل", "صير", "حول", "اترك"],
  rename: ["سمي", "سمّي", "سم", "غير", "غيّر", "بدل", "بدّل", "تسمية"],
  apply: ["طبق", "طبّق", "تطبيق", "نفذ"],
  copy: ["انسخ", "نسخ", "كوبي"],
  undo: ["تراجع", "ارجع", "رجع", "رجّع", "رجوع"],
  renew: ["جدد", "جدّد", "تجديد"],
  suspend: ["وقف", "وقّف", "أوقف", "اوقف", "علق", "علّق", "جمد", "جمّد", "إيقاف", "انه", "انهِ", "انهي", "إنهاء"],
  extend: ["مدد", "مدّد", "تمديد", "طول", "طوّل"],
  ask: ["شو", "شنو", "وش", "ايش", "ما", "ماذا", "مين", "من هو", "كم", "قديش", "هل", "اعرض", "اعرضلي", "ورجيني", "فرجيني", "وريني", "قلي", "قللي", "احكيلي", "عرفني", "أي", "متى", "ايمت", "إيمتى"],
  reset: ["صفر", "صفّر", "تصفير"],
  note: ["لاحظ", "ملاحظة", "دون", "دوّن", "اكتب"],
  contact: ["واتساب", "واتس", "تلفون", "هاتف", "موبايل", "جوال"],
};

const VERB_OF = new Map<string, Verb>();
for (const [verb, words] of Object.entries(VERBS) as [Verb, readonly string[]][]) {
  for (const w of words) for (const n of wordSet(w)) if (!VERB_OF.has(n)) VERB_OF.set(n, verb);
}

/** فعل الكلمة، مع واو العطف ولواحق الضمائر. */
export function verbOf(n: string): Verb | null {
  const base = /^[وف]./.test(n) && n.length > 3 ? [n, n.slice(1)] : [n];
  for (const w of base) {
    const direct = VERB_OF.get(w);
    if (direct) return direct;
    for (const suffix of SUFFIXES) {
      if (!w.endsWith(suffix) || w.length - suffix.length < 2) continue;
      const cut = w.slice(0, -suffix.length);
      const v = VERB_OF.get(cut) ?? VERB_OF.get(`${cut}ي`);
      // أدوات السؤال لا تقبل ضميراً: «ماله» و«وشيلو» لا تُقرآن سؤالاً
      if (v && v !== "ask" && v !== "contact") return v;
    }
  }
  return null;
}

// ── الميزات ──

/** أسماء إضافية لكل ميزة غير اسمها الرسمي (يُضاف الاسم الرسمي آلياً). */
export const FEATURE_WORDS: Readonly<Record<FeatureId, readonly string[]>> = {
  inbound: ["أوامر الاستلام", "الاستلام", "الوارد", "استلام البضاعة"],
  putaway: ["التسكين الذكي", "التسكين", "اقتراح الرف", "ترتيب الرفوف"],
  returns: ["المرتجعات", "المرتجع", "الإرجاع", "RMA"],
  quarantine: ["الحجر", "حجر البضاعة", "الفحص والكسر"],
  capacity: ["سعة المواقع", "السعة", "سعة الرفوف"],
  reservations: ["الحجوزات والمتاح للبيع", "الحجوزات", "الحجز", "المتاح للبيع", "حجوزات الزبائن"],
  transfers: ["التحويل بين الفروع", "التحويل بين المستودعات", "التحويلات", "التحويل", "النقل بين الفروع", "النقل بين المستودعات"],
  cycle_counts: ["الجرد الدوري", "الجرد", "جرد المخزون"],
  kits: ["الأطقم", "الطقم", "التجميع", "تجميع الأطقم"],
  picking: ["التجهيز الذكي", "التجهيز", "قوائم التجهيز", "FEFO", "FIFO"],
  labels: ["الباركود والملصقات", "الباركود", "الملصقات", "طباعة الباركود", "ليبلات", "الستيكر"],
  voice: ["الإدخال الصوتي", "الصوت", "الصوتي", "الأوامر الصوتية", "المساعد الصوتي"],
  offline: ["العمل دون اتصال", "العمل دون إنترنت", "دون إنترنت", "بدون إنترنت", "بلا إنترنت", "بدون نت", "بلا نت", "الأوفلاين", "أوفلاين"],
  floor_mode: ["وضع التشغيل الميداني", "التشغيل الميداني", "الميداني", "وضع التابلت"],
  analytics: ["التقارير الذكية", "التقارير", "الإحصائيات", "التحليلات"],
  audit_log: ["سجل التدقيق الفوري", "سجل التدقيق", "التدقيق", "سجل العمليات"],
  export: ["التصدير", "تصدير إكسل", "الإكسل", "اكسل", "CSV"],
  dock: ["الأرصفة ومواعيد الشاحنات", "الأرصفة", "مواعيد الشاحنات", "الشاحنات"],
  cross_dock: ["العبور المباشر", "Cross-dock"],
  lpn: ["الطبليات والكراتين", "الطبليات", "الباليتات", "LPN", "البالت"],
  uom: ["وحدات القياس", "الوحدات", "العلبة والكرتون"],
  replenishment: ["إعادة التعبئة", "التعبئة"],
  waves: ["الموجات والدفعات والمناطق", "الموجات والدفعات", "الموجات", "الدفعات"],
  packing: ["محطة التغليف", "التغليف"],
  shipping: ["الشحن وشركات النقل", "الشحن", "شركات النقل", "شركات الشحن", "البوليصة"],
  labor: ["المهام وإنتاجية العمال", "إنتاجية العمال", "المهام", "أداء العمال"],
  control_tower: ["برج المراقبة", "البرج"],
  slotting: ["تحسين مواقع الأصناف", "تحسين المواقع"],
  api: ["واجهة API وWebhooks", "واجهة API", "API", "webhooks", "الربط البرمجي", "الويب هوك"],
  billing: ["فوترة 3PL", "الفوترة", "3PL"],
  accounting: ["المحاسبة", "الحسابات", "نقطة البيع", "الكاشير", "الفواتير", "الذمم", "الصندوق"],
};

// ── الخانات ──

/** أسماء تُقال للخانات الأساسية غير تسميتها الافتراضية (المفتاح: النموذج/المعرّف). */
export const FIELD_WORDS: Readonly<Record<string, readonly string[]>> = {
  "template/core:name": ["اسم الصنف", "اسم المنتج"],
  "template/core:category": ["الفئة", "التصنيف", "القسم", "الصنف الرئيسي"],
  "template/core:brand": ["العلامة التجارية", "الماركة", "البراند"],
  "template/core:unit": ["الوحدة", "وحدة البيع"],
  "template/core:base_price": ["السعر الأساسي", "سعر المبيع", "سعر البيع", "السعر"],
  "template/core:base_cost": ["التكلفة الأساسية", "سعر الشراء", "التكلفة", "الكلفة"],
  "variant/core:sku": ["رمز النسخة", "الرمز", "الكود", "SKU"],
  "variant/core:barcode": ["الباركود"],
  "variant/core:price": ["سعر النسخة"],
  "variant/core:cost": ["تكلفة النسخة"],
  "variant/core:reorder_point": ["حد إعادة الطلب", "حد الطلب", "الحد الأدنى"],
  "location/core:parent_id": ["الموقع الأب", "الأب"],
  "location/core:code": ["رمز الموقع"],
  "location/core:kind": ["نوع الموقع"],
  "location/core:name": ["اسم الموقع"],
};

export const FORM_WORDS: Readonly<Record<FormId, readonly string[]>> = {
  template: ["نموذج الصنف", "نموذج الأصناف", "نموذج المنتج", "بالصنف", "بالأصناف", "في الصنف", "للصنف", "صفحة الصنف"],
  variant: ["نموذج النسخة", "نموذج النسخ", "بالنسخة", "بالنسخ", "في النسخة", "للنسخة"],
  location: ["نموذج الموقع", "نموذج المواقع", "بالموقع", "بالمواقع", "في الموقع", "للموقع"],
};

export const TYPE_WORDS: Readonly<Record<CustomFieldType, readonly string[]>> = {
  text: ["نص", "نصية", "نصي", "كتابة"],
  number: ["رقم عشري", "رقمية", "رقمي", "كسر"],
  integer: ["عدد صحيح", "عدد", "عددية", "رقم"],
  date: ["تاريخ", "تاريخية"],
  select: ["قائمة اختيار", "قائمة", "اختيار", "لائحة", "منسدلة"],
  boolean: ["نعم او لا", "نعم لا", "نعم ولا", "صح وغلط"],
};

// ── المواقع (الإصدارات) ──

export const SITE_WORDS: Readonly<Record<EditionId, readonly string[]>> = {
  warehouse: ["موقع المستودع", "نظام المستودع", "بالمستودع"],
  homeware: ["منزلي", "موقع منزلي", "نظام منزلي"],
  accounting: ["موقع المحاسبة", "كايروس للمحاسبة", "نظام المحاسبة"],
};

// ── كلمات وظيفية ──

export const CUSTOMER_WORDS = wordSet("زبون زبونة زبائن زباين زبوني عميل عميلة عملاء متجر متاجر محل محلات شركة");
export const NUMBER_WORDS = wordSet("رقم رقمه رقمو نمرة نمره");
export const ALL_WORDS = wordSet("كل جميع كافة كلهم الكل سائر لكل بكل وكل لجميع لكافة");
export const THIS_WORDS = wordSet("هذا هاد هاي هذه هالزبون هالعميل هالمتجر نفسه");
export const EXCEPT_WORDS = wordSet("عدا الا إلا باستثناء غير ماعدا");
export const FEATURE_MARK = wordSet("ميزة ميزات خاصية خواص وحدة موديول");
export const FIELD_MARK = wordSet("خانة خانات حقل حقول");
export const TEMPLATE_MARK = wordSet("قالب باقة قوالب باقات");
export const REQUIRED_WORDS = wordSet("إلزامي إلزامية الزامي الزاميه إجباري إجبارية مطلوب مطلوبة ضروري ضرورية لازم لازمة");
export const OPTIONAL_WORDS = wordSet("اختياري اختيارية");
export const NEGATION = wordSet("مو مش مانو غير ليست ليس بلا بدون ما");
export const HIDDEN_WORDS = wordSet("مخفي مخفية مخبى مخباية");
export const VISIBLE_WORDS = wordSet("ظاهر ظاهرة مبين مبينة");
export const DEFAULT_WORDS = wordSet("للافتراضي الافتراضي افتراضي للأصل الأصلي");
export const TRIAL_WORDS = wordSet("تجربة تجربته تجربتها التجربة تجريبي تجريبية التجريبية");
export const SUBSCRIPTION_WORDS = wordSet("اشتراك اشتراكه اشتراكها الاشتراك ترخيص ترخيصه");
export const LIKE_WORDS = wordSet("مثل متل زي كأنه نفس");
export const NEW_WORDS = wordSet("جديد جديدة اسمها اسمه اسمو باسم بإسم تسميتها يسمى تسمى");
export const OPTIONS_WORDS = wordSet("خياراتها خياراته خيارات الخيارات فيها قيمها قيمه");

/** حروف تربط الأمر بالزبون: تُحذف من آخر تسمية جديدة («البراند العالمي عند زبون 1»). */
export const TARGET_PREPS = wordSet("عند من في على ل لـ الى تبع عن");

/** كلمات لا تحمل معنى للأمر: لا تُعرض كـ«لم أفهم». */
export const FILLER = wordSet(
  "من في على عند عنده عندها عندهم عندو الى إلى ل لل له لها لو لهم مع عن الي و او أو ثم بعدين كمان ايضا أيضاً برضو هيك هذه هذا هاي هاد هدول هالميزة الميزة ميزة ميزات الميزات خانة خانات الخانة نموذج لو سمحت رجاء رجاءً من فضلك يا كايروس الله يخليك بس فقط هلق هلأ الآن الان حاليا اسم الاسم لمدة مدة فترة شي شيء كل كلها عنه عنها منه منها فيه حق تبع تبعه تبعها يعني طيب اوكي تمام قلت بدي اريد انا نفذ لي خاص خاصه بـ ب",
);

// ── فهرس العبارات ──

export interface Phrase<T> {
  readonly words: readonly string[];
  readonly value: T;
}

/** يبني فهرس عبارات مرتباً من الأطول إلى الأقصر (الأطول يفوز: «الجرد الدوري» قبل «الجرد»). */
export function phraseIndex<T>(entries: Iterable<readonly [T, readonly string[]]>): Phrase<T>[] {
  const out: Phrase<T>[] = [];
  const seen = new Set<string>();
  for (const [value, phrases] of entries) {
    for (const p of phrases) {
      const words = bareWords(p);
      const key = `${String(value)}|${words.join(" ")}`;
      if (words.length === 0 || seen.has(key)) continue;
      seen.add(key);
      out.push({ words, value });
    }
  }
  return out.sort((a, b) => b.words.length - a.words.length || b.words.join("").length - a.words.join("").length);
}
