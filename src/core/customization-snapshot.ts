// لقطة إعدادات متجر واحد (خانات النماذج + الخانات المخصصة + الميزات) ومقارنة لقطتين.
// وحدة نقية: يستخدمها سجل التغييرات (قبل/بعد)، والتراجع، والمسودة، والقوالب، والنسخ بين المتاجر.
// الخانة المخصصة تُعرَّف في اللقطة بنموذجها ومفتاحها (لا بمعرّفها): اللقطة تنتقل بين المتاجر.
import { FEATURE_IDS, OPT_IN_FEATURES, featureLabel, isFeatureId, type FeatureId } from "./features";
import {
  CUSTOM_FIELD_TYPE_LABELS,
  FORM_IDS,
  FORM_LABELS,
  isCustomFieldType,
  isFormId,
  resolveForm,
  type CustomFieldDef,
  type CustomFieldType,
  type FieldSetting,
  type FormId,
  type ResolvedField,
  type TenantCustomization,
} from "./customization";
import type { SectorPreset } from "./presets/types";

export interface SnapshotCustomField {
  readonly form: FormId;
  readonly key: string;
  readonly label: string;
  readonly type: CustomFieldType;
  readonly required: boolean;
  readonly options: readonly { value: string; label: string }[];
  readonly sortOrder: number;
  readonly active: boolean;
}

export interface CustomizationSnapshot {
  readonly settings: readonly FieldSetting[];
  readonly customFields: readonly SnapshotCustomField[];
  /** أسطر tenant_features الصريحة كما هي (غياب الميزة = افتراضيها). */
  readonly features: Readonly<Partial<Record<FeatureId, boolean>>>;
}

export const EMPTY_SNAPSHOT: CustomizationSnapshot = { settings: [], customFields: [], features: {} };

const settingKey = (s: { form: string; fieldKey: string }) => `${s.form}/${s.fieldKey}`;
const customKey = (f: { form: string; key: string }) => `${f.form}/${f.key}`;

/** ترتيب ثابت حتى تتطابق لقطتان متساويتان حرفياً (مقارنة وتخزين). */
export function canonicalSnapshot(s: CustomizationSnapshot): CustomizationSnapshot {
  const features: Partial<Record<FeatureId, boolean>> = {};
  for (const id of Object.keys(s.features).sort()) {
    const v = s.features[id as FeatureId];
    if (isFeatureId(id) && typeof v === "boolean") features[id] = v;
  }
  return {
    settings: [...s.settings]
      .map((x) => ({ form: x.form, fieldKey: x.fieldKey, hidden: x.hidden, required: x.required, label: x.label, sortOrder: x.sortOrder }))
      .sort((a, b) => settingKey(a).localeCompare(settingKey(b))),
    customFields: [...s.customFields]
      .map((f) => ({
        form: f.form,
        key: f.key,
        label: f.label,
        type: f.type,
        required: f.required,
        options: f.options.map((o) => ({ value: o.value, label: o.label })),
        sortOrder: f.sortOrder,
        active: f.active,
      }))
      .sort((a, b) => customKey(a).localeCompare(customKey(b))),
    features,
  };
}

export function snapshotOf(c: TenantCustomization, features: Readonly<Partial<Record<FeatureId, boolean>>>): CustomizationSnapshot {
  return canonicalSnapshot({
    settings: c.settings,
    customFields: c.customFields.map((f) => ({
      form: f.form,
      key: f.key,
      label: f.label,
      type: f.type,
      required: f.required,
      options: f.options,
      sortOrder: f.sortOrder,
      active: f.active,
    })),
    features,
  });
}

/** تخصيص قابل للاستخدام في resolveForm من لقطة (معرّف الخانة المخصصة = نموذجها/مفتاحها). */
export function customizationOf(s: CustomizationSnapshot): TenantCustomization {
  return {
    settings: s.settings,
    customFields: s.customFields.map((f): CustomFieldDef => ({ ...f, id: customKey(f) })),
  };
}

export function sameSnapshot(a: CustomizationSnapshot, b: CustomizationSnapshot): boolean {
  return JSON.stringify(canonicalSnapshot(a)) === JSON.stringify(canonicalSnapshot(b));
}

