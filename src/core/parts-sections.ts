// أقسام محل قطع الدراجات النارية الأربعة وخانات كل قسم: تظهر خانات القسم المختار وحدها.
// وحدة نقية، مصدر واحد لبطاقة القطعة والبيع السريع والاستيراد (مركز الهادي)، ولقالب «قطع درجات نارية» في القوالب.
// مفاتيح الخانات (car_make…) ثابتة بعد أول نشر: البيانات مربوطة بها، والاسم الظاهر وحده يتغير.
import type { CustomFieldType, FieldSetting, FormId } from "./customization";
import type { SnapshotCustomField } from "./customization-snapshot";
import type { FieldRules } from "./field-rules";

export const PART_SECTIONS = ["كهربا", "ميكانيك", "إكسسوارات وزينة", "قطع خارجية"] as const;
export type PartSection = (typeof PART_SECTIONS)[number];
const [ELECTRICAL, MECHANICAL, TRIM, BODY] = PART_SECTIONS;
export const isPartSection = (v: unknown): v is PartSection => (PART_SECTIONS as readonly unknown[]).includes(v);

/** مفتاح خانة القسم في بطاقة القطعة. */
export const SECTION_KEY = "part_section";
const inSection = (...s: PartSection[]): FieldRules => ({ when: { field: `cf:${SECTION_KEY}`, in: s } });
const years = { min: 1950, max: 2035 };

let order = 11;
function field(key: string, label: string, type: CustomFieldType, rules?: FieldRules, options: readonly string[] = []): SnapshotCustomField {
  return { form: "template", key, label, type, required: false, options: options.map((v) => ({ value: v, label: v })), sortOrder: order++, active: true, rules };
}

/** بترتيب ظهورها. لا شيء منها إلزامي: الناقص يُكمَل لاحقاً ولا يوقف بيعاً ولا استيراداً. */
export const PART_FIELDS: readonly SnapshotCustomField[] = [
  field(SECTION_KEY, "قسم القطعة", "select", undefined, PART_SECTIONS),
  field("body_kind", "نوع القطعة", "select", inSection(BODY), ["مرايا", "إضاءة", "رفرف", "خزان وقود", "بلاستيك وكسوة", "مقعد", "شبك", "واقي صدمات", "زجاج أمامي", "عادم", "غير ذلك"]),
  field("trim_kind", "نوع الإكسسوار", "text", inSection(TRIM)),
  field("car_make", "ماركة الدراجة", "text", inSection(ELECTRICAL, MECHANICAL, BODY)),
  field("car_model", "الموديل", "text", inSection(ELECTRICAL, MECHANICAL, BODY)),
  field("engine_cc", "سعة المحرك (CC)", "text", inSection(ELECTRICAL, MECHANICAL, BODY)),
  field("year_from", "من سنة", "integer", { ...inSection(ELECTRICAL, MECHANICAL, BODY), ...years }),
  field("year_to", "إلى سنة", "integer", { ...inSection(ELECTRICAL, MECHANICAL, BODY), ...years }),
  field("voltage", "الفولتية", "text", inSection(ELECTRICAL)),
  field("amperage", "الأمبير", "text", inSection(ELECTRICAL)),
  field("grade", "أصلية أم تجارية", "select", inSection(ELECTRICAL), ["أصلية", "تجارية"]),
  field("placement", "جهة التركيب", "select", inSection(MECHANICAL, BODY), ["أمامي", "خلفي", "يمين", "يسار", "أمامي يمين", "أمامي يسار", "خلفي يمين", "خلفي يسار"]),
  field("engine_no", "رقم المحرك", "text", inSection(MECHANICAL)),
  field("chassis_no", "رقم الشاسيه", "text", inSection(MECHANICAL)),
  field("condition", "حالة القطعة", "select", inSection(MECHANICAL), ["جديدة", "مستعملة", "مجدّدة"]),
  field("paint", "حالة الدهان", "select", inSection(BODY), ["مدهونة", "بحاجة دهان", "دهان وكالة"]),
  field("finish", "اللون أو الخامة", "text", inSection(TRIM)),
  field("trim_size", "المقاس أو الإصدار", "text", inSection(TRIM)),
  field("fit", "التوافق", "select", inSection(TRIM), ["عام لكل الدراجات", "مخصص لدراجة"]),
  // تتبع القسم لا «التوافق»: النظام لا يقبل شرطاً على خانة هي نفسها مشروطة
  field("fit_car", "لأي دراجة (إن كان مخصصاً)", "text", inSection(TRIM)),
];

/** الإصدار 1.0.0 كُتب للسيارات: ما اختير من قوائمه يُنقل إلى مقابله، فلا تبقى قيمة خارج القائمة. */
export const RENAMED_VALUES: readonly (readonly [key: string, from: string, to: string])[] = [
  ["body_kind", "صدام", "واقي صدمات"],
  ["body_kind", "باب", "غير ذلك"],
  ["body_kind", "غطاء محرك", "غير ذلك"],
  ["body_kind", "زجاج", "زجاج أمامي"],
  ["fit", "عام لكل السيارات", "عام لكل الدراجات"],
  ["fit", "مخصص لسيارة", "مخصص لدراجة"],
];

const setting = (form: FormId, fieldKey: string, x: Partial<FieldSetting>): FieldSetting => ({ form, fieldKey, hidden: false, required: null, label: null, sortOrder: null, ...x });
const hidden = (form: FormId, ...keys: string[]) => keys.map((k) => setting(form, k, { hidden: true }));

/** الخانات العامة: رقم القطعة أولاً، وما لا معنى له في محل قطع يُخفى. */
export const PART_SETTINGS: readonly FieldSetting[] = [
  setting("template", "attr:part_number", { label: "رقم القطعة (OEM)", sortOrder: 12 }),
  setting("template", "core:brand", { label: "ماركة القطعة" }),
  setting("template", "attr:manufacturer", { label: "المنشأ" }),
  setting("template", "attr:warranty_months", { label: "مدة الكفالة" }),
  ...hidden("template", "attr:storage", "attr:shelf_life_days"),
  ...hidden("variant", "attr:pack_size", "attr:shipping_dimensions", "attr:shipping_weight_kg", "attr:size", "attr:color"),
];
