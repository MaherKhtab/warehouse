// تخصيص النماذج لكل متجر: القراءة تحت RLS للمتجر نفسه، والتعريفات يكتبها مالك المنصة فقط
// (اتصال مالك الجداول). كل استعلام إداري مقيّد صراحةً بـ tenant_id = $1: اتصال الإدارة يرى كل المتاجر،
// فالقيد الصريح هو ما يضمن أن تعديل متجر لا يلمس غيره.
import {
  isFormId,
  normalizeFieldSettings,
  validateCustomFieldInput,
  validateCustomValues,
  type CustomFieldDef,
  type CustomFieldInput,
  type CustomValue,
  type CustomValues,
  type FieldSetting,
  type FieldSettingInput,
  type FormId,
  type TenantCustomization,
  conditionError,
  resolveForm,
  isCustomFieldType,
  parseOptions,
  LABEL_MAX,
} from "../customization";
import { coreField, requiredFieldMessage, type ResolvedField } from "../customization";
import {
  canonicalSnapshot,
  customizationOf,
  diffSnapshots,
  parseSnapshot,
  sameSnapshot,
  snapshotOf,
  summarizeChanges,
  type CustomizationSnapshot,
  type FeatureTimer,
  type FeatureTimers,
  type SnapshotChange,
  type SnapshotCustomField,
} from "../customization-snapshot";
import { EDITION } from "../edition";
import { parseRules } from "../field-rules";
import type { EditionDef } from "../editions";
import { isFeatureId, type FeatureId } from "../features";
import { analyzeImpact, impactToken, ImpactConfirmationRequired, type ImpactWarning } from "./customization-impact";
import { isEmptyValue } from "../presets/validate";
import { DomainError } from "../db/errors";
import { assertUuid, withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { getPreset, isSectorId, type SectorPreset } from "../presets";

const RECORD_COLUMN: Readonly<Record<FormId, string>> = {
  template: "template_id",
  variant: "variant_id",
  location: "location_id",
  receiving: "receiving_id",
  reservation: "reservation_id",
  rma: "rma_id",
};

interface SettingRow {
  form: string;
  field_key: string;
  hidden: boolean;
  required: boolean | null;
  label: string | null;
  sort_order: number | null;
}

interface CustomFieldRow {
  id: string;
  form: string;
  key: string;
  label: string;
  type: string;
  required: boolean;
  options: { value: string; label: string }[] | null;
  sort_order: number;
  active: boolean;
  rules: unknown;
}

function toSetting(r: SettingRow): FieldSetting | null {
  if (!isFormId(r.form)) return null;
  return { form: r.form, fieldKey: r.field_key, hidden: r.hidden, required: r.required, label: r.label, sortOrder: r.sort_order };
}

function toCustomField(r: CustomFieldRow): CustomFieldDef | null {
  if (!isFormId(r.form) || !isCustomFieldType(r.type)) return null;
  return {
    id: r.id,
    form: r.form,
    key: r.key,
    label: r.label,
    type: r.type,
    required: r.required,
    options: Array.isArray(r.options) ? r.options : [],
    sortOrder: Number(r.sort_order),
    active: r.active,
    rules: parseRules(r.rules, r.type).rules,
  };
}

const SETTING_COLUMNS = "form, field_key, hidden, required, label, sort_order";
const CUSTOM_COLUMNS = "id, form, key, label, type, required, options, sort_order, active, rules";

async function readCustomization(tx: SqlClient, tenantId: string): Promise<TenantCustomization> {
  // متتابعان: استعلامان متوازيان على نفس المعاملة غير مضمونين في كل المحوّلات
  const s = await tx.query<SettingRow>(`SELECT ${SETTING_COLUMNS} FROM tenant_field_settings WHERE tenant_id = $1`, [tenantId]);
  const f = await tx.query<CustomFieldRow>(
    `SELECT ${CUSTOM_COLUMNS} FROM tenant_custom_fields WHERE tenant_id = $1 ORDER BY sort_order, key`,
    [tenantId],
  );
  return {
    settings: s.rows.map(toSetting).filter((x): x is FieldSetting => x !== null),
    customFields: f.rows.map(toCustomField).filter((x): x is CustomFieldDef => x !== null),
  };
}

/** تخصيص المتجر داخل معاملة سياقها مضبوط على المتجر (RLS تمنع قراءة غيره حتى لو مُرّر معرّف آخر). */
export function loadCustomization(tx: SqlClient, tenantId: string): Promise<TenantCustomization> {
  return readCustomization(tx, tenantId);
}

export async function getTenantCustomization(db: Database, tenantId: string): Promise<TenantCustomization> {
  return withTenant(db, tenantId, (tx) => readCustomization(tx, tenantId));
}

export function tenantPresets(sectors: readonly string[]): SectorPreset[] {
  return sectors.filter(isSectorId).map(getPreset);
}

// ── قيم الخانات المخصصة ──

/** يكتب قيم سجل واحد (null = حذف القيمة) داخل معاملة المتجر. */
export async function writeCustomValues(
  tx: SqlClient,
  tenantId: string,
  form: FormId,
  recordId: string,
  values: Readonly<Record<string, CustomValue | null>>,
  c: TenantCustomization,
): Promise<void> {
  const col = RECORD_COLUMN[form];
  for (const [key, value] of Object.entries(values)) {
    const field = c.customFields.find((f) => f.form === form && f.key === key && f.active);
    if (!field) throw new DomainError("VALIDATION", "خانة مخصصة غير معروفة", [{ key, message: "غير معروفة" }]);
    if (value === null) {
      await tx.query(`DELETE FROM custom_field_values WHERE tenant_id = $1 AND field_id = $2 AND ${col} = $3`, [tenantId, field.id, recordId]);
      continue;
    }
    await tx.query(
      `INSERT INTO custom_field_values (tenant_id, field_id, ${col}, value) VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (tenant_id, field_id, ${col}) WHERE ${col} IS NOT NULL DO UPDATE SET value = EXCLUDED.value`,
      [tenantId, field.id, recordId, JSON.stringify(value)],
    );
  }
}

/** يتحقق من قيم الإنشاء ويكتبها (للخدمات: الصنف، النسخة، الموقع) في نفس معاملة السجل. */
export async function applyCustomValuesOnCreate(
  tx: SqlClient,
  tenantId: string,
  form: FormId,
  recordId: string,
  c: TenantCustomization,
  raw: unknown,
  /** قيم السجل نفسه بمعرّفات خاناتها، لشروط الظهور. */
  record: Readonly<Record<string, unknown>> = {},
): Promise<void> {
  const result = validateCustomValues(form, c, raw, { record });
  if (!result.ok) throw new DomainError("VALIDATION", "خانات مخصصة غير صالحة", result.issues);
  const nonNull = Object.fromEntries(Object.entries(result.value).filter(([, v]) => v !== null));
  await writeCustomValues(tx, tenantId, form, recordId, nonNull, c);
}

/**
 * تخصيص المتجر لنموذج مستند (استلام، حجز، مرتجع) عند إنشائه. raw غائب = لم يأتِ من نموذج في الواجهة
 * (طلب API، بيانات تجريبية): لا يُفرض عليه ما لا يستطيع إرساله. يُستدعى finish بعد إدراج المستند.
 */
export async function customizedDocument(
  tx: SqlClient,
  tenantId: string,
  form: FormId,
  core: Readonly<Record<string, unknown>>,
  raw: unknown,
): Promise<(recordId: string) => Promise<void>> {
  if (raw === undefined) return async () => undefined;
  const c = await readCustomization(tx, tenantId);
  enforceCoreFields(resolveForm(form, [], c), core);
  const record = Object.fromEntries(Object.entries(core).map(([k, v]) => [`core:${k}`, v]));
  return (recordId) => applyCustomValuesOnCreate(tx, tenantId, form, recordId, c, raw, record);
}

/** قيم الخانات المخصصة لمجموعة سجلات: recordId → (key → قيمة). */
export async function getCustomValues(
  db: Database,
  tenantId: string,
  form: FormId,
  recordIds: readonly string[],
): Promise<Map<string, CustomValues>> {
  const out = new Map<string, CustomValues>();
  if (recordIds.length === 0) return out;
  for (const id of recordIds) assertUuid(id, "recordId");
  const col = RECORD_COLUMN[form];
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ record_id: string; key: string; value: CustomValue }>(
      `SELECT v.${col} AS record_id, f.key, v.value
         FROM custom_field_values v
         JOIN tenant_custom_fields f ON f.tenant_id = v.tenant_id AND f.id = v.field_id
        WHERE v.tenant_id = $1 AND v.${col} = ANY($2::uuid[]) AND f.active`,
      [tenantId, [...recordIds]],
    );
    const acc = new Map<string, Record<string, CustomValue>>();
    for (const r of rows) {
      const entry = acc.get(r.record_id) ?? {};
      entry[r.key] = r.value;
      acc.set(r.record_id, entry);
    }
    for (const [k, v] of acc) out.set(k, v);
    return out;
  });
}

