// سجل الإصدارات التجارية. النواة واحدة (قاعدة البيانات، الدفتر، RLS)، وكل إصدار يُباع كموقع مستقل:
// اسمه وهويته ومصطلحاته وميزاته المسموحة. يُختار الإصدار عند البناء بالمتغير NEXT_PUBLIC_APP_EDITION
// (يُضمَّن في حزمة المتصفح أيضاً)، ولكل إصدار نشر وقاعدة بيانات منفصلان — فلا يرى زبون إصدارٍ أي أثر لغيره.
import { ALHADI_NAME } from "./alhadi";
import type { FeatureId } from "./features";
import type { SectorId } from "./presets/types";

export type EditionId = "warehouse" | "homeware" | "accounting" | "alhadi";

/** ما يُنشر مواقعَ لعدة زبائن. «مركز الهادي» تطبيق لزبون واحد: لا موقع له ولا متاجر في غرفة التحكم. */
export const SITE_IDS: readonly EditionId[] = ["warehouse", "homeware", "accounting"];

/** كلمات المكان في الواجهة (مستودع / متجر) — كل نص يراه الزبون يأخذ كلمته من هنا. */
export interface EditionTerms {
  /** نكرة: «مستودع» / «متجر». */
  readonly place: string;
  /** منصوب منوّن: «مستودعاً» / «متجراً». */
  readonly placeAcc: string;
  /** معرفة: «المستودع» / «المتجر». */
  readonly thePlace: string;
  /** مضاف للمخاطب: «مستودعك» / «متجرك». */
  readonly yourPlace: string;
  /** جمع معرفة: «المستودعات» / «المتاجر». */
  readonly places: string;
  /** «مستودعاتي» / «متاجري». */
  readonly myPlaces: string;
  /** موقع من نوع warehouse في شجرة المواقع: «مستودع» / «فرع أو مخزن». */
  readonly siteKind: string;
  /** جمع نكرة لمواقع الجذر: «مستودعات» / «فروع». */
  readonly sites: string;
  /** جمع معرفة لمواقع الجذر: «المستودعات» / «الفروع». */
  readonly theSites: string;
  /** مثال اسم في نموذج الإنشاء. */
  readonly namePlaceholder: string;
}

export interface EditionDef {
  readonly id: EditionId;
  readonly sector: SectorId;
  readonly name: string;
  readonly fullName: string;
  readonly tagline: string;
  readonly shareTitle: string;
  readonly shareDescription: string;
  readonly ogImage: string;
  readonly ogAlt: string;
  readonly themeColor: string;
  readonly icons: { readonly svg: string; readonly apple: string; readonly png192: string; readonly png512: string; readonly maskable: string };
  /** بادئة كوكيز الجلسة: موقعان على نفس الجهاز (localhost بمنفذين) لا يتشاركان الجلسة. */
  readonly cookiePrefix: string;
  /** مجلد قاعدة PGlite المحلية الافتراضي (التطوير). */
  readonly localDbDir: string;
  /** الميزات المعروضة والمسموحة في هذا الإصدار ("all" = كل الكتالوج). ما خارجها لا يُرى ولا يُنفَّذ. */
  readonly features: "all" | readonly FeatureId[];
  /** ميزات «مقفلة افتراضياً» في الكتالوج لكنها أساس هذا الإصدار، فتُفتح لكل متجر فيه ما لم تُقفل صراحةً. */
  readonly defaultOn?: readonly FeatureId[];
  /** صفحة البداية للمستخدم المسجل (الافتراضي: لوحة التحكم /). */
  readonly homePath?: string;
  /** إظهار شاشة اختيار/تبديل القطاعات (معطّل في الإصدارات المنفصلة). */
  readonly showSectorSetup: boolean;
  readonly terms: EditionTerms;
}

