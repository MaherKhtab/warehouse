// كتالوج ميزات منظومة المستودعات — مصدر واحد للواجهة والخادم ولوحة مالك المنصة.
// كل الميزات مفعّلة افتراضياً (غياب السطر في tenant_features = مفعّلة)؛ مالك المنصة وحده يقفلها لمتجر.
// الميزات ذات المستندات مفروضة أيضاً في قاعدة البيانات (app.require_feature → W0017).

import { TERMS, inEdition } from "./edition";

export type FeatureId =
  | "inbound"
  | "putaway"
  | "returns"
  | "quarantine"
  | "capacity"
  | "reservations"
  | "transfers"
  | "picking"
  | "cycle_counts"
  | "kits"
  | "labels"
  | "voice"
  | "offline"
  | "floor_mode"
  | "analytics"
  | "audit_log"
  | "export"
  | "waves"
  | "packing"
  | "shipping"
  | "lpn"
  | "uom"
  | "replenishment"
  | "slotting"
  | "dock"
  | "cross_dock"
  | "labor"
  | "api"
  | "billing"
  | "control_tower"
  | "accounting";

export interface FeatureDef {
  id: FeatureId;
  label: string;
  group: "الوارد" | "المخزون" | "الصادر" | "التشغيل" | "التحليل" | "التكامل" | "المالية";
  description: string;
  /** مفروضة بمشغّل في قاعدة البيانات (لا في الواجهة فقط). */
  dbEnforced: boolean;
  /** مقفلة حتى تفتحها إدارة المنصة صراحةً (وحدة تُباع منفصلة). غياب السطر = مقفلة. */
  optIn?: boolean;
}