/** خانات سجل محفوظ بمعرّفاتها (core:… وattr:…)، لشروط ظهور خاناته المخصصة. */
export function fieldsOfRecord(r: { category?: string | null; brand?: string | null; kind?: string | null; supplier?: string | null; reason?: string | null; attributes?: Readonly<Record<string, unknown>> | null }): Record<string, unknown> {
  return {
    ...(r.category !== undefined ? { "core:category": r.category } : {}),
    ...(r.brand !== undefined ? { "core:brand": r.brand } : {}),
    ...(r.kind !== undefined ? { "core:kind": r.kind } : {}),
    ...(r.supplier !== undefined ? { "core:supplier": r.supplier } : {}),
    ...(r.reason !== undefined ? { "core:reason": r.reason } : {}),
    ...Object.fromEntries(Object.entries(r.attributes ?? {}).map(([k, v]) => [`attr:${k}`, v])),
  };
}

const RECORD_SQL: Readonly<Record<FormId, string>> = {
  template: "SELECT category, brand, attributes FROM product_templates WHERE id = $1",
  variant: "SELECT attributes FROM product_variants WHERE id = $1",
  location: "SELECT kind FROM stock_locations WHERE id = $1",
  receiving: "SELECT supplier FROM receiving_orders WHERE id = $1",
  reservation: "SELECT NULL AS none FROM reservations WHERE id = $1",
  rma: "SELECT reason FROM rma_orders WHERE id = $1",
};

async function recordFields(tx: SqlClient, form: FormId, recordId: string): Promise<Record<string, unknown>> {
  const { rows } = await tx.query<Parameters<typeof fieldsOfRecord>[0]>(RECORD_SQL[form], [recordId]);
  return fieldsOfRecord(rows[0] ?? {});
}

/** تعديل قيم سجل موجود (نموذج «الخانات المخصصة» في صفحة السجل). */
export async function setRecordCustomValues(
  db: Database,
  tenantId: string,
  form: FormId,
  recordId: string,
  raw: unknown,
): Promise<void> {
  assertUuid(recordId, "recordId");
  await withTenant(db, tenantId, async (tx) => {
    const c = await readCustomization(tx, tenantId);
    const result = validateCustomValues(form, c, raw, { record: await recordFields(tx, form, recordId) });
    if (!result.ok) throw new DomainError("VALIDATION", "خانات مخصصة غير صالحة", result.issues);
    // الخانات غير المرسلة تُعامل كفارغة: النموذج يرسل كل الخانات دائماً
    const all: Record<string, CustomValue | null> = {};
    for (const f of c.customFields) if (f.form === form && f.active) all[f.key] = result.value[f.key] ?? null;
    await writeCustomValues(tx, tenantId, form, recordId, all, c);
  });
}