export const EDITIONS: Readonly<Record<EditionId, EditionDef>> = {
  warehouse: {
    id: "warehouse",
    sector: "warehouse",
    name: "المستودع",
    fullName: "المستودع — إدارة المستودعات والمخزون",
    tagline: "إدارة المستودعات والمخزون",
    shareTitle: "المستودع — نظام إدارة المستودعات والمخزون",
    shareDescription: "سجّل ما يدخل وما يخرج بالمسح أو الصوت، واعرف ماذا ينقصك قبل أن ينفد — بالعربية بالكامل وحتى دون إنترنت.",
    ogImage: "/og-cover.jpg",
    ogAlt: "المستودع — مخزنك كله في مكانه، بضغطة واحدة",
    themeColor: "#08132d",
    icons: { svg: "/icon.svg", apple: "/apple-icon.png", png192: "/icon-192.png", png512: "/icon-512.png", maskable: "/icon-maskable-512.png" },
    cookiePrefix: "warehouse",
    localDbDir: "pglite",
    features: "all",
    showSectorSetup: false,
    terms: {
      place: "مستودع",
      placeAcc: "مستودعاً",
      thePlace: "المستودع",
      yourPlace: "مستودعك",
      places: "المستودعات",
      myPlaces: "مستودعاتي",
      siteKind: "مستودع",
      sites: "مستودعات",
      theSites: "المستودعات",
      namePlaceholder: "مستودع النور",
    },
  },
  homeware: {
    id: "homeware",
    sector: "homeware",
    name: "منزلي",
    fullName: "منزلي — إدارة متاجر القطع والأدوات المنزلية",
    tagline: "مخزون متجر الأدوات المنزلية",
    shareTitle: "منزلي — نظام مخزون متاجر الأدوات المنزلية والكهربائيات الصغيرة",
    shareDescription: "الأطقم والألوان والأجهزة بكفالتها ورقمها التسلسلي، من صالة العرض إلى المخزن — بالعربية بالكامل وحتى دون إنترنت.",
    ogImage: "/brand/homeware/og.jpg",
    ogAlt: "منزلي — كل قطعة في متجرك، في مكانها الصحيح",
    themeColor: "#08132d",
    icons: {
      svg: "/brand/homeware/icon.svg",
      apple: "/brand/homeware/apple-icon.png",
      png192: "/brand/homeware/icon-192.png",
      png512: "/brand/homeware/icon-512.png",
      maskable: "/brand/homeware/icon-maskable-512.png",
    },
    cookiePrefix: "manzili",
    localDbDir: "pglite-homeware",
    // أدوات المتجر: لا أرصفة ولا موجات ولا طبليات ولا برج مراقبة ولا فوترة 3PL ولا API.
    features: [
      "returns",
      "quarantine",
      "capacity",
      "reservations",
      "transfers",
      "cycle_counts",
      "kits",
      "uom",
      "labels",
      "voice",
      "offline",
      "analytics",
      "audit_log",
      "export",
      "accounting",
    ],
    showSectorSetup: false,
    terms: {
      place: "متجر",
      placeAcc: "متجراً",
      thePlace: "المتجر",
      yourPlace: "متجرك",
      places: "المتاجر",
      myPlaces: "متاجري",
      siteKind: "فرع أو مخزن",
      sites: "فروع",
      theSites: "الفروع",
      namePlaceholder: "أدوات النور المنزلية",
    },
  },
  // «كايروس للمحاسبة»: المحاسبة موقعاً مستقلاً للعميل الذي يطلبها وحدها — فواتير ونقطة بيع وصناديق بالليرة والدولار
  // وشيكات وأقساط، مع مخزون بسيط للأصناف. نفس النواة والدفتر، وقاعدة بيانات منفصلة.
  accounting: {
    id: "accounting",
    sector: "warehouse",
    name: "كايروس للمحاسبة",
    fullName: "كايروس للمحاسبة — محاسبة المتاجر بالليرة والدولار",
    tagline: "محاسبة متجرك بالليرة والدولار",
    shareTitle: "كايروس للمحاسبة — فواتير وصندوق وشيكات وأقساط بالعربية",
    shareDescription: "بِع بالباركود أو بالصوت، تابع الليرة والدولار في صناديقك، ذكّر زبائنك بالأقساط والشيكات بواتساب — وأرباحك الحقيقية لحظة بلحظة.",
    ogImage: "/brand/accounting/og.jpg",
    ogAlt: "كايروس للمحاسبة — حساباتك كلها في مكان واحد",
    themeColor: "#08132d",
    icons: {
      svg: "/brand/accounting/icon.svg",
      apple: "/brand/accounting/apple-icon.png",
      png192: "/brand/accounting/icon-192.png",
      png512: "/brand/accounting/icon-512.png",
      maskable: "/brand/accounting/icon-maskable-512.png",
    },
    cookiePrefix: "kairos-acc",
    localDbDir: "pglite-accounting",
    features: ["accounting", "returns", "transfers", "cycle_counts", "uom", "labels", "voice", "offline", "analytics", "audit_log", "export"],
    defaultOn: ["accounting"],
    homePath: "/accounting",
    showSectorSetup: false,
    terms: {
      place: "متجر",
      placeAcc: "متجراً",
      thePlace: "المتجر",
      yourPlace: "متجرك",
      places: "المتاجر",
      myPlaces: "متاجري",
      siteKind: "فرع أو مخزن",
      sites: "فروع",
      theSites: "الفروع",
      namePlaceholder: "مؤسسة النور التجارية",
    },
  },
  // «مركز الهادي»: تطبيق أندرويد لزبون واحد، على أساس كايروس للمحاسبة وبأقسام قطع الدراجات النارية الأربعة (parts-sections.ts).
  alhadi: {
    id: "alhadi",
    sector: "warehouse",
    name: ALHADI_NAME,
    fullName: ALHADI_NAME,
    tagline: "قطع وإكسسوارات الدراجات النارية",
    shareTitle: ALHADI_NAME,
    shareDescription: "بيع ومخزون وحسابات مركز الهادي لقطع الدراجات النارية.",
    ogImage: "/brand/alhadi/og.jpg",
    ogAlt: ALHADI_NAME,
    themeColor: "#08132d",
    icons: {
      svg: "/brand/alhadi/icon.svg",
      apple: "/brand/alhadi/apple-icon.png",
      png192: "/brand/alhadi/icon-192.png",
      png512: "/brand/alhadi/icon-512.png",
      maskable: "/brand/alhadi/icon-maskable-512.png",
    },
    cookiePrefix: "alhadi",
    localDbDir: "pglite-alhadi",
    features: ["accounting", "returns", "transfers", "cycle_counts", "uom", "labels", "voice", "offline", "analytics", "audit_log", "export"],
    defaultOn: ["accounting"],
    homePath: "/accounting",
    showSectorSetup: false,
    terms: {
      place: "مركز",
      placeAcc: "مركزاً",
      thePlace: "المركز",
      yourPlace: "مركزك",
      places: "المراكز",
      myPlaces: "مركزي",
      siteKind: "فرع أو مخزن",
      sites: "فروع",
      theSites: "الفروع",
      namePlaceholder: ALHADI_NAME,
    },
  },
};

export function isEditionId(v: unknown): v is EditionId {
  return typeof v === "string" && Object.hasOwn(EDITIONS, v);
}

/** يحلّ الإصدار من قيمة المتغير. القيمة الفارغة = المستودع؛ القيمة الخاطئة تُفشل البناء بدل نشر الإصدار الخطأ. */
export function resolveEdition(raw: string | undefined): EditionDef {
  const v = raw?.trim();
  if (!v) return EDITIONS.warehouse;
  if (!isEditionId(v)) throw new Error(`NEXT_PUBLIC_APP_EDITION="${v}" is not a known edition (${Object.keys(EDITIONS).join(", ")})`);
  return EDITIONS[v];
}

/** هل الميزة جزء من هذا الإصدار؟ */
export function editionHasFeature(edition: EditionDef, feature: FeatureId): boolean {
  return edition.features === "all" || edition.features.includes(feature);
}

/** هل الميزة مفتوحة افتراضياً في هذا الإصدار رغم أنها «مقفلة افتراضياً» في الكتالوج؟ */
export function editionDefaultOn(edition: EditionDef, feature: FeatureId): boolean {
  return edition.defaultOn?.includes(feature) ?? false;
}
