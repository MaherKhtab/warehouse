// قوالب المهن الجاهزة: تُعرض للزبائن في /templates، ويطبّقها مالك المنصة من غرفة التحكم بالاسم.
// كل ما فيها ميزات وخانات موجودة فعلاً في النظام. وحدة نقية: لا تُخزَّن في قاعدة البيانات، فتتحسّن مع كل نشر.
import type { FieldSetting, FormId } from "./customization";
import { canonicalSnapshot, type CustomizationSnapshot, type SnapshotCustomField } from "./customization-snapshot";
import type { EditionId } from "./editions";
import type { FeatureId } from "./features";
import type { FieldRules } from "./field-rules";
import type { SectorId } from "./presets/types";

export interface GalleryTemplate {
  /** ثابت: جزء من الرابط الذي يُرسل للزبون (/templates#clothing). */
  readonly id: string;
  readonly name: string;
  /** لمن هذا القالب، بجملة. */
  readonly about: string;
  /** ما يستفيده صاحب المهنة (3–4 نقاط). */
  readonly gains: readonly string[];
  /** ما يجرّبه الزبون في النموذج ليرى الفرق. */
  readonly tryIt: string | null;
  /** المواقع التي يناسب زبائنها. */
  readonly sites: readonly EditionId[];
  readonly sector: SectorId;
  readonly snapshot: CustomizationSnapshot;
}

/** أدوات المستودعات الكبيرة: تُقفل في قوالب المحلات حتى تبقى الواجهة بسيطة. */
const HEAVY: readonly FeatureId[] = ["dock", "cross_dock", "lpn", "waves", "putaway", "capacity", "replenishment", "slotting", "labor", "packing", "billing", "api", "control_tower"];
const off = (...ids: FeatureId[]) => Object.fromEntries(ids.map((id) => [id, false])) as Partial<Record<FeatureId, boolean>>;

const set = (form: FormId, fieldKey: string, x: Partial<Pick<FieldSetting, "hidden" | "required" | "label">>): FieldSetting => ({ form, fieldKey, hidden: false, required: null, label: null, sortOrder: null, ...x });
const hide = (form: FormId, ...keys: string[]) => keys.map((k) => set(form, k, { hidden: true }));

type Custom = Partial<Pick<SnapshotCustomField, "required" | "sortOrder">> & { options?: readonly string[]; rules?: FieldRules };
const add = (form: FormId, key: string, label: string, type: SnapshotCustomField["type"], x: Custom = {}): SnapshotCustomField => ({
  form, key, label, type, required: x.required ?? false, options: (x.options ?? []).map((v) => ({ value: v, label: v })), sortOrder: x.sortOrder ?? 45, active: true, rules: x.rules,
});

const snapshot = (settings: readonly FieldSetting[], customFields: readonly SnapshotCustomField[], features: Partial<Record<FeatureId, boolean>> = {}) => canonicalSnapshot({ settings, customFields, features });
const yes = (field: string): FieldRules => ({ when: { field, in: ["true"] } });