// ── لوحة مالك المنصة (اتصال مالك الجداول) ──

export interface AdminTenantBrief {
  id: string;
  name: string;
  slug: string;
  sectors: string[];
}

async function adminTenant(tx: SqlClient, tenantId: string): Promise<AdminTenantBrief> {
  assertUuid(tenantId, "tenantId");
  const { rows } = await tx.query<AdminTenantBrief>("SELECT id, name, slug, sectors FROM tenants WHERE id = $1", [tenantId]);
  if (!rows[0]) throw new DomainError("NOT_FOUND", "المتجر غير موجود");
  return rows[0];
}

export interface AdminCustomizationView {
  tenant: AdminTenantBrief;
  customization: TenantCustomization;
  /** عدد القيم المخزنة لكل خانة مخصصة (قبل الأرشفة أو الحذف). */
  valueCounts: Record<string, number>;
  /** لقطة الإعدادات الحية كاملة (مع الميزات). */
  snapshot: CustomizationSnapshot;
}

export async function adminGetTenantCustomization(admin: Database, tenantId: string): Promise<AdminCustomizationView> {
  return admin.transaction(async (tx) => {
    const tenant = await adminTenant(tx, tenantId);
    const customization = await readCustomization(tx, tenantId);
    const { rows } = await tx.query<{ field_id: string; n: number }>(
      "SELECT field_id, count(*)::int AS n FROM custom_field_values WHERE tenant_id = $1 GROUP BY field_id",
      [tenantId],
    );
    return {
      tenant,
      customization,
      valueCounts: Object.fromEntries(rows.map((r) => [r.field_id, Number(r.n)])),
      snapshot: await readSnapshot(tx, tenantId),
    };
  });
}

// ── لقطات الإعدادات وسجل التغييرات (المراجعات) ──

/** من قام بالتغيير (بريد مالك المنصة) — يُكتب في سجل التغييرات. */
export interface AdminActor {
  email?: string | null;
  /** إصدار الموقع الذي يعدّله المالك الآن (غائب = الموقع الجاري): غرفة التحكم تعدّل زبائن المواقع الأخرى أيضاً. */
  edition?: EditionDef;
}

/** أسطر الميزات بحالتها السارية الآن (ما انتهى موعده يظهر بحالته بعد الموعد)، ومواعيد ما لم ينته. */
async function readFeatureRows(tx: SqlClient, tenantId: string): Promise<{ features: Partial<Record<FeatureId, boolean>>; timers: FeatureTimers }> {
  const { rows } = await tx.query<{ feature: string; enabled: boolean; expires_at: Date | string | null; revert_to: boolean | null }>(
    "SELECT feature, enabled, expires_at, revert_to FROM tenant_features_now WHERE tenant_id = $1",
    [tenantId],
  );
  const features: Partial<Record<FeatureId, boolean>> = {};
  const timers: Partial<Record<FeatureId, FeatureTimer>> = {};
  for (const r of rows) {
    if (!isFeatureId(r.feature)) continue;
    features[r.feature] = r.enabled;
    if (r.expires_at) timers[r.feature] = { at: new Date(r.expires_at).toISOString(), then: r.revert_to };
  }
  return { features, timers };
}

/** لقطة إعدادات المتجر الحالية (اتصال الإدارة؛ مقيدة بـ tenant_id). */
export async function readSnapshot(tx: SqlClient, tenantId: string): Promise<CustomizationSnapshot> {
  const c = await readCustomization(tx, tenantId);
  const { features, timers } = await readFeatureRows(tx, tenantId);
  return snapshotOf(c, features, timers);
}

function toLines(options: readonly { value: string; label: string }[]): string {
  return options.map((o) => (o.label === o.value ? o.value : `${o.value}|${o.label}`)).join("\n");
}

/**
 * ينقّي لقطة لتناسب قطاعات متجر: يُسقط إعدادات خانات لا يعرفها المتجر أو تخالف الحماية،
 * وخانات مخصصة غير صالحة أو تتصادم مع خانة أساسية. يعيد ما أُسقط بعبارات عربية.
 */
export function sanitizeSnapshot(
  s: CustomizationSnapshot,
  presets: readonly SectorPreset[],
): { snapshot: CustomizationSnapshot; dropped: string[] } {
  const dropped: string[] = [];
  const settings: FieldSetting[] = [];
  for (const x of s.settings) {
    const r = normalizeFieldSettings(x.form, presets, [x]);
    if (r.ok) settings.push(...r.rows);
    else dropped.push(...r.errors);
  }
  const customFields: SnapshotCustomField[] = [];
  for (const f of s.customFields) {
    const r = validateCustomFieldInput(
      { form: f.form, key: f.key, label: f.label, type: f.type, required: f.required, options: toLines(f.options), sortOrder: f.sortOrder, rules: f.rules },
      customFields.map((c) => ({ form: c.form, key: c.key })),
      presets,
    );
    if (r.ok) customFields.push({ ...r.value, active: f.active });
    else dropped.push(`«${f.label}»: ${r.errors.join("؛ ")}`);
  }
  // شرط يشير إلى خانة ليست عند هذا المتجر: تبقى الخانة ظاهرة دائماً ويُذكر ذلك
  const all = customizationOf({ settings, customFields, features: {} });
  customFields.forEach((f, i) => {
    const error = conditionError(f, presets, all);
    if (!error) return;
    dropped.push(`شرط ظهور «${f.label}»: ${error}`);
    customFields[i] = { ...f, rules: parseRules({ ...f.rules, when: undefined }, f.type).rules };
  });
  return { snapshot: canonicalSnapshot({ settings, customFields, features: s.features, timers: s.timers }), dropped };
}

