// تخصيص النماذج لكل متجر (مالك المنصة فقط): سجل الخانات القابلة للتخصيص، قواعد الحماية،
// ودمج إعدادات المتجر مع الافتراضي. وحدة نقية بلا قاعدة بيانات: تستخدمها الواجهة (رسم النموذج)
// والخادم (التحقق قبل الكتابة) ولوحة /admin (ما يُسمح بتغييره) — مصدر حقيقة واحد.
//
// الحماية:
//   - الخانات الهيكلية (الاسم، الرمز، الوحدة، النوع) لا تُخفى ولا تصبح اختيارية.
//   - الخانات المحاسبية (السعر والتكلفة) لا تُخفى: محرك التقييم (AVCO) والقيود تعتمد عليها.
//   - محاور مصفوفة النسخ (المقاس، اللون) لا تُخفى ولا تصبح اختيارية: توليد الرموز يعتمد عليها.
//   - التسمية والترتيب مسموحان لكل الخانات.
import { TERMS } from "./edition";
import type { FeatureId } from "./features";
import { isShown, parseRules, ruleError, type FieldRules } from "./field-rules";
import { coerceField, isEmptyValue, validateAttributes } from "./presets/validate";
import type { FieldDef, FieldLevel, SectorPreset } from "./presets/types";

export type FormId = "template" | "variant" | "location" | "receiving" | "reservation" | "rma";
export const FORM_IDS: readonly FormId[] = ["template", "variant", "location", "receiving", "reservation", "rma"];

export const FORM_LABELS: Readonly<Record<FormId, string>> = {
  template: "نموذج الصنف",
  variant: "نموذج النسخة",
  location: "نموذج الموقع",
  receiving: "نموذج أمر الاستلام",
  reservation: "نموذج الحجز",
  rma: "نموذج المرتجع",
};

/** نماذج المستندات تتبع ميزة: لا تُعرض للتخصيص في موقع لا يملكها. */
export const FORM_FEATURES: Readonly<Partial<Record<FormId, FeatureId>>> = { receiving: "inbound", reservation: "reservations", rma: "returns" };

export function isFormId(v: unknown): v is FormId {
  return typeof v === "string" && (FORM_IDS as readonly string[]).includes(v);
}

/** مستوى خصائص القطاع المقابل للنموذج (للصنف والنسخة فقط). */
export function formLevel(form: FormId): FieldLevel | null {
  return form === "template" || form === "variant" ? form : null;
}

// ── الخانات الأساسية (أعمدة صلبة) ──

export type ProtectionReason = "structural" | "accounting" | "matrix";

export const PROTECTION_LABELS: Readonly<Record<ProtectionReason, string>> = {
  structural: "خانة هيكلية: لا تُخفى ولا تصبح اختيارية",
  accounting: "خانة محاسبية: لا تُخفى (التقييم والقيود يعتمدان عليها)",
  matrix: "محور مصفوفة النسخ: لا يُخفى ولا يصبح اختيارياً",
};

export interface CoreFieldDef {
  readonly key: string;
  readonly label: string;
  readonly required: boolean;
  readonly protection?: ProtectionReason;
}