/** قراءة دفاعية من jsonb: أي عنصر تالف يُتجاهل بدل أن يكسر الصفحة. */
export function parseSnapshot(raw: unknown): CustomizationSnapshot {
  const o = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const settings: FieldSetting[] = [];
  for (const x of Array.isArray(o.settings) ? o.settings : []) {
    if (typeof x !== "object" || x === null) continue;
    const r = x as Record<string, unknown>;
    if (!isFormId(r.form) || typeof r.fieldKey !== "string") continue;
    settings.push({
      form: r.form,
      fieldKey: r.fieldKey,
      hidden: r.hidden === true,
      required: typeof r.required === "boolean" ? r.required : null,
      label: typeof r.label === "string" ? r.label : null,
      sortOrder: typeof r.sortOrder === "number" && Number.isInteger(r.sortOrder) ? r.sortOrder : null,
    });
  }
  const customFields: SnapshotCustomField[] = [];
  for (const x of Array.isArray(o.customFields) ? o.customFields : []) {
    if (typeof x !== "object" || x === null) continue;
    const r = x as Record<string, unknown>;
    if (!isFormId(r.form) || typeof r.key !== "string" || typeof r.label !== "string" || !isCustomFieldType(r.type)) continue;
    const options = (Array.isArray(r.options) ? r.options : [])
      .filter((p): p is { value: string; label: string } => typeof p === "object" && p !== null && typeof (p as { value?: unknown }).value === "string" && typeof (p as { label?: unknown }).label === "string")
      .map((p) => ({ value: p.value, label: p.label }));
    customFields.push({
      form: r.form,
      key: r.key,
      label: r.label,
      type: r.type,
      required: r.required === true,
      options,
      sortOrder: typeof r.sortOrder === "number" && Number.isInteger(r.sortOrder) ? r.sortOrder : 1000,
      active: r.active !== false,
    });
  }
  const features: Partial<Record<FeatureId, boolean>> = {};
  const f = typeof o.features === "object" && o.features !== null ? (o.features as Record<string, unknown>) : {};
  for (const [k, v] of Object.entries(f)) if (isFeatureId(k) && typeof v === "boolean") features[k] = v;
  return canonicalSnapshot({ settings, customFields, features });
}

/** هل الميزة مفعّلة حسب أسطر اللقطة (نفس قاعدة isFeatureOn في الخدمة). */
export function featureOn(s: CustomizationSnapshot, id: FeatureId): boolean {
  return s.features[id] ?? !OPT_IN_FEATURES.has(id);
}

// ── المقارنة ──

export type ChangeScope = "field" | "custom" | "feature";

export interface SnapshotChange {
  readonly scope: ChangeScope;
  readonly form?: FormId;
  /** معرّف ثابت للتغيير (core:brand / cf:supplier_ref / feature:labels) + نوعه. */
  readonly id: string;
  readonly text: string;
}

function fieldChanges(form: FormId, before: readonly ResolvedField[], after: readonly ResolvedField[]): SnapshotChange[] {
  const out: SnapshotChange[] = [];
  const prev = new Map(before.filter((f) => f.source !== "custom").map((f) => [f.id, f]));
  const where = FORM_LABELS[form];
  for (const a of after) {
    if (a.source === "custom") continue;
    const b = prev.get(a.id);
    if (!b) continue;
    const name = `«${a.defaultLabel}»`;
    if (a.hidden !== b.hidden) out.push({ scope: "field", form, id: `${a.id}:hidden`, text: `${a.hidden ? "إخفاء" : "إظهار"} ${name} في ${where}` });
    if (!a.hidden && !b.hidden && a.required !== b.required) {
      out.push({ scope: "field", form, id: `${a.id}:required`, text: `${name} ${a.required ? "صارت إلزامية" : "صارت اختيارية"} في ${where}` });
    }
    if (a.label !== b.label) {
      out.push({
        scope: "field",
        form,
        id: `${a.id}:label`,
        text: a.label === a.defaultLabel ? `إعادة تسمية ${name} إلى الافتراضي في ${where}` : `تسمية ${name}: «${b.label}» ← «${a.label}» في ${where}`,
      });
    }
  }
  // الترتيب: ما يهم هو تسلسل الخانات لا أرقامها. الخانات المنقولة = خارج أطول تسلسل لم يتغير.
  const moved = movedFields(before, after);
  if (moved.length > 0) {
    const names = moved.slice(0, 3).map((f) => `«${f.label}»`).join("، ");
    out.push({ scope: "field", form, id: `${form}:order`, text: `إعادة ترتيب ${where}: نقل ${names}${moved.length > 3 ? ` و${moved.length - 3} غيرها` : ""}` });
  }
  return out;
}