/**
 * يجعل إعدادات المتجر الحية مطابقة للقطة (لا تُحذف قيم مخزنة أبداً):
 *   - الإعدادات تُستبدل بالكامل.
 *   - خانة مخصصة في اللقطة: تُحدَّث إن وُجدت بالمفتاح نفسه (النوع ثابت)، وإلا تُنشأ.
 *   - خانة حية غائبة عن اللقطة: تُؤرشف (قيمها محفوظة).
 *   - أسطر الميزات تُضبط كما في اللقطة.
 */
export async function applySnapshot(tx: SqlClient, tenantId: string, raw: CustomizationSnapshot, presets: readonly SectorPreset[]): Promise<string[]> {
  const { snapshot: s, dropped } = sanitizeSnapshot(raw, presets);
  await tx.query("DELETE FROM tenant_field_settings WHERE tenant_id = $1", [tenantId]);
  for (const r of s.settings) {
    await tx.query(
      `INSERT INTO tenant_field_settings (tenant_id, form, field_key, hidden, required, label, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [tenantId, r.form, r.fieldKey, r.hidden, r.required, r.label, r.sortOrder],
    );
  }
  const live = await readCustomization(tx, tenantId);
  const wanted = new Map(s.customFields.map((f) => [`${f.form}/${f.key}`, f]));
  for (const f of live.customFields) {
    const w = wanted.get(`${f.form}/${f.key}`);
    if (!w) {
      if (f.active) await tx.query("UPDATE tenant_custom_fields SET active = false WHERE tenant_id = $1 AND id = $2", [tenantId, f.id]);
      continue;
    }
    if (w.type !== f.type) {
      throw new DomainError(
        "CUSTOM_FIELD_RULE",
        `الخانة «${f.label}» (${f.key}) موجودة بنوع مختلف لدى هذا المتجر؛ النوع لا يتغير بعد الإنشاء`,
      );
    }
    await tx.query(
      `UPDATE tenant_custom_fields SET label = $3, required = $4, options = $5::jsonb, sort_order = $6, active = $7, rules = $8::jsonb
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, f.id, w.label, w.required, JSON.stringify(w.options), w.sortOrder, w.active, JSON.stringify(w.rules ?? {})],
    );
    wanted.delete(`${f.form}/${f.key}`);
  }
  for (const w of wanted.values()) {
    await tx.query(
      `INSERT INTO tenant_custom_fields (tenant_id, form, key, label, type, required, options, sort_order, active, rules)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10::jsonb)`,
      [tenantId, w.form, w.key, w.label, w.type, w.required, JSON.stringify(w.options), w.sortOrder, w.active, JSON.stringify(w.rules ?? {})],
    );
  }
  // موعد مضى (استعادة نسخة قديمة) = الميزة بحالتها بعد الموعد
  const rows = (Object.entries(s.features) as [FeatureId, boolean][]).flatMap(([feature, enabled]) => {
    const timer = s.timers?.[feature];
    if (timer && Date.parse(timer.at) <= Date.now()) return timer.then === null ? [] : [{ feature, enabled: timer.then, at: null, then: null }];
    return [{ feature, enabled, at: timer?.at ?? null, then: timer?.then ?? null }];
  });
  await tx.query("DELETE FROM tenant_features WHERE tenant_id = $1 AND NOT (feature = ANY($2::text[]))", [tenantId, rows.map((r) => r.feature)]);
  for (const r of rows) {
    await tx.query(
      `INSERT INTO tenant_features (tenant_id, feature, enabled, expires_at, revert_to) VALUES ($1, $2, $3, $4::timestamptz, $5)
       ON CONFLICT (tenant_id, feature) DO UPDATE
         SET enabled = EXCLUDED.enabled, expires_at = EXCLUDED.expires_at, revert_to = EXCLUDED.revert_to, updated_at = now()
       WHERE (tenant_features.enabled, tenant_features.expires_at, tenant_features.revert_to)
             IS DISTINCT FROM (EXCLUDED.enabled, EXCLUDED.expires_at, EXCLUDED.revert_to)`,
      [tenantId, r.feature, r.enabled, r.at, r.then],
    );
  }
  return dropped;
}

export type RevisionKind = "fields" | "custom_field" | "feature" | "restore" | "publish" | "template" | "copy" | "import" | "command" | "expiry";

export const REVISION_KIND_LABELS: Readonly<Record<RevisionKind, string>> = {
  fields: "خانات النماذج",
  custom_field: "خانة مخصصة",
  feature: "الميزات",
  restore: "استعادة",
  publish: "نشر مسودة",
  template: "تطبيق قالب",
  copy: "نسخ من متجر",
  import: "استيراد",
  command: "بالكلام",
  expiry: "انتهاء مدة",
};

export interface CustomizationRevision {
  id: string;
  seq: number;
  kind: RevisionKind;
  summary: string;
  changes: SnapshotChange[];
  before: CustomizationSnapshot;
  after: CustomizationSnapshot;
  actor: string | null;
  restoredFrom: string | null;
  /** الجملة التي قالها مالك المنصة (لأوامر الكلام). */
  command: string | null;
  createdAt: Date;
}

/** live = على الإعدادات الحية دائماً؛ auto = على المسودة إن وُجدت، وإلا على الحي. */
export type EditMode = "live" | "auto";