export const CORE_FIELDS: Readonly<Record<FormId, readonly CoreFieldDef[]>> = {
  template: [
    { key: "name", label: "اسم الصنف", required: true, protection: "structural" },
    { key: "category", label: "الفئة", required: false },
    { key: "brand", label: "العلامة التجارية", required: false },
    { key: "unit", label: "الوحدة", required: true, protection: "structural" },
    { key: "base_price", label: "السعر الأساسي", required: false, protection: "accounting" },
    { key: "base_cost", label: "التكلفة الأساسية", required: false, protection: "accounting" },
  ],
  variant: [
    { key: "sku", label: "الرمز (SKU)", required: true, protection: "structural" },
    { key: "barcode", label: "الباركود", required: false },
    { key: "price", label: "السعر", required: false, protection: "accounting" },
    { key: "cost", label: "التكلفة", required: false, protection: "accounting" },
    { key: "reorder_point", label: "حد إعادة الطلب", required: false },
  ],
  location: [
    { key: "parent_id", label: "الموقع الأب", required: false },
    { key: "code", label: "الرمز", required: true, protection: "structural" },
    { key: "kind", label: "النوع", required: true, protection: "structural" },
    { key: "name", label: "الاسم", required: true, protection: "structural" },
  ],
  // المستندات: السطور (الأصناف والكميات) ليست خانات، فلا تُخصَّص
  receiving: [
    { key: "reference", label: "رقم الأمر", required: true, protection: "structural" },
    { key: "expected_on", label: "تاريخ الوصول المتوقع", required: false },
    { key: "supplier", label: "المورد", required: false },
  ],
  reservation: [
    { key: "order_ref", label: "رقم الطلب", required: true, protection: "structural" },
    { key: "customer", label: "العميل", required: false },
  ],
  rma: [
    { key: "reference", label: "رقم المرتجع", required: true, protection: "structural" },
    { key: "customer", label: "العميل", required: false },
    { key: "reason", label: "السبب", required: false },
  ],
};

/** خانات أساسية نصية أو معدودة تصلح شرطاً لظهور غيرها (اسم حقلها في النموذج = مفتاحها). */
export const CONDITION_CORE: readonly string[] = ["category", "brand", "kind", "supplier", "reason"];

// ── بيانات التخصيص كما تُخزَّن ──

export interface FieldSetting {
  readonly form: FormId;
  /** core:<مفتاح> أو attr:<مفتاح> */
  readonly fieldKey: string;
  readonly hidden: boolean;
  readonly required: boolean | null;
  readonly label: string | null;
  readonly sortOrder: number | null;
}

export type CustomFieldType = "text" | "number" | "integer" | "date" | "select" | "boolean";
export const CUSTOM_FIELD_TYPES: readonly CustomFieldType[] = ["text", "number", "integer", "date", "select", "boolean"];
export const CUSTOM_FIELD_TYPE_LABELS: Readonly<Record<CustomFieldType, string>> = {
  text: "نص",
  number: "رقم عشري",
  integer: "عدد صحيح",
  date: "تاريخ",
  select: "قائمة اختيار",
  boolean: "نعم / لا",
};

export function isCustomFieldType(v: unknown): v is CustomFieldType {
  return typeof v === "string" && (CUSTOM_FIELD_TYPES as readonly string[]).includes(v);
}

export interface CustomFieldDef {
  readonly id: string;
  readonly form: FormId;
  readonly key: string;
  readonly label: string;
  readonly type: CustomFieldType;
  readonly required: boolean;
  readonly options: readonly { value: string; label: string }[];
  readonly sortOrder: number;
  readonly active: boolean;
  /** حدود القيمة وصيغتها وشرط ظهور الخانة (غائب = بلا قواعد). */
  readonly rules?: FieldRules;
}

export interface TenantCustomization {
  readonly settings: readonly FieldSetting[];
  readonly customFields: readonly CustomFieldDef[];
}

export const EMPTY_CUSTOMIZATION: TenantCustomization = { settings: [], customFields: [] };

export const CUSTOM_KEY_RE = /^[a-z][a-z0-9_]{1,40}$/;
export const LABEL_MAX = 60;

// ── الدمج: الخانة الفعلية بعد تطبيق إعدادات المتجر ──

export type FieldSource = "core" | "attr" | "custom";

export interface ResolvedField {
  /** core:name | attr:size | cf:<key> — فريد داخل النموذج. */
  readonly id: string;
  readonly source: FieldSource;
  readonly key: string;
  readonly label: string;
  readonly defaultLabel: string;
  readonly required: boolean;
  readonly defaultRequired: boolean;
  readonly hidden: boolean;
  readonly order: number;
  readonly defaultOrder: number;
  readonly canHide: boolean;
  readonly canToggleRequired: boolean;
  readonly protection?: ProtectionReason;
  /** تعريف الإدخال (خصائص القطاع والخانات المخصصة). */
  readonly def?: FieldDef;
  /** للخانات المخصصة فقط. */
  readonly custom?: CustomFieldDef;
}

