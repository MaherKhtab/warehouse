// قوالب المهن الجاهزة: تُعرض للزبائن في /templates، ويطبّقها مالك المنصة من غرفة التحكم بالاسم.
// كل ما فيها ميزات وخانات موجودة فعلاً في النظام. وحدة نقية: لا تُخزَّن في قاعدة البيانات، فتتحسّن مع كل نشر.
import type { FieldSetting, FormId } from "./customization";
import { canonicalSnapshot, type CustomizationSnapshot, type SnapshotCustomField } from "./customization-snapshot";
import type { EditionId } from "./editions";
import type { FeatureId } from "./features";
import type { FieldRules } from "./field-rules";
import { PART_FIELDS, PART_SETTINGS } from "./parts-sections";
import type { SectorId } from "./presets/types";

export interface GalleryTemplate {
  /** ثابت: جزء من الرابط الذي يُرسل للزبون (/templates/clothing). */
  readonly id: string;
  readonly name: string;
  /** لمن هذا القالب، بجملة. */
  readonly about: string;
  /** ما يستفيده صاحب المهنة (3–4 نقاط). */
  readonly gains: readonly string[];
  /** ما يجرّبه الزبون في النموذج ليرى الفرق. */
  readonly tryIt: string | null;
  /** ست خانات مملوءة بمثال من المهنة: «النموذج/الخانة» وقيمتها كما تُقرأ. للبطاقة المتحركة وصورة الغلاف. */
  readonly sample: readonly (readonly [field: `${FormId}/${string}`, value: string])[];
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

/** lead: خانات المهنة بعد الاسم مباشرة وبهذا الترتيب، ثم الخانات العامة. هي أول ما يكتبه صاحب المحل كل مرة. */
function snapshot(settings: readonly FieldSetting[], customFields: readonly SnapshotCustomField[], features: Partial<Record<FeatureId, boolean>> = {}, lead: Partial<Record<FormId, readonly string[]>> = {}) {
  const place = (form: FormId, id: string) => {
    const i = lead[form]?.indexOf(id) ?? -1;
    return i < 0 ? null : 11 + i;
  };
  const known = new Set(settings.map((x) => `${x.form}/${x.fieldKey}`));
  const moved = Object.entries(lead).flatMap(([form, ids]) => ids.filter((id) => !id.startsWith("cf:") && !known.has(`${form}/${id}`)).map((id) => set(form as FormId, id, {})));
  return canonicalSnapshot({
    settings: [...settings, ...moved].map((x) => ({ ...x, sortOrder: place(x.form, x.fieldKey) })),
    customFields: customFields.map((x) => ({ ...x, sortOrder: place(x.form, `cf:${x.key}`) ?? x.sortOrder })),
    features,
  });
}
/** «كفالة» هي الكلمة الدارجة عند الزبائن، والافتراضي «مدة الضمان». */
const warranty = (required = false) => set("template", "attr:warranty_months", { label: "مدة الكفالة", ...(required ? { required } : {}) });
const yes = (field: string): FieldRules => ({ when: { field, in: ["true"] } });

export const GALLERY: readonly GalleryTemplate[] = [
  {
    id: "clothing", name: "ألبسة وأحذية", sector: "warehouse", sites: ["warehouse", "accounting"],
    about: "لمحل أو مستودع ألبسة وأحذية: كل قطعة بمقاسها ولونها وموسمها.",
    gains: ["المقاس واللون إلزاميان، فلا قطعة بلا مقاس", "القسم والموسم لكل موديل", "سبب كل مرتجع محفوظ: مقاس، عيب، أو تبديل", "واجهة بسيطة بلا أدوات المستودعات الكبيرة"],
    tryIt: null,
    sample: [["template/core:name", "قميص كتان"], ["template/cf:department", "رجالي"], ["template/cf:season", "صيفي"], ["variant/attr:size", "L"], ["variant/attr:color", "أزرق سماوي"], ["rma/cf:return_kind", "تبديل مقاس"]],
    snapshot: snapshot(
      [...hide("template", "attr:part_number", "attr:storage", "attr:shelf_life_days", "attr:warranty_months"), set("template", "attr:manufacturer", { label: "بلد الصنع" }), set("template", "core:brand", { label: "الماركة" }), ...hide("variant", "attr:pack_size", "attr:shipping_dimensions", "attr:shipping_weight_kg"), set("variant", "attr:size", { label: "المقاس", required: true }), set("variant", "attr:color", { required: true })],
      [add("template", "department", "القسم", "select", { required: true, options: ["رجالي", "نسائي", "ولادي", "أحذية"] }), add("template", "season", "الموسم", "select", { options: ["صيفي", "شتوي", "كل المواسم"] }), add("rma", "return_kind", "نوع المرتجع", "select", { required: true, options: ["تبديل مقاس", "عيب", "إرجاع"] })],
      off(...HEAVY, "quarantine", "kits"),
      { template: ["cf:department", "cf:season", "core:brand"], variant: ["attr:size", "attr:color"] },
    ),
  },
  {
    id: "food", name: "مواد غذائية", sector: "warehouse", sites: ["warehouse", "accounting"],
    about: "لموزّع أو مستودع مواد غذائية: الصلاحية وظروف التخزين قبل كل شيء.",
    gains: ["ظروف التخزين ومدة الصلاحية إلزاميتان", "قوائم التجهيز تبدأ بالأقرب انتهاءً", "حرارة البضاعة عند الاستلام مسجّلة", "التالف يُعزل ولا يُباع بالخطأ"],
    tryIt: "اختر ظروف التخزين «مبرّدة» لتظهر درجة الحرارة المطلوبة.",
    sample: [["template/core:name", "جبنة بيضاء 400 غ"], ["template/attr:storage", "مبرّدة"], ["template/cf:keep_at", "4"], ["template/attr:shelf_life_days", "90"], ["template/cf:origin", "سوريا"], ["receiving/cf:arrival_temp", "5"]],
    snapshot: snapshot(
      [...hide("template", "attr:part_number", "attr:warranty_months"), set("template", "attr:storage", { required: true }), set("template", "attr:shelf_life_days", { required: true }), set("template", "attr:manufacturer", { label: "المنتج أو المستورد" }), ...hide("variant", "attr:color"), set("variant", "attr:size", { label: "الوزن أو الحجم" })],
      [add("template", "keep_at", "درجة الحرارة المطلوبة (°م)", "number", { required: true, rules: { min: -30, max: 25, when: { field: "attr:storage", in: ["cool"] } } }), add("template", "origin", "بلد المنشأ", "text"), add("receiving", "arrival_temp", "حرارة البضاعة عند الوصول (°م)", "number", { rules: { min: -40, max: 60 } })],
      off("dock", "cross_dock", "lpn", "waves", "slotting", "labor", "billing", "api", "kits"),
      { template: ["attr:storage", "cf:keep_at", "attr:shelf_life_days", "cf:origin"], variant: ["attr:size"] },
    ),
  },
  {
    id: "auto-parts", name: "قطع سيارات", sector: "warehouse", sites: ["warehouse", "accounting"],
    about: "لمحل قطع سيارات: رقم القطعة، ولأي سيارة تصلح، وجديدة أم مستعملة.",
    gains: ["رقم القطعة الأصلي إلزامي لكل صنف", "السيارة وسنوات الصنع لكل قطعة", "للمستعمل خانة تصف حالته", "كفالة القطعة بالأشهر"],
    tryIt: "اختر حالة القطعة «مستعملة» لتظهر خانة وصف حالتها.",
    sample: [["template/core:name", "فحمات فرام أمامية"], ["template/attr:part_number", "04465-0K240"], ["template/cf:car", "تويوتا هايلوكس"], ["template/cf:year_from", "2016"], ["template/cf:condition", "مستعملة"], ["template/cf:wear", "سماكة 70%"]],
    snapshot: snapshot(
      [set("template", "attr:part_number", { label: "رقم القطعة الأصلي (OEM)", required: true }), warranty(), ...hide("template", "attr:storage", "attr:shelf_life_days"), set("template", "attr:manufacturer", { label: "المنشأ" }), set("template", "core:brand", { label: "ماركة القطعة" }), ...hide("variant", "attr:pack_size", "attr:shipping_dimensions", "attr:shipping_weight_kg")],
      [
        add("template", "car", "السيارة", "text", { required: true, rules: { min: 2 } }),
        add("template", "year_from", "من سنة", "integer", { rules: { min: 1950, max: 2035 } }),
        add("template", "year_to", "إلى سنة", "integer", { rules: { min: 1950, max: 2035 } }),
        add("template", "condition", "حالة القطعة", "select", { required: true, options: ["جديدة", "مستعملة", "مجدّدة"] }),
        add("template", "wear", "وصف الحالة", "text", { required: true, rules: { when: { field: "cf:condition", in: ["مستعملة", "مجدّدة"] } } }),
        add("reservation", "chassis", "رقم الشاسيه", "text", { rules: { min: 6, max: 17, format: "latin" } }),
      ],
      off(...HEAVY, "quarantine"),
      { template: ["attr:part_number", "cf:car", "cf:year_from", "cf:year_to", "cf:condition", "cf:wear"] },
    ),
  },
  {
    id: "moto-parts", name: "قطع درجات نارية", sector: "warehouse", sites: ["warehouse", "accounting"],
    about: "لمحل قطع الدراجات النارية: كهربا وميكانيك وإكسسوارات وقطع خارجية، ولكل قسم خاناته.",
    gains: ["أربعة أقسام، وكل قسم يسأل عن خاناته وحدها", "رقم القطعة والدراجة وسعة محركها وسنواتها في بحث واحد", "جهة التركيب وحالة الدهان للقطع الخارجية", "الفولتية والأمبير وأصلية أم تجارية لقطع الكهربا"],
    tryIt: "اختر القسم «قطع خارجية» لتظهر الجهة وحالة الدهان، ثم بدّله إلى «كهربا».",
    sample: [["template/core:name", "رفرف أمامي"], ["template/cf:part_section", "قطع خارجية"], ["template/cf:body_kind", "رفرف"], ["template/cf:car_model", "CG125"], ["template/cf:placement", "أمامي"], ["template/cf:paint", "بحاجة دهان"]],
    snapshot: canonicalSnapshot({ settings: PART_SETTINGS, customFields: PART_FIELDS, features: off(...HEAVY, "quarantine") }),
  },
  {
    id: "phones", name: "موبايلات وإلكترونيات", sector: "warehouse", sites: ["warehouse", "accounting"],
    about: "لمحل أجهزة وإكسسوارات: كل جهاز برقمه التسلسلي وكفالته وحالته.",
    gains: ["الكفالة وحالة الجهاز لكل صنف", "رقم البيان الجمركي للمجمرك فقط", "تتبّع كل جهاز برقمه التسلسلي", "وصف العطل محفوظ مع كل مرتجع"],
    tryIt: "أشّر «مجمرك» لتظهر خانة رقم البيان.",
    sample: [["template/core:name", "هاتف ذكي 5G"], ["template/attr:part_number", "A256E"], ["variant/attr:size", "256 غيغا"], ["template/cf:device_state", "مستعمل"], ["template/cf:customs", "نعم"], ["template/cf:customs_no", "7421053"]],
    snapshot: snapshot(
      [...hide("template", "attr:storage", "attr:shelf_life_days"), set("template", "attr:part_number", { label: "رقم الموديل", required: true }), warranty(), set("template", "attr:manufacturer", { label: "الشركة" }), ...hide("variant", "attr:pack_size", "attr:shipping_dimensions", "attr:shipping_weight_kg"), set("variant", "attr:size", { label: "الذاكرة أو السعة" }), set("variant", "attr:color", { required: true })],
      [add("template", "device_state", "حالة الجهاز", "select", { required: true, options: ["جديد", "مستعمل", "مجدّد"] }), add("template", "customs", "مجمرك", "boolean"), add("template", "customs_no", "رقم البيان الجمركي", "text", { required: true, rules: { format: "digits", ...yes("cf:customs") } }), add("rma", "fault", "وصف العطل", "text", { required: true })],
      off(...HEAVY, "quarantine", "kits"),
      { template: ["attr:part_number", "cf:device_state", "cf:customs", "cf:customs_no", "attr:warranty_months"], variant: ["attr:size", "attr:color"] },
    ),
  },
  {
    id: "building", name: "مواد بناء وعدد", sector: "warehouse", sites: ["warehouse", "accounting"],
    about: "لمحل مواد بناء وكهرباء وصحية وعدد: بالمتر والكيلو والقطعة، ومع حجوزات الورش.",
    gains: ["بيع بالمتر والكيلو والقطعة", "الحجز باسم المتعهد وموقع الورشة", "القياس إلزامي لكل صنف", "نسبة امتلاء كل مكان تخزين أمامك"],
    tryIt: null,
    sample: [["template/core:name", "كبل نحاس"], ["template/cf:section", "كهرباء"], ["variant/attr:size", "2.5 مم²"], ["template/core:unit", "متر"], ["reservation/cf:contractor", "أبو خالد"], ["reservation/cf:site", "المزة، بناء 12"]],
    snapshot: snapshot(
      [...hide("template", "attr:storage", "attr:shelf_life_days"), set("template", "attr:part_number", { label: "رقم الصنف عند المصنع" }), set("variant", "attr:size", { label: "القياس", required: true }), ...hide("variant", "attr:shipping_dimensions")],
      [add("template", "section", "القسم", "select", { required: true, options: ["كهرباء", "صحية", "عدد يدوية", "دهان", "حديد وإسمنت"] }), add("reservation", "contractor", "اسم المتعهد", "text"), add("reservation", "site", "موقع الورشة", "text", { required: true })],
      off("dock", "cross_dock", "lpn", "waves", "putaway", "slotting", "labor", "packing", "billing", "api", "quarantine"),
      { template: ["cf:section", "core:unit"], variant: ["attr:size"] },
    ),
  },
  {
    id: "beauty", name: "عطور وتجميل", sector: "warehouse", sites: ["warehouse", "accounting"],
    about: "لمحل عطور ومستحضرات تجميل: الحجم واللون والصلاحية، والأصلي من غيره.",
    gains: ["مدة الصلاحية إلزامية", "أصلي أو تركيب، مذكور لكل صنف", "اللون أو الدرجة والحجم لكل نسخة", "قوائم التجهيز تبدأ بالأقرب انتهاءً"],
    tryIt: "اختر «تركيب» لتظهر نسبة الزيت.",
    sample: [["template/core:name", "عطر خشبي"], ["template/core:brand", "خلطة المحل"], ["template/cf:origin_kind", "تركيب"], ["template/cf:oil", "30"], ["variant/attr:size", "50"], ["template/attr:shelf_life_days", "720"]],
    snapshot: snapshot(
      [...hide("template", "attr:part_number", "attr:storage", "attr:warranty_months"), set("template", "attr:shelf_life_days", { required: true }), set("template", "core:brand", { label: "الماركة", required: true }), set("template", "attr:manufacturer", { label: "المنشأ" }), ...hide("variant", "attr:pack_size", "attr:shipping_dimensions", "attr:shipping_weight_kg"), set("variant", "attr:size", { label: "الحجم (مل)", required: true }), set("variant", "attr:color", { label: "اللون أو الدرجة" })],
      [add("template", "origin_kind", "النوع", "select", { required: true, options: ["أصلي", "تركيب"] }), add("template", "oil", "نسبة الزيت %", "integer", { required: true, rules: { min: 1, max: 100, when: { field: "cf:origin_kind", in: ["تركيب"] } } })],
      off(...HEAVY, "quarantine"),
      { template: ["core:brand", "cf:origin_kind", "cf:oil", "attr:shelf_life_days"], variant: ["attr:size", "attr:color"] },
    ),
  },
  {
    id: "distribution", name: "شركة توزيع", sector: "warehouse", sites: ["warehouse"],
    about: "لشركة استيراد أو توزيع: شاحنات وطبليات وطلبات كثيرة في اليوم.",
    gains: ["كل أدوات المستودع مفتوحة", "الشاحنة والسائق مع كل أمر استلام", "رقم البيان الجمركي للمستورد", "المندوب وخط التوزيع مع كل حجز"],
    tryIt: "أشّر «بضاعة مستوردة» لتظهر خانة رقم البيان الجمركي.",
    sample: [["receiving/core:supplier", "معمل الشهباء"], ["receiving/cf:truck", "214573"], ["receiving/cf:driver", "سامر"], ["receiving/cf:imported", "نعم"], ["receiving/cf:customs_no", "88120"], ["reservation/cf:route", "خط الساحل"]],
    snapshot: snapshot(
      [set("receiving", "core:supplier", { required: true }), set("receiving", "core:expected_on", { required: true }), set("reservation", "core:customer", { required: true }), set("variant", "attr:pack_size", { required: true, label: "العدد في الكرتونة" })],
      [add("receiving", "truck", "رقم الشاحنة", "text", { required: true }), add("receiving", "driver", "اسم السائق", "text", { sortOrder: 46 }), add("receiving", "imported", "بضاعة مستوردة", "boolean", { sortOrder: 47 }), add("receiving", "customs_no", "رقم البيان الجمركي", "text", { required: true, sortOrder: 48, rules: { format: "digits", ...yes("cf:imported") } }), add("reservation", "agent", "المندوب", "text", { required: true }), add("reservation", "route", "خط التوزيع", "text", { sortOrder: 46 })],
    ),
  },
  {
    id: "homeware", name: "أدوات منزلية", sector: "homeware", sites: ["homeware"],
    about: "لمحل طناجر وصحون وأدوات مطبخ وديكور: أطقم وألوان وقطع قابلة للكسر.",
    gains: ["المادة ومكان الاستخدام لكل منتج", "الأطقم تُجمع وتُفكّ بضغطة", "المكسور يُسجَّل ومعه أين انكسر", "اللون والسعة لكل نسخة"],
    tryIt: "أشّر «قابل للكسر» لتظهر طريقة التغليف.",
    sample: [["template/core:name", "طقم كاسات 6 قطع"], ["template/attr:material", "كريستال"], ["template/attr:room", "مطبخ"], ["variant/attr:color", "شفاف"], ["template/attr:is_fragile", "نعم"], ["template/cf:wrap", "فلين"]],
    snapshot: snapshot(
      [set("template", "attr:room", { required: true }), ...hide("template", "attr:power_watts", "attr:shelf_life_days"), ...hide("variant", "attr:dimensions", "attr:shipping_dimensions", "attr:shipping_weight_kg")],
      [add("template", "wrap", "طريقة التغليف", "select", { required: true, options: ["كرتون مقوّى", "فلين", "ورق فقاعات"], rules: yes("attr:is_fragile") }), add("rma", "broken_where", "أين انكسرت", "select", { options: ["عند الزبون", "في الطريق", "في المحل"] })],
      {},
      { template: ["attr:material", "attr:room", "attr:is_fragile", "cf:wrap"], variant: ["attr:color", "attr:capacity"] },
    ),
  },
  {
    id: "appliances", name: "أجهزة كهربائية منزلية", sector: "homeware", sites: ["homeware"],
    about: "لمحل برادات وغسالات وأفران وكهربائيات: كفالة وقدرة وتوصيل وتركيب.",
    gains: ["الكفالة والقدرة إلزاميتان", "عنوان التوصيل مع كل حجز", "أجرة التركيب للجهاز الذي يحتاجه", "كل جهاز برقمه التسلسلي"],
    tryIt: "أشّر «يحتاج تركيباً» لتظهر أجرة التركيب.",
    sample: [["template/core:name", "غسالة أوتوماتيك"], ["template/attr:power_watts", "2100"], ["template/attr:warranty_months", "24"], ["variant/attr:capacity", "8 كغ"], ["template/cf:install", "نعم"], ["template/cf:install_fee", "750"]],
    snapshot: snapshot(
      [set("template", "attr:power_watts", { required: true }), warranty(true), set("template", "attr:brand", { required: true }), ...hide("template", "attr:is_fragile", "attr:shelf_life_days"), set("template", "attr:material", { label: "نوع الجهاز" }), set("variant", "attr:capacity", { label: "السعة (لتر أو كغ)" })],
      [add("template", "install", "يحتاج تركيباً", "boolean"), add("template", "install_fee", "أجرة التركيب", "number", { rules: { min: 0, ...yes("cf:install") } }), add("reservation", "address", "عنوان التوصيل", "text", { required: true }), add("reservation", "phone", "هاتف الزبون", "text", { required: true, sortOrder: 46, rules: { format: "phone" } })],
      {},
      { template: ["attr:brand", "attr:material", "attr:power_watts", "attr:warranty_months", "cf:install", "cf:install_fee"], variant: ["attr:capacity", "attr:color"] },
    ),
  },
  {
    id: "furnishing", name: "مفروشات وديكور", sector: "homeware", sites: ["homeware"],
    about: "لمعرض مفروشات وسجاد وستائر: الأبعاد والتفصيل حسب الطلب وموعد التسليم.",
    gains: ["أبعاد كل قطعة إلزامية", "مدة التفصيل للقطع حسب الطلب", "موعد التسليم وعنوانه مع كل حجز", "اللون لكل نسخة"],
    tryIt: "أشّر «تفصيل حسب الطلب» لتظهر مدة التجهيز.",
    sample: [["template/core:name", "كنبة زاوية"], ["template/attr:room", "صالة"], ["variant/attr:dimensions", "280 × 90 × 85"], ["reservation/cf:address", "حلب، الفرقان"], ["template/cf:custom_made", "نعم"], ["template/cf:lead_days", "21"]],
    snapshot: snapshot(
      [set("template", "attr:room", { required: true, label: "الغرفة" }), ...hide("template", "attr:power_watts", "attr:shelf_life_days", "attr:is_fragile"), set("variant", "attr:dimensions", { required: true }), ...hide("variant", "attr:capacity")],
      [add("template", "custom_made", "تفصيل حسب الطلب", "boolean"), add("template", "lead_days", "مدة التجهيز بالأيام", "integer", { required: true, rules: { min: 1, max: 180, ...yes("cf:custom_made") } }), add("reservation", "deliver_on", "موعد التسليم", "date", { required: true }), add("reservation", "address", "عنوان التسليم", "text", { required: true, sortOrder: 46 })],
      {},
      { template: ["attr:room", "attr:material", "cf:custom_made", "cf:lead_days"], variant: ["attr:color", "attr:dimensions"] },
    ),
  },
];

export const galleryFor = (site: EditionId): readonly GalleryTemplate[] => GALLERY.filter((t) => t.sites.includes(site));
export const GALLERY_PREFIX = "gallery:";