export interface EditOutcome<T> {
  result: T;
  revision: CustomizationRevision | null;
  /** true = حُفظ التعديل في المسودة ولم يصل إلى العميل بعد. */
  drafted: boolean;
}

/**
 * ينفّذ تعديلاً إدارياً على متجر واحد:
 *   - حياً: في معاملة واحدة مع مراجعة (قبل/بعد). تعديل بلا أثر فعلي لا يُسجَّل.
 *   - على المسودة (mode=auto ووُجدت مسودة): تُطبَّق المسودة على الجداول داخل savepoint، ثم التعديل
 *     بقواعده نفسها، ثم تُقرأ النتيجة وتُلغى من الجداول الحية وتُحفظ في المسودة وحدها.
 * قفل صف المتجر يسلسل التعديلات المتزامنة على المتجر نفسه.
 */
export async function adminEdit<T>(
  admin: Database,
  tenantId: string,
  actor: AdminActor | undefined,
  kind: RevisionKind,
  fn: (tx: SqlClient, tenant: AdminTenantBrief) => Promise<T>,
  opts: { restoredFrom?: string; mode?: EditMode; confirmToken?: string; command?: string; edition?: EditionDef } = {},
): Promise<EditOutcome<T>> {
  return admin.transaction(async (tx) => {
    const tenant = await adminTenant(tx, tenantId);
    await tx.query("SELECT 1 FROM tenants WHERE id = $1 FOR UPDATE", [tenantId]);
    const draft = opts.mode === "auto" ? await readDraftRow(tx, tenantId) : null;
    if (draft) {
      await tx.query("SAVEPOINT customization_draft_edit");
      await applySnapshot(tx, tenantId, draft.snapshot, tenantPresets(tenant.sectors));
      const result = await fn(tx, tenant);
      const snapshot = await readSnapshot(tx, tenantId);
      await tx.query("ROLLBACK TO SAVEPOINT customization_draft_edit");
      await tx.query("UPDATE tenant_customization_drafts SET snapshot = $2::jsonb, actor = $3 WHERE tenant_id = $1", [
        tenantId,
        JSON.stringify(snapshot),
        actor?.email?.slice(0, 320) ?? null,
      ]);
      return { result, revision: null, drafted: true };
    }
    const edition = opts.edition ?? actor?.edition;
    const before = await readSnapshot(tx, tenantId);
    const result = await fn(tx, tenant);
    const after = await readSnapshot(tx, tenantId);
    // تأكيد الأثر (عند الطلب): تغيير له أثر على بيانات العميل لا يُطبَّق حتى يُؤكَّد بالبصمة نفسها
    if (opts.confirmToken !== undefined) {
      const warnings = await analyzeImpact(tx, tenantId, before, after, tenantPresets(tenant.sectors), edition);
      const token = impactToken(warnings);
      if (warnings.length > 0 && opts.confirmToken !== token) throw new ImpactConfirmationRequired(warnings, token);
    }
    const revision = await insertRevision(tx, tenant, before, after, kind, actor, { ...opts, edition });
    return { result, revision, drafted: false };
  });
}

/** تعديل حي مع مراجعة (للاستعادة والميزات من لوحة /admin العامة). */
export async function withRevision<T>(
  admin: Database,
  tenantId: string,
  actor: AdminActor | undefined,
  kind: RevisionKind,
  fn: (tx: SqlClient, tenant: AdminTenantBrief) => Promise<T>,
  opts: { restoredFrom?: string; confirmToken?: string; command?: string; edition?: EditionDef } = {},
): Promise<{ result: T; revision: CustomizationRevision | null }> {
  const { result, revision } = await adminEdit(admin, tenantId, actor, kind, fn, { ...opts, mode: "live" });
  return { result, revision };
}

export async function insertRevision(
  tx: SqlClient,
  tenant: AdminTenantBrief,
  before: CustomizationSnapshot,
  after: CustomizationSnapshot,
  kind: RevisionKind,
  actor: AdminActor | undefined,
  opts: { restoredFrom?: string; command?: string; edition?: EditionDef } = {},
): Promise<CustomizationRevision | null> {
  const tenantId = tenant.id;
  const changes = diffSnapshots(before, after, tenantPresets(tenant.sectors), opts.edition);
  if (sameSnapshot(before, after)) return null;
  const { rows } = await tx.query<RevisionRow>(
    `INSERT INTO tenant_customization_revisions (tenant_id, seq, kind, summary, changes, before, after, actor, restored_from, command)
     VALUES ($1, (SELECT coalesce(max(seq), 0) + 1 FROM tenant_customization_revisions WHERE tenant_id = $1),
             $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8, $9)
     RETURNING ${REVISION_COLUMNS}`,
    [
      tenantId,
      kind,
      summarizeChanges(changes.length > 0 ? changes : [{ scope: "field", id: "other", text: "تعديل داخلي في الإعدادات" }]),
      JSON.stringify(changes),
      JSON.stringify(before),
      JSON.stringify(after),
      actor?.email?.slice(0, 320) ?? null,
      opts.restoredFrom ?? null,
      opts.command?.trim().slice(0, 500) || null,
    ],
  );
  return rows[0] ? toRevision(rows[0]) : null;
}

// ── المسودة ──

export interface CustomizationDraft {
  snapshot: CustomizationSnapshot;
  base: CustomizationSnapshot;
  actor: string | null;
  updatedAt: Date;
}

