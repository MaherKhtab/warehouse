// تحليل أثر تغيير تخصيص متجر قبل تطبيقه: يقارن اللقطتين ويعدّ السجلات المتأثرة فعلاً لدى العميل
// (خانات صارت إلزامية وفيها سجلات فارغة، خانات تُخفى أو تُؤرشف وفيها قيم، ميزات مفروضة تُقفل،
// وتوليد مصفوفة النسخ الذي سيُرفض). القراءة داخل سياق المتجر نفسه (RLS) — لا يرى غيره.
import { FORM_IDS, FORM_LABELS, resolveForm, type FormId, type ResolvedField } from "../customization";
import { customizationOf, featureOn, type CustomizationSnapshot } from "../customization-snapshot";
import { EDITION } from "../edition";
import { editionHasFeature, type EditionDef } from "../editions";
import { FEATURES } from "../features";
import { ruleError } from "../field-rules";
import type { SqlClient } from "../db/types";
import type { SectorPreset } from "../presets/types";

export interface ImpactWarning {
  readonly id: string;
  readonly text: string;
}

/** أعمدة الخانات الأساسية القابلة للعد (السعر والتكلفة الأساسيان NOT NULL أصلاً). */
const CORE_COLUMNS: Readonly<Record<FormId, Readonly<Record<string, { table: string; col: string; text?: boolean }>>>> = {
  template: {
    category: { table: "product_templates", col: "category", text: true },
    brand: { table: "product_templates", col: "brand", text: true },
  },
  variant: {
    barcode: { table: "product_variants", col: "barcode", text: true },
    price: { table: "product_variants", col: "price" },
    cost: { table: "product_variants", col: "cost" },
    reorder_point: { table: "product_variants", col: "reorder_point" },
  },
  location: {
    parent_id: { table: "stock_locations", col: "parent_id" },
  },
  receiving: {
    expected_on: { table: "receiving_orders", col: "expected_on" },
    supplier: { table: "receiving_orders", col: "supplier", text: true },
  },
  reservation: { customer: { table: "reservations", col: "customer", text: true } },
  rma: {
    customer: { table: "rma_orders", col: "customer", text: true },
    reason: { table: "rma_orders", col: "reason", text: true },
  },
};

const RECORD_TABLE: Readonly<Record<FormId, { table: string; where: string; noun: string; col: string }>> = {
  template: { table: "product_templates", where: "true", noun: "صنفاً", col: "template_id" },
  variant: { table: "product_variants", where: "true", noun: "نسخة", col: "variant_id" },
  location: { table: "stock_locations", where: "NOT is_virtual", noun: "موقعاً", col: "location_id" },
  receiving: { table: "receiving_orders", where: "true", noun: "أمر استلام", col: "receiving_id" },
  reservation: { table: "reservations", where: "true", noun: "حجزاً", col: "reservation_id" },
  rma: { table: "rma_orders", where: "true", noun: "مرتجعاً", col: "rma_id" },
};

async function count(tx: SqlClient, sql: string, params: unknown[]): Promise<number> {
  const { rows } = await tx.query<{ n: number | string }>(sql, params);
  return Number(rows[0]?.n ?? 0);
}

/** سجلات النموذج التي لا قيمة فيها لهذه الخانة (أساسية أو خاصية قطاع). */
async function emptyCount(tx: SqlClient, tenantId: string, form: FormId, f: ResolvedField, presets: readonly SectorPreset[]): Promise<number> {
  if (f.source === "core") {
    const c = CORE_COLUMNS[form][f.key];
    if (!c) return 0;
    const empty = c.text ? `(${c.col} IS NULL OR btrim(${c.col}) = '')` : `${c.col} IS NULL`;
    const extra = form === "location" ? " AND NOT is_virtual" : "";
    return count(tx, `SELECT count(*) AS n FROM ${c.table} WHERE tenant_id = $1 AND ${empty}${extra}`, [tenantId]);
  }
  if (f.source === "attr") {
    const sectors = presets.filter((p) => p.fields.some((x) => x.key === f.key && x.level === form)).map((p) => p.id);
    if (form === "template") {
      return count(
        tx,
        `SELECT count(*) AS n FROM product_templates WHERE tenant_id = $1 AND sector = ANY($2::text[]) AND coalesce(btrim(attributes ->> $3), '') = ''`,
        [tenantId, sectors, f.key],
      );
    }
    return count(
      tx,
      `SELECT count(*) AS n FROM product_variants v JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE v.tenant_id = $1 AND t.sector = ANY($2::text[]) AND coalesce(btrim(v.attributes ->> $3), '') = ''`,
      [tenantId, sectors, f.key],
    );
  }
  return 0;
}

