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
  isCustomFieldType,
  parseOptions,
  LABEL_MAX,
} from "../customization";
import { coreField, requiredFieldMessage, type ResolvedField } from "../customization";
import { isEmptyValue } from "../presets/validate";
import { DomainError } from "../db/errors";
import { assertUuid, withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { getPreset, isSectorId, type SectorPreset } from "../presets";

const RECORD_COLUMN: Readonly<Record<FormId, "template_id" | "variant_id" | "location_id">> = {
  template: "template_id",
  variant: "variant_id",
  location: "location_id",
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
  };
}

const SETTING_COLUMNS = "form, field_key, hidden, required, label, sort_order";
const CUSTOM_COLUMNS = "id, form, key, label, type, required, options, sort_order, active";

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
): Promise<void> {
  const result = validateCustomValues(form, c, raw);
  if (!result.ok) throw new DomainError("VALIDATION", "خانات مخصصة غير صالحة", result.issues);
  const nonNull = Object.fromEntries(Object.entries(result.value).filter(([, v]) => v !== null));
  await writeCustomValues(tx, tenantId, form, recordId, nonNull, c);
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
    const result = validateCustomValues(form, c, raw);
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

export interface AdminTenantSummary extends AdminTenantBrief {
  settings: number;
  customFields: number;
  disabledFeatures: number;
}

/** كل المتاجر مع عدد تخصيصاتها (لاختيار المتجر في لوحة التحكم). */
export async function adminListTenantBriefs(admin: Database): Promise<AdminTenantSummary[]> {
  return admin.transaction(async (tx) => {
    const { rows } = await tx.query<AdminTenantSummary & { disabled_features: number; custom_fields: number }>(
      `SELECT t.id, t.name, t.slug, t.sectors,
              (SELECT count(*)::int FROM tenant_field_settings s WHERE s.tenant_id = t.id) AS settings,
              (SELECT count(*)::int FROM tenant_custom_fields f WHERE f.tenant_id = t.id AND f.active) AS custom_fields,
              (SELECT count(*)::int FROM tenant_features x WHERE x.tenant_id = t.id AND NOT x.enabled) AS disabled_features
         FROM tenants t ORDER BY t.name`,
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      sectors: r.sectors,
      settings: Number(r.settings),
      customFields: Number(r.custom_fields),
      disabledFeatures: Number(r.disabled_features),
    }));
  });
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
}

export async function adminGetTenantCustomization(admin: Database, tenantId: string): Promise<AdminCustomizationView> {
  return admin.transaction(async (tx) => {
    const tenant = await adminTenant(tx, tenantId);
    const customization = await readCustomization(tx, tenantId);
    const { rows } = await tx.query<{ field_id: string; n: number }>(
      "SELECT field_id, count(*)::int AS n FROM custom_field_values WHERE tenant_id = $1 GROUP BY field_id",
      [tenantId],
    );
    return { tenant, customization, valueCounts: Object.fromEntries(rows.map((r) => [r.field_id, Number(r.n)])) };
  });
}

/** يستبدل إعدادات خانات نموذج واحد لمتجر واحد (الفروق عن الافتراضي فقط). */
export async function adminSaveFieldSettings(
  admin: Database,
  tenantId: string,
  form: string,
  inputs: readonly FieldSettingInput[],
): Promise<number> {
  if (!isFormId(form)) throw new DomainError("VALIDATION", "النموذج غير معروف");
  return admin.transaction(async (tx) => {
    const tenant = await adminTenant(tx, tenantId);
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
    return result.rows.length;
  });
}

export async function adminCreateCustomField(admin: Database, tenantId: string, input: CustomFieldInput): Promise<CustomFieldDef> {
  return admin.transaction(async (tx) => {
    const tenant = await adminTenant(tx, tenantId);
    const existing = await readCustomization(tx, tenantId);
    const result = validateCustomFieldInput(
      input,
      existing.customFields.map((f) => ({ form: f.form, key: f.key })),
      tenantPresets(tenant.sectors),
    );
    if (!result.ok) throw new DomainError("VALIDATION", result.errors.join("؛ "), result.errors.map((m, i) => ({ key: String(i), message: m })));
    const v = result.value;
    const { rows } = await tx.query<CustomFieldRow>(
      `INSERT INTO tenant_custom_fields (tenant_id, form, key, label, type, required, options, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8) RETURNING ${CUSTOM_COLUMNS}`,
      [tenantId, v.form, v.key, v.label, v.type, v.required, JSON.stringify(v.options), v.sortOrder],
    );
    const created = rows[0] ? toCustomField(rows[0]) : null;
    if (!created) throw new DomainError("NOT_FOUND", "تعذر إنشاء الخانة");
    return created;
  });
}

export interface CustomFieldPatch {
  label?: string;
  required?: boolean;
  /** سطر لكل خيار (لقوائم الاختيار). */
  options?: string;
  sortOrder?: number;
  active?: boolean;
}

/** تعديل تعريف خانة مخصصة (النوع والمفتاح والنموذج ثابتة: مفروض في قاعدة البيانات أيضاً). */
export async function adminUpdateCustomField(admin: Database, tenantId: string, fieldId: string, patch: CustomFieldPatch): Promise<void> {
  assertUuid(fieldId, "fieldId");
  await admin.transaction(async (tx) => {
    await adminTenant(tx, tenantId);
    const { rows } = await tx.query<CustomFieldRow>(`SELECT ${CUSTOM_COLUMNS} FROM tenant_custom_fields WHERE tenant_id = $1 AND id = $2`, [tenantId, fieldId]);
    const current = rows[0] ? toCustomField(rows[0]) : null;
    if (!current) throw new DomainError("NOT_FOUND", "الخانة غير موجودة لهذا المتجر");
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
      `UPDATE tenant_custom_fields SET label = $3, required = $4, options = $5::jsonb, sort_order = $6, active = $7
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, fieldId, label, required, JSON.stringify(options), sortOrder, patch.active ?? current.active],
    );
  });
}

/** حذف نهائي لخانة مخصصة وكل قيمها (لهذا المتجر فقط). */
export async function adminDeleteCustomField(admin: Database, tenantId: string, fieldId: string): Promise<void> {
  assertUuid(fieldId, "fieldId");
  await admin.transaction(async (tx) => {
    await adminTenant(tx, tenantId);
    const { rows } = await tx.query("DELETE FROM tenant_custom_fields WHERE tenant_id = $1 AND id = $2 RETURNING id", [tenantId, fieldId]);
    if (rows.length === 0) throw new DomainError("NOT_FOUND", "الخانة غير موجودة لهذا المتجر");
  });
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