async function readDraftRow(tx: SqlClient, tenantId: string): Promise<CustomizationDraft | null> {
  const { rows } = await tx.query<{ snapshot: unknown; base: unknown; actor: string | null; updated_at: Date | string }>(
    "SELECT snapshot, base, actor, updated_at FROM tenant_customization_drafts WHERE tenant_id = $1",
    [tenantId],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    snapshot: parseSnapshot(r.snapshot),
    base: parseSnapshot(r.base),
    actor: r.actor,
    updatedAt: r.updated_at instanceof Date ? r.updated_at : new Date(r.updated_at),
  };
}

export interface AdminDraftView extends CustomizationDraft {
  /** الإعدادات الحية الآن. */
  live: CustomizationSnapshot;
  /** ما سيتغيّر عند النشر (الحي ← المسودة). */
  changes: SnapshotChange[];
  /** تغيّر الحي منذ بدء المسودة (من مكان آخر): النشر سيستبدل تلك التغييرات. */
  liveMoved: boolean;
  /** أثر النشر على بيانات العميل. */
  warnings: ImpactWarning[];
}

export async function adminGetDraft(admin: Database, tenantId: string, edition: EditionDef = EDITION): Promise<AdminDraftView | null> {
  return admin.transaction(async (tx) => {
    const tenant = await adminTenant(tx, tenantId);
    const draft = await readDraftRow(tx, tenantId);
    if (!draft) return null;
    const live = await readSnapshot(tx, tenantId);
    const presets = tenantPresets(tenant.sectors);
    return {
      ...draft,
      live,
      changes: diffSnapshots(live, draft.snapshot, presets, edition),
      liveMoved: !sameSnapshot(live, draft.base),
      warnings: await analyzeImpact(tx, tenantId, live, draft.snapshot, presets, edition),
    };
  });
}

/** يبدأ مسودة من الإعدادات الحية (أو من لقطة جاهزة: قالب، نسخ من متجر، استيراد). */
export async function adminStartDraft(
  admin: Database,
  tenantId: string,
  actor?: AdminActor,
  from?: CustomizationSnapshot,
): Promise<{ dropped: string[] }> {
  return admin.transaction(async (tx) => {
    const tenant = await adminTenant(tx, tenantId);
    await tx.query("SELECT 1 FROM tenants WHERE id = $1 FOR UPDATE", [tenantId]);
    const live = await readSnapshot(tx, tenantId);
    let snapshot = live;
    let dropped: string[] = [];
    if (from) {
      // تحقق كامل كما عند النشر (ثم يُلغى من الحي): يرفض تعارض الأنواع مبكراً بدل أن يفاجئ عند النشر
      await tx.query("SAVEPOINT customization_draft_start");
      dropped = await applySnapshot(tx, tenantId, from, tenantPresets(tenant.sectors));
      snapshot = await readSnapshot(tx, tenantId);
      await tx.query("ROLLBACK TO SAVEPOINT customization_draft_start");
    }
    await tx.query(
      `INSERT INTO tenant_customization_drafts (tenant_id, snapshot, base, actor) VALUES ($1, $2::jsonb, $3::jsonb, $4)
       ON CONFLICT (tenant_id) DO UPDATE SET snapshot = EXCLUDED.snapshot, base = EXCLUDED.base, actor = EXCLUDED.actor`,
      [tenantId, JSON.stringify(snapshot), JSON.stringify(live), actor?.email?.slice(0, 320) ?? null],
    );
    return { dropped };
  });
}

export async function adminHasDraft(admin: Database, tenantId: string): Promise<boolean> {
  return admin.transaction(async (tx) => {
    await adminTenant(tx, tenantId);
    return (await readDraftRow(tx, tenantId)) !== null;
  });
}

export async function adminDiscardDraft(admin: Database, tenantId: string): Promise<void> {
  await admin.transaction(async (tx) => {
    await adminTenant(tx, tenantId);
    await tx.query("DELETE FROM tenant_customization_drafts WHERE tenant_id = $1", [tenantId]);
  });
}

/** ينشر المسودة للعميل دفعة واحدة (مراجعة «نشر مسودة» قابلة للتراجع) ويحذفها. */
export async function adminPublishDraft(
  admin: Database,
  tenantId: string,
  actor?: AdminActor,
  kind: RevisionKind = "publish",
): Promise<{ revision: CustomizationRevision | null; dropped: string[] }> {
  const { result, revision } = await withRevision(admin, tenantId, actor, kind, async (tx, tenant) => {
    const draft = await readDraftRow(tx, tenantId);
    if (!draft) throw new DomainError("NOT_FOUND", "لا توجد مسودة لهذا المتجر");
    const dropped = await applySnapshot(tx, tenantId, draft.snapshot, tenantPresets(tenant.sectors));
    await tx.query("DELETE FROM tenant_customization_drafts WHERE tenant_id = $1", [tenantId]);
    return dropped;
  });
  return { revision, dropped: result };
}

interface RevisionRow {
  id: string;
  seq: number;
  kind: string;
  summary: string;
  changes: unknown;
  before: unknown;
  after: unknown;
  actor: string | null;
  restored_from: string | null;
  command: string | null;
  created_at: Date | string;
}

const REVISION_COLUMNS = "id, seq, kind, summary, changes, before, after, actor, restored_from, command, created_at";

function toRevision(r: RevisionRow): CustomizationRevision {
  const changes = (Array.isArray(r.changes) ? r.changes : []).filter(
    (c): c is SnapshotChange => typeof c === "object" && c !== null && typeof (c as SnapshotChange).text === "string",
  );
  return {
    id: r.id,
    seq: Number(r.seq),
    kind: (r.kind in REVISION_KIND_LABELS ? r.kind : "fields") as RevisionKind,
    summary: r.summary,
    changes,
    before: parseSnapshot(r.before),
    after: parseSnapshot(r.after),
    actor: r.actor,
    restoredFrom: r.restored_from,
    command: r.command,
    createdAt: r.created_at instanceof Date ? r.created_at : new Date(r.created_at),
  };
}