async function customValueCount(tx: SqlClient, tenantId: string, form: FormId, key: string): Promise<number> {
  return count(
    tx,
    `SELECT count(*) AS n FROM custom_field_values v JOIN tenant_custom_fields f ON f.tenant_id = v.tenant_id AND f.id = v.field_id
      WHERE v.tenant_id = $1 AND f.form = $2 AND f.key = $3`,
    [tenantId, form, key],
  );
}

async function recordCount(tx: SqlClient, tenantId: string, form: FormId): Promise<number> {
  const r = RECORD_TABLE[form];
  return count(tx, `SELECT count(*) AS n FROM ${r.table} WHERE tenant_id = $1 AND ${r.where}`, [tenantId]);
}

/**
 * تحذيرات تغيير لقطة إلى أخرى لمتجر واحد. تُشغَّل باتصال الإدارة داخل معاملة؛
 * تضبط سياق المتجر محلياً (set_config ... true) حتى تُقرأ جداول العميل تحت RLS.
 */
export async function analyzeImpact(
  tx: SqlClient,
  tenantId: string,
  before: CustomizationSnapshot,
  after: CustomizationSnapshot,
  presets: readonly SectorPreset[],
  edition: EditionDef = EDITION,
): Promise<ImpactWarning[]> {
  await tx.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
  const out: ImpactWarning[] = [];
  const cb = customizationOf(before);
  const ca = customizationOf(after);

  for (const form of FORM_IDS) {
    const prev = new Map(resolveForm(form, presets, cb).map((f) => [f.id, f]));
    const where = FORM_LABELS[form];
    const noun = RECORD_TABLE[form].noun;
    for (const f of resolveForm(form, presets, ca)) {
      if (f.source === "custom") continue;
      const b = prev.get(f.id);
      if (!b) continue;
      if (f.required && !b.required) {
        const n = await emptyCount(tx, tenantId, form, f, presets);
        if (form === "location" && f.key === "parent_id") {
          out.push({ id: `${form}:${f.id}:required-root`, text: `«${f.label}» إلزامية في ${where}: لن يستطيع العميل إنشاء مستودع رئيسي جديد (المستودع الرئيسي بلا أب).` });
        } else if (n > 0) {
          out.push({ id: `${form}:${f.id}:required`, text: `«${f.label}» صارت إلزامية في ${where}، ولدى العميل ${n} ${noun} بلا قيمة فيها. السجلات القائمة لا تتغير؛ الإلزام يُطبَّق على كل إدخال جديد.` });
        }
        // خاصية نسخة إلزامية غير محورية: نموذج توليد المصفوفة لا يحويها
        if (form === "variant" && f.source === "attr") {
          const matrix = presets.filter((p) => p.features.variantMatrix && p.fields.some((x) => x.key === f.key && x.level === "variant") && !p.variantAxes.includes(f.key));
          for (const p of matrix) {
            out.push({ id: `matrix:${p.id}:${f.key}`, text: `توليد مصفوفة النسخ في قطاع «${p.nameAr}» سيُرفض: «${f.label}» إلزامية ونموذج التوليد لا يحويها.` });
          }
        }
      }
      if (f.hidden && !b.hidden) {
        const n = f.source === "core" && CORE_COLUMNS[form][f.key]
          ? (await recordCount(tx, tenantId, form)) - (await emptyCount(tx, tenantId, form, f, presets))
          : f.source === "attr"
            ? (await recordCount(tx, tenantId, form)) - (await emptyCount(tx, tenantId, form, f, presets))
            : 0;
        if (n > 0) out.push({ id: `${form}:${f.id}:hidden`, text: `«${f.label}» ستُخفى من ${where} ولدى العميل ${n} ${noun} فيها قيمة: القيم محفوظة لكنها لن تظهر في النموذج.` });
      }
    }
  }

  const prevCustom = new Map(before.customFields.map((f) => [`${f.form}/${f.key}`, f]));
  const nextCustom = new Map(after.customFields.map((f) => [`${f.form}/${f.key}`, f]));
  for (const [k, b] of prevCustom) {
    const a = nextCustom.get(k);
    if (b.active && (!a || !a.active)) {
      const n = await customValueCount(tx, tenantId, b.form, b.key);
      if (n > 0) out.push({ id: `cf:${k}:archive`, text: `الخانة «${b.label}» ستُؤرشف وفيها ${n} قيمة: تختفي من الشاشات وتبقى محفوظة، وتعود عند إعادة التفعيل.` });
    }
  }
  // قاعدة جديدة أو أشد: كم قيمة محفوظة تخالفها (لا تتغير، لكن تعديل سجلها سيطلب تصحيحها)
  for (const [k, a] of nextCustom) {
    const b = prevCustom.get(k);
    if (!b || !a.active || !a.rules || JSON.stringify(a.rules) === JSON.stringify(b.rules)) continue;
    const { rows } = await tx.query<{ value: string | number | boolean }>(
      `SELECT v.value FROM custom_field_values v JOIN tenant_custom_fields f ON f.tenant_id = v.tenant_id AND f.id = v.field_id
        WHERE v.tenant_id = $1 AND f.form = $2 AND f.key = $3 LIMIT 20000`,
      [tenantId, a.form, a.key],
    );
    const n = rows.filter((r) => ruleError(a.type, a.rules, r.value) !== null).length;
    if (n > 0) out.push({ id: `cf:${k}:rules`, text: `${n} قيمة محفوظة في «${a.label}» تخالف القاعدة الجديدة: تبقى كما هي، ويُطلب تصحيحها عند تعديل سجلها.` });
  }
  for (const [k, a] of nextCustom) {
    const b = prevCustom.get(k);
    if (!a.active || !a.required || (b && b.active && b.required)) continue;
    const total = await recordCount(tx, tenantId, a.form);
    const filled = b ? await customValueCount(tx, tenantId, a.form, a.key) : 0;
    const missing = Math.max(total - filled, 0);
    out.push({
      id: `cf:${k}:required`,
      text: `«${a.label}» إلزامية في ${FORM_LABELS[a.form]}${missing > 0 ? `، ولدى العميل ${missing} ${RECORD_TABLE[a.form].noun} بلا قيمة فيها` : ""}${["template", "variant", "location"].includes(a.form) ? ". أي إنشاء لا يرسلها (الاستيراد، البيانات التجريبية) سيُرفض." : "."}`,
    });
  }

  for (const def of FEATURES) {
    if (editionHasFeature(edition, def.id) && featureOn(before, def.id, edition) && !featureOn(after, def.id, edition) && def.dbEnforced) {
      out.push({ id: `feature:${def.id}`, text: `قفل «${def.label}» يُفرض في قاعدة البيانات: أي عملية للعميل عليها تُرفض فوراً، حتى من الأجهزة غير المتصلة عند مزامنتها.` });
    }
  }
  return out;
}

/** بصمة قصيرة لقائمة التحذيرات: التأكيد يصلح لهذه التحذيرات بعينها فقط. */
export function impactToken(warnings: readonly ImpactWarning[]): string {
  let h = 0x811c9dc5;
  for (const ch of warnings.map((w) => w.id).join("|")) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** يُرمى عندما يحتاج التغيير تأكيداً صريحاً بعد عرض أثره (لا يُطبَّق شيء). */
export class ImpactConfirmationRequired extends Error {
  constructor(
    readonly warnings: readonly ImpactWarning[],
    readonly token: string,
  ) {
    super("impact confirmation required");
  }
}