export const GALLERY: readonly GalleryTemplate[] = [
  {
    id: "clothing", name: "ألبسة وأحذية", sector: "warehouse", sites: ["warehouse", "accounting"],
    about: "لمحل أو مستودع ألبسة وأحذية: كل قطعة بمقاسها ولونها وموسمها.",
    gains: ["المقاس واللون إلزاميان، فلا قطعة بلا مقاس", "القسم والموسم لكل موديل", "سبب كل مرتجع محفوظ: مقاس، عيب، أو تبديل", "بلا أدوات المستودعات الكبيرة"],
    tryIt: null,
    snapshot: snapshot(
      [...hide("template", "attr:part_number", "attr:storage", "attr:shelf_life_days", "attr:warranty_months"), set("template", "attr:manufacturer", { label: "بلد الصنع" }), set("template", "core:brand", { label: "الماركة" }), ...hide("variant", "attr:pack_size", "attr:shipping_dimensions", "attr:shipping_weight_kg"), set("variant", "attr:size", { label: "المقاس", required: true }), set("variant", "attr:color", { required: true })],
      [add("template", "department", "القسم", "select", { required: true, options: ["رجالي", "نسائي", "ولادي", "أحذية"] }), add("template", "season", "الموسم", "select", { options: ["صيفي", "شتوي", "كل المواسم"] }), add("rma", "return_kind", "نوع المرتجع", "select", { required: true, options: ["تبديل مقاس", "عيب", "إرجاع"] })],
      off(...HEAVY, "quarantine", "kits"),
    ),
  },
  {
    id: "food", name: "مواد غذائية", sector: "warehouse", sites: ["warehouse", "accounting"],
    about: "لموزّع أو مستودع مواد غذائية: الصلاحية وظروف التخزين قبل كل شيء.",
    gains: ["ظروف التخزين ومدة الصلاحية إلزاميتان", "الأقرب انتهاءً يُصرف أولاً", "حرارة البضاعة عند الاستلام مسجّلة", "التالف يُعزل ولا يُباع بالخطأ"],
    tryIt: "اختر ظروف التخزين «مبرّدة» لتظهر درجة الحرارة المطلوبة.",
    snapshot: snapshot(
      [...hide("template", "attr:part_number", "attr:warranty_months"), set("template", "attr:storage", { required: true }), set("template", "attr:shelf_life_days", { required: true }), set("template", "attr:manufacturer", { label: "المنتج أو المستورد" }), ...hide("variant", "attr:color"), set("variant", "attr:size", { label: "الوزن أو الحجم" })],
      [add("template", "keep_at", "درجة الحرارة المطلوبة (°م)", "number", { required: true, sortOrder: 125, rules: { min: -30, max: 25, when: { field: "attr:storage", in: ["cool"] } } }), add("template", "origin", "بلد المنشأ", "text"), add("receiving", "arrival_temp", "حرارة البضاعة عند الوصول (°م)", "number", { rules: { min: -40, max: 60 } })],
      off("dock", "cross_dock", "lpn", "waves", "slotting", "labor", "billing", "api", "kits"),
    ),
  },
  {
    id: "auto-parts", name: "قطع سيارات", sector: "warehouse", sites: ["warehouse", "accounting"],
    about: "لمحل قطع سيارات: رقم القطعة، ولأي سيارة تصلح، وجديدة أم مستعملة.",
    gains: ["رقم القطعة الأصلي إلزامي، فتجدها بالمسح", "السيارة وسنوات الصنع لكل قطعة", "للمستعمل خانة تصف حالته", "كفالة القطعة بالأشهر"],
    tryIt: "اختر حالة القطعة «مستعملة» لتظهر خانة وصف حالتها.",
    snapshot: snapshot(
      [set("template", "attr:part_number", { label: "رقم القطعة الأصلي (OEM)", required: true }), ...hide("template", "attr:storage", "attr:shelf_life_days"), set("template", "attr:manufacturer", { label: "الشركة الصانعة" }), set("template", "core:brand", { label: "ماركة القطعة" }), ...hide("variant", "attr:pack_size", "attr:shipping_dimensions", "attr:shipping_weight_kg")],
      [
        add("template", "car", "السيارة", "text", { required: true, sortOrder: 41, rules: { min: 2 } }),
        add("template", "year_from", "من سنة", "integer", { sortOrder: 42, rules: { min: 1950, max: 2035 } }),
        add("template", "year_to", "إلى سنة", "integer", { sortOrder: 43, rules: { min: 1950, max: 2035 } }),
        add("template", "condition", "حالة القطعة", "select", { required: true, sortOrder: 44, options: ["جديدة", "مستعملة", "مجدّدة"] }),
        add("template", "wear", "وصف الحالة", "text", { required: true, sortOrder: 45, rules: { when: { field: "cf:condition", in: ["مستعملة", "مجدّدة"] } } }),
        add("reservation", "chassis", "رقم الشاسيه", "text", { rules: { min: 6, max: 17, format: "latin" } }),
      ],
      off(...HEAVY, "quarantine"),
    ),
  },
  {
    id: "phones", name: "موبايلات وإلكترونيات", sector: "warehouse", sites: ["warehouse", "accounting"],
    about: "لمحل أجهزة وإكسسوارات: كل جهاز برقمه التسلسلي وكفالته وحالته.",
    gains: ["الكفالة وحالة الجهاز لكل صنف", "رقم البيان الجمركي للمجمرك فقط", "تتبّع كل جهاز برقمه التسلسلي", "وصف العطل محفوظ مع كل مرتجع"],
    tryIt: "أشّر «مجمرك» لتظهر خانة رقم البيان.",
    snapshot: snapshot(
      [...hide("template", "attr:storage", "attr:shelf_life_days"), set("template", "attr:part_number", { label: "رقم الموديل", required: true }), set("template", "attr:manufacturer", { label: "الشركة" }), ...hide("variant", "attr:pack_size", "attr:shipping_dimensions", "attr:shipping_weight_kg"), set("variant", "attr:size", { label: "الذاكرة أو السعة" }), set("variant", "attr:color", { required: true })],
      [add("template", "device_state", "حالة الجهاز", "select", { required: true, sortOrder: 42, options: ["جديد", "مستعمل", "مجدّد"] }), add("template", "customs", "مجمرك", "boolean", { sortOrder: 43 }), add("template", "customs_no", "رقم البيان الجمركي", "text", { required: true, sortOrder: 44, rules: { format: "digits", ...yes("cf:customs") } }), add("rma", "fault", "وصف العطل", "text", { required: true })],
      off(...HEAVY, "quarantine", "kits"),
    ),
  },
  {
    id: "building", name: "مواد بناء وعدد", sector: "warehouse", sites: ["warehouse", "accounting"],
    about: "لمحل مواد بناء وكهرباء وصحية وعدد: بالمتر والكيلو والقطعة، ومع حجوزات الورش.",
    gains: ["بيع بالمتر والكيلو والقطعة", "الحجز باسم المتعهد وموقع الورشة", "القياس إلزامي لكل صنف", "أماكن تخزين واضحة للبضاعة الثقيلة"],
    tryIt: null,
    snapshot: snapshot(
      [...hide("template", "attr:storage", "attr:shelf_life_days"), set("template", "attr:part_number", { label: "رقم الصنف عند المصنع" }), set("variant", "attr:size", { label: "القياس", required: true }), ...hide("variant", "attr:shipping_dimensions")],
      [add("template", "section", "القسم", "select", { required: true, options: ["كهرباء", "صحية", "عدد يدوية", "دهان", "حديد وإسمنت"] }), add("reservation", "contractor", "اسم المتعهد", "text"), add("reservation", "site", "موقع الورشة", "text", { required: true })],
      off("dock", "cross_dock", "lpn", "waves", "putaway", "slotting", "labor", "packing", "billing", "api", "quarantine"),
    ),
  },
  {
    id: "beauty", name: "عطور وتجميل", sector: "warehouse", sites: ["warehouse", "accounting"],
    about: "لمحل عطور ومستحضرات تجميل: الحجم واللون والصلاحية، والأصلي من غيره.",
    gains: ["مدة الصلاحية إلزامية", "أصلي أو تركيب، مذكور لكل صنف", "اللون أو الدرجة والحجم لكل نسخة", "الأقرب انتهاءً يُصرف أولاً"],
    tryIt: "اختر «تركيب» لتظهر نسبة الزيت.",
    snapshot: snapshot(
      [...hide("template", "attr:part_number", "attr:storage", "attr:warranty_months"), set("template", "attr:shelf_life_days", { required: true }), set("template", "core:brand", { label: "الماركة", required: true }), ...hide("variant", "attr:pack_size", "attr:shipping_dimensions", "attr:shipping_weight_kg"), set("variant", "attr:size", { label: "الحجم (مل)", required: true }), set("variant", "attr:color", { label: "اللون أو الدرجة" })],
      [add("template", "origin_kind", "النوع", "select", { required: true, options: ["أصلي", "تركيب"] }), add("template", "oil", "نسبة الزيت %", "integer", { required: true, sortOrder: 46, rules: { min: 1, max: 100, when: { field: "cf:origin_kind", in: ["تركيب"] } } })],
      off(...HEAVY, "quarantine"),
    ),
  },
  {
    id: "distribution", name: "شركة توزيع", sector: "warehouse", sites: ["warehouse"],
    about: "لشركة استيراد أو توزيع: شاحنات وطبليات وطلبات كثيرة في اليوم.",
    gains: ["كل أدوات المستودع مفتوحة", "الشاحنة والسائق مع كل أمر استلام", "رقم البيان الجمركي للمستورد", "المندوب وخط التوزيع مع كل حجز"],
    tryIt: null,
    snapshot: snapshot(
      [set("receiving", "core:supplier", { required: true }), set("receiving", "core:expected_on", { required: true }), set("reservation", "core:customer", { required: true }), set("variant", "attr:pack_size", { required: true, label: "العدد في الكرتونة" })],
      [add("receiving", "truck", "رقم الشاحنة", "text", { required: true }), add("receiving", "driver", "اسم السائق", "text", { sortOrder: 46 }), add("receiving", "imported", "بضاعة مستوردة", "boolean", { sortOrder: 47 }), add("receiving", "customs_no", "رقم البيان الجمركي", "text", { required: true, sortOrder: 48, rules: { format: "digits", ...yes("cf:imported") } }), add("reservation", "agent", "المندوب", "text", { required: true }), add("reservation", "route", "خط التوزيع", "text", { sortOrder: 46 })],
    ),
  },
  {
    id: "homeware", name: "أدوات منزلية", sector: "homeware", sites: ["homeware"],
    about: "لمحل طناجر وصحون وأدوات مطبخ وديكور: أطقم وألوان وقطع قابلة للكسر.",
    gains: ["المادة ومكان الاستخدام لكل منتج", "الأطقم تُجمع وتُفكّ بضغطة", "المكسور يُسجَّل بسببه", "اللون والسعة لكل نسخة"],
    tryIt: "أشّر «قابل للكسر» لتظهر طريقة التغليف.",
    snapshot: snapshot(
      [set("template", "attr:room", { required: true }), ...hide("template", "attr:power_watts", "attr:shelf_life_days"), ...hide("variant", "attr:dimensions", "attr:shipping_dimensions", "attr:shipping_weight_kg")],
      [add("template", "wrap", "طريقة التغليف", "select", { required: true, sortOrder: 112, options: ["كرتون مقوّى", "فلين", "ورق فقاعات"], rules: yes("attr:is_fragile") }), add("rma", "broken_where", "أين انكسرت", "select", { options: ["عند الزبون", "في الطريق", "في المحل"] })],
    ),
  },
  {
    id: "appliances", name: "أجهزة كهربائية منزلية", sector: "homeware", sites: ["homeware"],
    about: "لمحل برادات وغسالات وأفران وكهربائيات: كفالة وقدرة وتوصيل وتركيب.",
    gains: ["الكفالة والقدرة إلزاميتان", "عنوان التوصيل مع كل حجز", "موعد التركيب حين يحتاجه الجهاز", "كل جهاز برقمه التسلسلي"],
    tryIt: "أشّر «يحتاج تركيباً» لتظهر أجرة التركيب.",
    snapshot: snapshot(
      [set("template", "attr:power_watts", { required: true }), set("template", "attr:warranty_months", { required: true }), set("template", "attr:brand", { required: true }), ...hide("template", "attr:is_fragile", "attr:shelf_life_days"), set("template", "attr:material", { label: "نوع الجهاز" }), set("variant", "attr:capacity", { label: "السعة (لتر أو كغ)" })],
      [add("template", "install", "يحتاج تركيباً", "boolean", { sortOrder: 155 }), add("template", "install_fee", "أجرة التركيب", "number", { sortOrder: 156, rules: { min: 0, ...yes("cf:install") } }), add("reservation", "address", "عنوان التوصيل", "text", { required: true }), add("reservation", "phone", "هاتف الزبون", "text", { required: true, sortOrder: 46, rules: { format: "phone" } })],
    ),
  },
  {
    id: "furnishing", name: "مفروشات وديكور", sector: "homeware", sites: ["homeware"],
    about: "لمعرض مفروشات وسجاد وستائر: الأبعاد والتفصيل حسب الطلب وموعد التسليم.",
    gains: ["أبعاد كل قطعة إلزامية", "مدة التفصيل للقطع حسب الطلب", "موعد التسليم وعنوانه مع كل حجز", "اللون لكل نسخة"],
    tryIt: "أشّر «تفصيل حسب الطلب» لتظهر مدة التجهيز.",
    snapshot: snapshot(
      [set("template", "attr:room", { required: true, label: "الغرفة" }), ...hide("template", "attr:power_watts", "attr:shelf_life_days", "attr:is_fragile"), set("variant", "attr:dimensions", { required: true }), ...hide("variant", "attr:capacity")],
      [add("template", "custom_made", "تفصيل حسب الطلب", "boolean", { sortOrder: 125 }), add("template", "lead_days", "مدة التجهيز بالأيام", "integer", { required: true, sortOrder: 126, rules: { min: 1, max: 180, ...yes("cf:custom_made") } }), add("reservation", "deliver_on", "موعد التسليم", "date", { required: true }), add("reservation", "address", "عنوان التسليم", "text", { required: true, sortOrder: 46 })],
    ),
  },
];

export const galleryFor = (site: EditionId): readonly GalleryTemplate[] => GALLERY.filter((t) => t.sites.includes(site));
export const GALLERY_PREFIX = "gallery:";