/** مراجعات متجر واحد، الأحدث أولاً. */
export async function adminListRevisions(admin: Database, tenantId: string, limit = 50): Promise<CustomizationRevision[]> {
  return admin.transaction(async (tx) => {
    await adminTenant(tx, tenantId);
    const { rows } = await tx.query<RevisionRow>(
      `SELECT ${REVISION_COLUMNS} FROM tenant_customization_revisions WHERE tenant_id = $1 ORDER BY seq DESC LIMIT $2`,
      [tenantId, Math.min(Math.max(limit, 1), 200)],
    );
    return rows.map(toRevision);
  });
}

/**
 * يعيد إعدادات المتجر إلى حالتها قبل مراجعة ما («before» = التراجع عنها وعمّا بعدها)
 * أو بعدها («after» = العودة إلى تلك النسخة). يُسجَّل كمراجعة «استعادة» جديدة.
 */
export async function adminRestoreRevision(
  admin: Database,
  tenantId: string,
  revisionId: string,
  point: "before" | "after",
  actor?: AdminActor,
  confirmToken?: string,
  edition?: EditionDef,
): Promise<{ revision: CustomizationRevision | null; dropped: string[] }> {
  assertUuid(revisionId, "revisionId");
  const { result, revision } = await withRevision(
    admin,
    tenantId,
    actor,
    "restore",
    async (tx, tenant) => {
      const { rows } = await tx.query<RevisionRow>(
        `SELECT ${REVISION_COLUMNS} FROM tenant_customization_revisions WHERE tenant_id = $1 AND id = $2`,
        [tenantId, revisionId],
      );
      if (!rows[0]) throw new DomainError("NOT_FOUND", "المراجعة غير موجودة لهذا المتجر");
      const target = toRevision(rows[0]);
      return applySnapshot(tx, tenantId, point === "before" ? target.before : target.after, tenantPresets(tenant.sectors));
    },
    { restoredFrom: revisionId, confirmToken, edition },
  );
  return { revision, dropped: result };
}

// ── تعديلات خانات النماذج والخانات المخصصة (كلها تمر عبر withRevision) ──