/** الخانات التي تغيّر موضعها النسبي (كل الخانات، بما فيها المخصصة): مكمّل أطول تسلسل متزايد. */
function movedFields(before: readonly ResolvedField[], after: readonly ResolvedField[]): ResolvedField[] {
  const prevIndex = new Map(before.map((f, i) => [f.id, i]));
  const common = after.filter((f) => prevIndex.has(f.id));
  const seq = common.map((f) => prevIndex.get(f.id) as number);
  // أطول تسلسل متزايد (O(n²) — النماذج قصيرة)
  const len = seq.map(() => 1);
  const prev = seq.map(() => -1);
  for (let i = 0; i < seq.length; i++) {
    for (let j = 0; j < i; j++) {
      if ((seq[j] as number) < (seq[i] as number) && (len[j] as number) + 1 > (len[i] as number)) {
        len[i] = (len[j] as number) + 1;
        prev[i] = j;
      }
    }
  }
  let best = -1;
  for (let i = 0; i < seq.length; i++) if (best < 0 || (len[i] as number) > (len[best] as number)) best = i;
  const keep = new Set<number>();
  for (let i = best; i >= 0; i = prev[i] as number) keep.add(i);
  return common.filter((_, i) => !keep.has(i));
}

function customChanges(before: CustomizationSnapshot, after: CustomizationSnapshot): SnapshotChange[] {
  const out: SnapshotChange[] = [];
  const prev = new Map(before.customFields.map((f) => [customKey(f), f]));
  const next = new Map(after.customFields.map((f) => [customKey(f), f]));
  for (const [k, a] of next) {
    const b = prev.get(k);
    const where = FORM_LABELS[a.form];
    const id = `cf:${a.form}:${a.key}`;
    if (!b) {
      out.push({ scope: "custom", form: a.form, id: `${id}:new`, text: `خانة مخصصة جديدة «${a.label}» (${CUSTOM_FIELD_TYPE_LABELS[a.type]}) في ${where}${a.active ? "" : " — مؤرشفة"}` });
      continue;
    }
    if (a.type !== b.type) out.push({ scope: "custom", form: a.form, id: `${id}:type`, text: `نوع «${a.label}»: ${CUSTOM_FIELD_TYPE_LABELS[b.type]} ← ${CUSTOM_FIELD_TYPE_LABELS[a.type]} (غير مسموح)` });
    if (a.active !== b.active) out.push({ scope: "custom", form: a.form, id: `${id}:active`, text: `${a.active ? "إعادة تفعيل" : "أرشفة"} الخانة «${a.label}» في ${where}` });
    if (a.label !== b.label) out.push({ scope: "custom", form: a.form, id: `${id}:label`, text: `تسمية الخانة المخصصة «${b.label}» ← «${a.label}»` });
    if (a.required !== b.required) out.push({ scope: "custom", form: a.form, id: `${id}:required`, text: `«${a.label}» ${a.required ? "صارت إلزامية" : "صارت اختيارية"}` });
    if (JSON.stringify(a.options) !== JSON.stringify(b.options)) out.push({ scope: "custom", form: a.form, id: `${id}:options`, text: `خيارات «${a.label}» (${b.options.length} ← ${a.options.length})` });
  }
  for (const [k, b] of prev) {
    if (!next.has(k)) out.push({ scope: "custom", form: b.form, id: `cf:${b.form}:${b.key}:removed`, text: `حذف الخانة المخصصة «${b.label}» من ${FORM_LABELS[b.form]}` });
  }
  return out;
}

function featureChanges(before: CustomizationSnapshot, after: CustomizationSnapshot): SnapshotChange[] {
  const out: SnapshotChange[] = [];
  for (const id of FEATURE_IDS) {
    const b = featureOn(before, id);
    const a = featureOn(after, id);
    if (a !== b) out.push({ scope: "feature", id: `feature:${id}`, text: `${a ? "فتح" : "قفل"} ميزة «${featureLabel(id)}»` });
  }
  return out;
}

/** كل الفروق بين لقطتين بعبارات عربية، مرتبة: الخانات، ثم المخصصة، ثم الميزات. */
export function diffSnapshots(before: CustomizationSnapshot, after: CustomizationSnapshot, presets: readonly SectorPreset[]): SnapshotChange[] {
  const cb = customizationOf(before);
  const ca = customizationOf(after);
  const fields = FORM_IDS.flatMap((form) => fieldChanges(form, resolveForm(form, presets, cb), resolveForm(form, presets, ca)));
  return [...fields, ...customChanges(before, after), ...featureChanges(before, after)];
}

/** سطر ملخص واحد (حتى 300 حرف) لسجل التغييرات. */
export function summarizeChanges(changes: readonly SnapshotChange[]): string {
  if (changes.length === 0) return "بلا تغيير";
  const head = changes.slice(0, 2).map((c) => c.text).join("؛ ");
  const rest = changes.length - 2;
  const text = rest === 1 ? `${head}؛ وتغيير آخر` : rest > 1 ? `${head}؛ و${rest} تغييرات أخرى` : head;
  return text.length > 300 ? `${text.slice(0, 297)}…` : text;
}