interface BaseField {
  id: string;
  source: FieldSource;
  key: string;
  label: string;
  required: boolean;
  order: number;
  canHide: boolean;
  canToggleRequired: boolean;
  protection?: ProtectionReason;
  def?: FieldDef;
  custom?: CustomFieldDef;
}

function coreBase(form: FormId): BaseField[] {
  return CORE_FIELDS[form].map((f, i) => ({
    id: `core:${f.key}`,
    source: "core",
    key: f.key,
    label: f.label,
    required: f.required,
    order: (i + 1) * 10,
    canHide: f.protection === undefined,
    canToggleRequired: f.protection !== "structural",
    protection: f.protection,
  }));
}

/** خصائص القطاع للنموذج (اتحاد قطاعات المتجر، بلا تكرار، والمعطّلة بميزة القطاع مستبعدة). */
function attrBase(form: FormId, presets: readonly SectorPreset[]): BaseField[] {
  const level = formLevel(form);
  if (!level) return [];
  const out: BaseField[] = [];
  const seen = new Set<string>();
  for (const preset of presets) {
    for (const f of preset.fields) {
      if (f.level !== level || seen.has(f.key)) continue;
      if (f.feature && !preset.features[f.feature]) continue;
      seen.add(f.key);
      const axis = preset.features.variantMatrix && preset.variantAxes.includes(f.key);
      out.push({
        id: `attr:${f.key}`,
        source: "attr",
        key: f.key,
        label: f.label,
        required: Boolean(f.required),
        order: 100 + out.length * 10,
        canHide: !axis,
        canToggleRequired: !axis && f.type !== "boolean",
        protection: axis ? "matrix" : undefined,
        def: f,
      });
    }
  }
  return out;
}

export function customFieldDef(cf: CustomFieldDef): FieldDef {
  return {
    key: cf.key,
    label: cf.label,
    type: cf.type === "select" ? "enum" : cf.type,
    level: cf.form === "variant" ? "variant" : "template",
    required: cf.required,
    maxLength: cf.type === "text" ? 500 : undefined,
    options: cf.type === "select" ? cf.options : undefined,
  };
}

function customBase(form: FormId, c: TenantCustomization): BaseField[] {
  return c.customFields
    .filter((cf) => cf.form === form && cf.active)
    .map((cf) => ({
      id: `cf:${cf.key}`,
      source: "custom",
      key: cf.key,
      label: cf.label,
      required: cf.required,
      order: cf.sortOrder,
      canHide: false, // الخانة المخصصة تُؤرشف بدل الإخفاء
      canToggleRequired: cf.type !== "boolean",
      def: customFieldDef(cf),
      custom: cf,
    }));
}

/**
 * كل خانات النموذج بعد تطبيق إعدادات المتجر، مرتبة. تشمل المخفية (للوحة الإدارة)؛
 * استخدم visibleFields للنماذج. أي إعداد يخالف الحماية يُتجاهل هنا أيضاً (دفاع ثانٍ بعد لوحة الإدارة).
 */