/** يستبدل إعدادات خانات نموذج واحد لمتجر واحد (الفروق عن الافتراضي فقط). */
export async function adminSaveFieldSettings(
  admin: Database,
  tenantId: string,
  form: string,
  inputs: readonly FieldSettingInput[],
  actor?: AdminActor,
  mode: EditMode = "live",
  confirmToken?: string,
  /** ترتيب الخانات المخصصة في النموذج نفسه (السحب والإفلات يرتب الكل معاً). */
  customOrders: readonly { ref: string; sortOrder: number }[] = [],
): Promise<number> {
  if (!isFormId(form)) throw new DomainError("VALIDATION", "النموذج غير معروف");
  const { result } = await adminEdit(admin, tenantId, actor, "fields", async (tx, tenant) => {
    const result = normalizeFieldSettings(form, tenantPresets(tenant.sectors), inputs);
    if (!result.ok) throw new DomainError("VALIDATION", result.errors.join("؛ "), result.errors.map((m, i) => ({ key: String(i), message: m })));
    await tx.query("DELETE FROM tenant_field_settings WHERE tenant_id = $1 AND form = $2", [tenantId, form]);
    for (const r of result.rows) {
      await tx.query(
        `INSERT INTO tenant_field_settings (tenant_id, form, field_key, hidden, required, label, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [tenantId, form, r.fieldKey, r.hidden, r.required, r.label, r.sortOrder],
      );
    }
    for (const o of customOrders) {
      if (!Number.isInteger(o.sortOrder) || o.sortOrder < 0 || o.sortOrder > 100000) throw new DomainError("VALIDATION", "الترتيب عدد صحيح بين 0 و100000");
      const field = await findCustomField(tx, tenantId, o.ref);
      if (field.form !== form) throw new DomainError("VALIDATION", "الخانة المخصصة لا تخص هذا النموذج");
      await tx.query("UPDATE tenant_custom_fields SET sort_order = $3 WHERE tenant_id = $1 AND id = $2 AND sort_order <> $3", [tenantId, field.id, o.sortOrder]);
    }
    return result.rows.length;
  }, { mode, confirmToken });
  return result;
}

export async function adminCreateCustomField(
  admin: Database,
  tenantId: string,
  input: CustomFieldInput,
  actor?: AdminActor,
  mode: EditMode = "live",
  confirmToken?: string,
): Promise<CustomFieldDef> {
  const { result } = await adminEdit(admin, tenantId, actor, "custom_field", async (tx, tenant) => {
    const existing = await readCustomization(tx, tenantId);
    const result = validateCustomFieldInput(
      input,
      existing.customFields.map((f) => ({ form: f.form, key: f.key })),
      tenantPresets(tenant.sectors),
    );
    if (!result.ok) throw new DomainError("VALIDATION", result.errors.join("؛ "), result.errors.map((m, i) => ({ key: String(i), message: m })));
    const v = result.value;
    const condition = conditionError(v, tenantPresets(tenant.sectors), existing);
    if (condition) throw new DomainError("VALIDATION", condition);
    const { rows } = await tx.query<CustomFieldRow>(
      `INSERT INTO tenant_custom_fields (tenant_id, form, key, label, type, required, options, sort_order, rules)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9::jsonb) RETURNING ${CUSTOM_COLUMNS}`,
      [tenantId, v.form, v.key, v.label, v.type, v.required, JSON.stringify(v.options), v.sortOrder, JSON.stringify(v.rules ?? {})],
    );
    const created = rows[0] ? toCustomField(rows[0]) : null;
    if (!created) throw new DomainError("NOT_FOUND", "تعذر إنشاء الخانة");
    return created;
  }, { mode, confirmToken });
  return result;
}

/**
 * مرجع خانة مخصصة: معرّفها (الحي) أو «النموذج/المفتاح» (في المسودة، حيث لا معرّف ثابت للخانة الجديدة).
 * البحث مقيّد دائماً بـ tenant_id هذا المتجر.
 */
async function findCustomField(tx: SqlClient, tenantId: string, ref: string): Promise<CustomFieldDef> {
  const m = /^(template|variant|location|receiving|reservation|rma)\/([a-z][a-z0-9_]{1,40})$/.exec(ref);
  let rows: CustomFieldRow[];
  if (m) {
    rows = (await tx.query<CustomFieldRow>(`SELECT ${CUSTOM_COLUMNS} FROM tenant_custom_fields WHERE tenant_id = $1 AND form = $2 AND key = $3`, [tenantId, m[1], m[2]])).rows;
  } else {
    assertUuid(ref, "fieldId");
    rows = (await tx.query<CustomFieldRow>(`SELECT ${CUSTOM_COLUMNS} FROM tenant_custom_fields WHERE tenant_id = $1 AND id = $2`, [tenantId, ref])).rows;
  }
  const current = rows[0] ? toCustomField(rows[0]) : null;
  if (!current) throw new DomainError("NOT_FOUND", "الخانة غير موجودة لهذا المتجر");
  return current;
}

export interface CustomFieldPatch {
  label?: string;
  required?: boolean;
  /** سطر لكل خيار (لقوائم الاختيار). */
  options?: string;
  sortOrder?: number;
  active?: boolean;
  /** غائب = تبقى كما هي؛ {} = بلا قواعد. */
  rules?: unknown;
}

/** تعديل تعريف خانة مخصصة (النوع والمفتاح والنموذج ثابتة: مفروض في قاعدة البيانات أيضاً). */
export async function adminUpdateCustomField(
  admin: Database,
  tenantId: string,
  fieldId: string,
  patch: CustomFieldPatch,
  actor?: AdminActor,
  mode: EditMode = "live",
  confirmToken?: string,
): Promise<void> {
  await adminEdit(admin, tenantId, actor, "custom_field", async (tx, tenant) => {
    const current = await findCustomField(tx, tenantId, fieldId);
    const parsed = patch.rules === undefined ? { rules: current.rules, errors: [] } : parseRules(patch.rules, current.type);
    const broken = parsed.errors[0] ?? conditionError({ ...current, rules: parsed.rules }, tenantPresets(tenant.sectors), await readCustomization(tx, tenantId));
    if (broken) throw new DomainError("VALIDATION", broken);
    const label = patch.label?.trim() ?? current.label;
    if (!label || label.length > LABEL_MAX) throw new DomainError("VALIDATION", `التسمية مطلوبة وحتى ${LABEL_MAX} حرفاً`);
    const required = current.type === "boolean" ? false : (patch.required ?? current.required);
    const sortOrder = patch.sortOrder ?? current.sortOrder;
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) throw new DomainError("VALIDATION", "الترتيب عدد صحيح بين 0 و100000");
    let options = current.options;
    if (current.type === "select" && patch.options !== undefined) {
      options = parseOptions(patch.options);
      if (options.length === 0) throw new DomainError("VALIDATION", "قائمة الاختيار تحتاج خياراً واحداً على الأقل");
      if (new Set(options.map((o) => o.value)).size !== options.length) throw new DomainError("VALIDATION", "خيارات مكررة");
    }
    await tx.query(
      `UPDATE tenant_custom_fields SET label = $3, required = $4, options = $5::jsonb, sort_order = $6, active = $7, rules = $8::jsonb
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, current.id, label, required, JSON.stringify(options), sortOrder, patch.active ?? current.active, JSON.stringify(parsed.rules ?? {})],
    );
  }, { mode, confirmToken });
}

/** حذف نهائي لخانة مخصصة وكل قيمها (لهذا المتجر فقط). */
/** في المسودة: تُزال من المسودة فقط (وتُؤرشف عند النشر — قيمها محفوظة). */
export async function adminDeleteCustomField(
  admin: Database,
  tenantId: string,
  fieldId: string,
  actor?: AdminActor,
  mode: EditMode = "live",
): Promise<void> {
  // الحذف النهائي له تأكيده الخاص في الواجهة (عدد القيم)؛ لا تحليل أثر إضافي
  await adminEdit(admin, tenantId, actor, "custom_field", async (tx) => {
    const current = await findCustomField(tx, tenantId, fieldId);
    await tx.query("DELETE FROM tenant_custom_fields WHERE tenant_id = $1 AND id = $2", [tenantId, current.id]);
  }, { mode });
}

/**
 * يفرض إعدادات المتجر على الخانات الأساسية قبل الكتابة: الإلزامية الفارغة تُرفض.
 * الإخفاء شأن عرض النموذج فقط: الخانة المخفية لا تُرسم ولا تُلزم، لكن قيمتها من مصدر داخلي
 * (البيانات التجريبية، الاستيراد) تُقبل كما هي حتى لا ينكسر أي مسار قائم.
 */
export function enforceCoreFields<T extends Record<string, unknown>>(fields: readonly ResolvedField[], values: T): T {
  const issues: { key: string; message: string }[] = [];
  for (const [key, v] of Object.entries(values)) {
    const f = coreField(fields, key);
    if (f?.required && isEmptyValue(v)) issues.push({ key, message: requiredFieldMessage(f.label) });
  }
  if (issues.length > 0) throw new DomainError("VALIDATION", issues.map((i) => i.message).join("؛ "), issues);
  return values;
}