export const FEATURES: readonly FeatureDef[] = [
  { id: "inbound", group: "الوارد", label: "أوامر الاستلام", description: "المتوقع مقابل المستلم وكشف الفروقات", dbEnforced: true },
  { id: "putaway", group: "الوارد", label: "التسكين الذكي", description: "اقتراح الرف الأنسب حسب الصنف والسعة", dbEnforced: false },
  { id: "returns", group: "الوارد", label: "المرتجعات (RMA)", description: "فرز المرتجع: مخزون صالح / حجر / تالف", dbEnforced: true },
  { id: "quarantine", group: "المخزون", label: "الحجر", description: "حجر موقع أو صنف أو دفعة ومنع صرفه", dbEnforced: true },
  { id: "capacity", group: "المخزون", label: "سعة المواقع", description: "سعة قصوى ونسبة إشغال لكل موقع", dbEnforced: false },
  { id: "reservations", group: "المخزون", label: "الحجوزات والمتاح للبيع", description: "حجز كميات للطلبات وحساب المتاح (ATP)", dbEnforced: true },
  { id: "transfers", group: "المخزون", label: `التحويل بين ${TERMS.theSites}`, description: "شحنات «بضاعة في الطريق» ثم تأكيد الاستلام", dbEnforced: true },
  { id: "cycle_counts", group: "المخزون", label: "الجرد الدوري", description: "جرد رف أو فئة دون إيقاف العمل وتسوية تلقائية", dbEnforced: true },
  { id: "kits", group: "المخزون", label: "الأطقم", description: "تجميع وتفكيك ذري بالقيد المزدوج", dbEnforced: true },
  { id: "picking", group: "الصادر", label: "التجهيز الذكي FEFO/FIFO", description: "قوائم تجهيز بمسار مرتب حسب الرفوف", dbEnforced: true },
  { id: "labels", group: "التشغيل", label: "الباركود والملصقات", description: "EAN-13 وCode 128 وQR وGS1-128", dbEnforced: false },
  { id: "voice", group: "التشغيل", label: "الإدخال الصوتي", description: "إدخال وبحث بالعربية مع تأكيد", dbEnforced: false },
  { id: "offline", group: "التشغيل", label: "العمل دون اتصال", description: "طابور محلي ومزامنة بلا تكرار", dbEnforced: false },
  { id: "floor_mode", group: "التشغيل", label: "وضع التشغيل الميداني", description: "شاشة مبسطة للأجهزة اللوحية والهواتف", dbEnforced: false },
  { id: "analytics", group: "التحليل", label: "التقارير الذكية", description: "أعمار المخزون، ABC، والصلاحية", dbEnforced: false },
  { id: "audit_log", group: "التحليل", label: "سجل التدقيق الفوري", description: "كل تغيير بمن قام به ومتى", dbEnforced: false },
  { id: "export", group: "التحليل", label: "التصدير", description: "CSV وطباعة منظمة", dbEnforced: false },
  { id: "dock", group: "الوارد", label: "الأرصفة ومواعيد الشاحنات", description: "حجز نافذة لكل شاحنة بلا تعارض ومتابعة وصولها", dbEnforced: true },
  { id: "cross_dock", group: "الوارد", label: "العبور المباشر (Cross-dock)", description: "الوارد المحجوز لطلب يُشحن فوراً دون تخزين", dbEnforced: false },
  { id: "lpn", group: "المخزون", label: "الطبليات والكراتين (LPN)", description: "رقم SSCC لكل حاوية ونقلها كاملة بمسح واحد", dbEnforced: true },
  { id: "uom", group: "المخزون", label: "وحدات القياس", description: "حبة وعلبة وكرتون وطبلية بباركود ومعامل تحويل", dbEnforced: true },
  { id: "replenishment", group: "المخزون", label: "إعادة التعبئة", description: "حد أدنى/أعلى لرف التجهيز ومهام نقل من الاحتياط", dbEnforced: true },
  { id: "waves", group: "الصادر", label: "الموجات والدفعات والمناطق", description: "تجهيز عدة طلبات في جولة واحدة بسلة مقسمة", dbEnforced: true },
  { id: "packing", group: "الصادر", label: "محطة التغليف", description: "كراتين برقم SSCC وتحقق من المجهَّز", dbEnforced: true },
  { id: "shipping", group: "الصادر", label: "الشحن وشركات النقل", description: "مقارنة الأسعار، الوزن الحجمي، البوليصة والتتبع", dbEnforced: true },
  { id: "labor", group: "التشغيل", label: "المهام وإنتاجية العمال", description: "طابور مهام متداخل وقياس الأداء لكل عامل", dbEnforced: false },
  { id: "control_tower", group: "التشغيل", label: "برج المراقبة", description: "المستودع آلة حية تتحرك بأرقامه الحقيقية", dbEnforced: false },
  { id: "slotting", group: "التحليل", label: "تحسين مواقع الأصناف", description: "الأسرع حركة إلى الرفوف الأقرب", dbEnforced: false },
  { id: "api", group: "التكامل", label: "واجهة API وWebhooks", description: "مفاتيح API، إشعارات موقّعة، واستيراد ASN وEDI 856", dbEnforced: true },
  { id: "billing", group: "التكامل", label: "فوترة 3PL", description: "عملاء وأسعار تخزين وحركة وكشوف للإلحاق فقط", dbEnforced: true },
  // المحرك المحاسبي يعمل لكل متجر في الخلفية؛ هذه الميزة تُظهر واجهته فقط (لذلك غير مفروضة في قاعدة البيانات)
  { id: "accounting", group: "المالية", label: "المحاسبة", description: "الفواتير والذمم والصندوق والقيود والقوائم المالية", dbEnforced: false, optIn: true },
];

export const FEATURE_IDS: readonly FeatureId[] = FEATURES.map((f) => f.id);

/** ميزات مقفلة افتراضياً (تُفتح بسطر صريح في tenant_features). */
export const OPT_IN_FEATURES: ReadonlySet<FeatureId> = new Set(FEATURES.filter((f) => f.optIn).map((f) => f.id));

/** ميزات الإصدار الجاري فقط (للوحة مالك المنصة وصفحات العرض): ما خارج الإصدار لا يُذكر أصلاً. */
export function editionFeatures(): readonly FeatureDef[] {
  return FEATURES.filter((f) => inEdition(f.id));
}

export function isFeatureId(v: unknown): v is FeatureId {
  return typeof v === "string" && (FEATURE_IDS as readonly string[]).includes(v);
}

export function featureLabel(id: FeatureId): string {
  return FEATURES.find((f) => f.id === id)?.label ?? id;
}