export function resolveForm(form: FormId, presets: readonly SectorPreset[], c: TenantCustomization): ResolvedField[] {
  const settings = new Map(c.settings.filter((s) => s.form === form).map((s) => [s.fieldKey, s]));
  const base = [...coreBase(form), ...attrBase(form, presets), ...customBase(form, c)];
  return base
    .map((b): ResolvedField => {
      const s = b.source === "custom" ? undefined : settings.get(b.id);
      const hidden = Boolean(s?.hidden) && b.canHide;
      const required = hidden ? false : b.canToggleRequired && s?.required != null ? s.required : b.required;
      const label = s?.label?.trim() ? s.label.trim() : b.label;
      const order = s?.sortOrder ?? b.order;
      const def = b.def ? { ...b.def, label, required } : undefined;
      return {
        id: b.id,
        source: b.source,
        key: b.key,
        label,
        defaultLabel: b.label,
        required,
        defaultRequired: b.required,
        hidden,
        order,
        defaultOrder: b.order,
        canHide: b.canHide,
        canToggleRequired: b.canToggleRequired,
        protection: b.protection,
        def,
        custom: b.custom,
      };
    })
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export function visibleFields(fields: readonly ResolvedField[]): ResolvedField[] {
  return fields.filter((f) => !f.hidden);
}

/** خانة أساسية بعد التخصيص (للنماذج والخادم). */
export function coreField(fields: readonly ResolvedField[], key: string): ResolvedField | undefined {
  return fields.find((f) => f.source === "core" && f.key === key);
}

/**
 * نسخة من preset القطاع بعد تخصيص المتجر لمستوى واحد: التسمية والإلزام والترتيب حسب المتجر.
 * الخاصية المخفية تبقى معرّفة واختيارية (لا تُرسم في النموذج، وقيمتها من مصدر داخلي تُقبل).
 */
export function customizePreset(preset: SectorPreset, level: FieldLevel, c: TenantCustomization): SectorPreset {
  const resolved = resolveForm(level, [preset], c).filter((f) => f.source === "attr");
  const byKey = new Map(resolved.map((f) => [f.key, f]));
  const fields: FieldDef[] = [];
  for (const f of preset.fields) {
    if (f.level !== level) {
      fields.push(f);
      continue;
    }
    const r = byKey.get(f.key);
    if (!r) {
      fields.push(f); // معطّل بميزة القطاع: يبقى كما هو ليرفضه التحقق برسالته المعتادة
      continue;
    }
    fields.push({ ...f, label: r.label, required: r.required });
  }
  const order = new Map(resolved.map((f) => [f.key, f.order]));
  const own = fields.filter((f) => f.level === level).sort((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0));
  return { ...preset, fields: [...fields.filter((f) => f.level !== level), ...own] };
}

/** تحقق خصائص القطاع بعد تخصيص المتجر. */
export function validateCustomizedAttributes(preset: SectorPreset, level: FieldLevel, c: TenantCustomization, input: unknown) {
  return validateAttributes(customizePreset(preset, level, c), level, input);
}

// ── قيم الخانات المخصصة ──

export type CustomValue = string | number | boolean;
export type CustomValues = Readonly<Record<string, CustomValue>>;

export interface CustomValueIssue {
  readonly key: string;
  readonly message: string;
}

/**
 * يتحقق من قيم الخانات المخصصة لنموذج (المفتاح = key الخانة). يرفض أي مفتاح غير معرّف أو مؤرشف،
 * ويفرض الإلزام والنوع والخيارات. الفارغ = غير موجود (يُحذف عند التعديل).
 */
export function validateCustomValues(
  form: FormId,
  c: TenantCustomization,
  input: unknown,
  opts: {
    partial?: boolean;
    /** قيم خانات السجل الأخرى بمعرّفاتها (core:category، attr:season) لشروط الظهور. */
    record?: Readonly<Record<string, unknown>>;
  } = {},
): { ok: true; value: Record<string, CustomValue | null> } | { ok: false; issues: CustomValueIssue[] } {
  const raw = typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const fields = c.customFields.filter((f) => f.form === form && f.active);
  const issues: CustomValueIssue[] = [];
  const value: Record<string, CustomValue | null> = {};
  for (const key of Object.keys(raw)) {
    if (!fields.some((f) => f.key === key)) issues.push({ key, message: "خانة مخصصة غير معروفة لهذا النموذج" });
  }
  const values = { ...opts.record, ...Object.fromEntries(fields.map((f) => [`cf:${f.key}`, raw[f.key]])) };
  for (const f of fields) {
    // لم يتحقق شرط ظهورها: ليست إلزامية، وما أُرسل لها (بقي في النموذج) يُسقط
    if (!isShown(f.rules, values)) {
      if (f.key in raw) value[f.key] = null;
      continue;
    }
    const v = raw[f.key];
    if (isEmptyValue(v) || (f.type === "boolean" && v === false)) {
      if (f.required && !(opts.partial && !(f.key in raw))) issues.push({ key: f.key, message: `"${f.label}" إلزامي` });
      if (f.key in raw) value[f.key] = null; // تفريغ صريح
      continue;
    }
    const out = coerceField(customFieldDef(f), v);
    if (out.error) issues.push({ key: f.key, message: `"${f.label}": ${out.error}` });
    else if (out.value !== undefined && typeof out.value !== "object") {
      const broken = ruleError(f.type, f.rules, out.value);
      if (broken) issues.push({ key: f.key, message: `"${f.label}": ${broken}` });
      else value[f.key] = out.value;
    }
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value };
}

/** عرض قيمة مخصصة بالعربية. */
export function formatCustomValue(cf: CustomFieldDef, v: CustomValue): string {
  if (typeof v === "boolean") return v ? "نعم" : "لا";
  if (cf.type === "select") return cf.options.find((o) => o.value === v)?.label ?? String(v);
  return String(v);
}

// ── تحقق مدخلات لوحة الإدارة ──

export interface FieldSettingInput {
  readonly fieldKey: string;
  readonly hidden?: boolean;
  readonly required?: boolean | null;
  readonly label?: string | null;
  readonly sortOrder?: number | null;
}

/**
 * يحوّل ما أرسلته لوحة الإدارة لنموذج إلى صفوف تُخزَّن (الفروق عن الافتراضي فقط)،
 * أو يرفض أي محاولة تخالف الحماية. صف بلا أي فرق لا يُخزَّن (= الافتراضي).
 */
export function normalizeFieldSettings(
  form: FormId,
  presets: readonly SectorPreset[],
  inputs: readonly FieldSettingInput[],
): { ok: true; rows: FieldSetting[] } | { ok: false; errors: string[] } {
  const base = resolveForm(form, presets, EMPTY_CUSTOMIZATION).filter((f) => f.source !== "custom");
  const errors: string[] = [];
  const rows: FieldSetting[] = [];
  const seen = new Set<string>();
  for (const input of inputs) {
    const f = base.find((b) => b.id === input.fieldKey);
    if (!f) {
      errors.push(`خانة غير معروفة في ${FORM_LABELS[form]}: ${input.fieldKey}`);
      continue;
    }
    if (seen.has(f.id)) {
      errors.push(`الخانة «${f.defaultLabel}» مكررة`);
      continue;
    }
    seen.add(f.id);
    const hidden = Boolean(input.hidden);
    if (hidden && !f.canHide) errors.push(`«${f.defaultLabel}»: ${f.protection ? PROTECTION_LABELS[f.protection] : "لا تُخفى"}`);
    let required = input.required ?? null;
    if (required !== null && required !== f.defaultRequired && !f.canToggleRequired) {
      errors.push(`«${f.defaultLabel}»: لا يمكن تغيير الإلزام`);
    }
    if (hidden) required = null; // المخفية ليست إلزامية
    if (required === f.defaultRequired) required = null;
    let label = input.label?.trim() || null;
    if (label !== null && label.length > LABEL_MAX) errors.push(`«${f.defaultLabel}»: التسمية أطول من ${LABEL_MAX} حرفاً`);
    if (label === f.defaultLabel) label = null;
    let sortOrder = input.sortOrder ?? null;
    if (sortOrder !== null && (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000)) {
      errors.push(`«${f.defaultLabel}»: الترتيب عدد صحيح بين 0 و100000`);
    }
    if (sortOrder === f.defaultOrder) sortOrder = null;
    if (hidden || required !== null || label !== null || sortOrder !== null) {
      rows.push({ form, fieldKey: f.id, hidden, required, label, sortOrder });
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, rows };
}

export interface CustomFieldInput {
  readonly form: string;
  readonly key: string;
  readonly label: string;
  readonly type: string;
  readonly required?: boolean;
  /** سطر لكل خيار: «القيمة» أو «القيمة|التسمية». */
  readonly options?: string;
  readonly sortOrder?: number;
  readonly rules?: unknown;
}

export function parseOptions(text: string | undefined): { value: string; label: string }[] {
  return (text ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [value = "", label] = line.split("|").map((s) => s.trim());
      return { value, label: label || value };
    });
}

export function validateCustomFieldInput(
  input: CustomFieldInput,
  existingKeys: { form: FormId; key: string }[],
  presets: readonly SectorPreset[],
): { ok: true; value: Omit<CustomFieldDef, "id" | "active"> } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isFormId(input.form)) errors.push("النموذج غير معروف");
  if (!isCustomFieldType(input.type)) errors.push("نوع الخانة غير معروف");
  const key = input.key.trim().toLowerCase();
  if (!CUSTOM_KEY_RE.test(key)) errors.push("المفتاح: أحرف إنجليزية صغيرة وأرقام و_ (2–41 حرفاً) ويبدأ بحرف");
  const label = input.label.trim();
  if (!label || label.length > LABEL_MAX) errors.push(`التسمية مطلوبة وحتى ${LABEL_MAX} حرفاً`);
  const options = input.type === "select" ? parseOptions(input.options) : [];
  if (input.type === "select") {
    if (options.length === 0) errors.push("قائمة الاختيار تحتاج خياراً واحداً على الأقل");
    if (options.length > 100) errors.push("الحد الأقصى 100 خيار");
    const values = new Set<string>();
    for (const o of options) {
      if (!o.value || o.value.length > 80 || o.label.length > 80) errors.push(`خيار غير صالح: «${o.value}»`);
      if (values.has(o.value)) errors.push(`خيار مكرر: «${o.value}»`);
      values.add(o.value);
    }
  }
  const required = input.type === "boolean" ? false : Boolean(input.required);
  const sortOrder = input.sortOrder ?? 1000;
  if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) errors.push("الترتيب عدد صحيح بين 0 و100000");
  if (isFormId(input.form)) {
    if (existingKeys.some((k) => k.form === input.form && k.key === key)) errors.push(`المفتاح «${key}» مستخدم في هذا النموذج`);
    // لا تصادم مع خانات أساسية أو خصائص قطاع بالمفتاح نفسه (تفادي الالتباس في التقارير والتصدير)
    const clash = resolveForm(input.form, presets, EMPTY_CUSTOMIZATION).some((f) => f.key === key);
    if (clash) errors.push(`المفتاح «${key}» محجوز لخانة أساسية أو خاصية قطاع`);
  }
  const parsed = isCustomFieldType(input.type) ? parseRules(input.rules, input.type) : { rules: undefined, errors: [] };
  errors.push(...parsed.errors);
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { form: input.form as FormId, key, label, type: input.type as CustomFieldType, required, options, sortOrder, ...(parsed.rules ? { rules: parsed.rules } : {}) },
  };
}

/** رسالة رفض موحّدة لعرضها للعميل عندما تمنعه إعدادات متجره. */
export function requiredFieldMessage(label: string): string {
  return `"${label}" إلزامي في ${TERMS.thePlace}`;
}

/** ما يصلح شرطاً لظهور خانة: ما له قيم معدودة، والنصوص الأساسية المعروفة. لا سلاسل: خانة مشروطة لا تكون شرطاً لغيرها. */
export function conditionSources(form: FormId, presets: readonly SectorPreset[], c: TenantCustomization, selfKey?: string): ResolvedField[] {
  return resolveForm(form, presets, c).filter((f) => {
    if (f.source === "core") return CONDITION_CORE.includes(f.key);
    if (f.source === "custom") return f.key !== selfKey && !f.custom?.rules?.when && (f.custom?.type === "select" || f.custom?.type === "boolean");
    return f.def?.type === "enum" || f.def?.type === "boolean";
  });
}

/** سبب رفض شرط الظهور، أو null. */
export function conditionError(field: { form: FormId; key: string; rules?: FieldRules }, presets: readonly SectorPreset[], c: TenantCustomization): string | null {
  const w = field.rules?.when;
  if (!w) return null;
  if (!conditionSources(field.form, presets, c, field.key).some((f) => f.id === w.field)) return "خانة الشرط غير موجودة في هذا النموذج، أو هي نفسها مشروطة";
  if (c.customFields.some((f) => f.form === field.form && f.rules?.when?.field === `cf:${field.key}`)) return "خانة أخرى يعتمد ظهورها على هذه الخانة، فلا تكون هي مشروطة";
  return null;
}
