// استيراد الأصناف من جدول (Excel/CSV) في معاملة واحدة ذرية: إما يُستورد الملف كله أو لا شيء.
// يمر عبر نفس خدمات الكتالوج (تحقق القطاع والخانات المخصصة) والدفتر (الكمية الافتتاحية حركة استلام موثّقة).
// RLS للمتجر في كل خطوة؛ الرموز والباركودات الموجودة مسبقاً في المتجر تُرفض برقم سطرها.
import { normalizeCategory } from "../catalog-board";
import { customColumns, productKey, unitIdFromLabel, type ImportIssue, type ImportRow } from "../catalog-import";
import { formatCustomValue } from "../customization";
import { DomainError } from "../db/errors";
import { inSingleTransaction, withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import { getActiveFields, getPreset, type SectorId } from "../presets";
import { createProductTemplate, createProductVariant } from "./catalog";
import { getCustomValues, getTenantCustomization, setRecordCustomValues } from "./customization";
import { toCsv } from "./export";
import { receiveStock } from "./inventory";

export interface ImportResult {
  templates: number;
  variants: number;
  received: number;
  totalQuantity: number;
  /** أصناف موجودة عُبّئت خاناتها المخصصة (لا يتغيّر فيها سعر ولا كمية). */
  updated: number;
}

const PLACEHOLDER = "غير محدد";

function issueText(e: unknown): string {
  if (e instanceof DomainError) {
    const details = Array.isArray(e.details) ? (e.details as { message?: unknown }[]).map((d) => (typeof d?.message === "string" ? d.message : "")).filter(Boolean) : [];
    return details.length ? `${e.message}: ${details.join("، ")}` : e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

/** يعبّئ الخانات المخصصة لأصناف موجودة بالرمز نفسه. الخلية الفارغة لا تمسح قيمة محفوظة. يعيد الأسطر التي عولجت. */
async function updateCustomValues(tx: Database, tenantId: string, rows: readonly ImportRow[]): Promise<Set<ImportRow>> {
  const found = await withTenant(tx, tenantId, async (q) => {
    const r = await q.query<{ sku: string; id: string; template_id: string }>("SELECT lower(sku) AS sku, id, template_id FROM product_variants WHERE lower(sku) = ANY ($1::text[])", [rows.map((x) => x.sku.toLowerCase())]);
    return new Map(r.rows.map((x) => [x.sku, x]));
  });
  const done = new Set<ImportRow>();
  for (const r of rows) {
    const v = found.get(r.sku.toLowerCase());
    if (!v) continue;
    for (const [form, id, values] of [["template", v.template_id, r.custom.template], ["variant", v.id, r.custom.variant]] as const) {
      if (Object.keys(values).length === 0) continue;
      const now = (await getCustomValues(tx, tenantId, form, [id])).get(id);
      try {
        await setRecordCustomValues(tx, tenantId, form, id, { ...now, ...values });
      } catch (e) {
        throw new DomainError("VALIDATION", `السطر ${r.line}: ${issueText(e)}`, [{ line: r.line, message: issueText(e) }], { cause: e });
      }
    }
    done.add(r);
  }
  return done;
}

/** كل الأصناف بأعمدة الاستيراد نفسها ومعها الخانات المخصصة: يُعدَّل الملف في Excel ثم يُستورد لتعبئة الخانات. */
export async function exportProductsCsv(db: Database, tenantId: string): Promise<string> {
  const c = await getTenantCustomization(db, tenantId);
  const columns = customColumns(c);
  const rows = await withTenant(db, tenantId, async (tx) =>
    (
      await tx.query<{ id: string; template_id: string; name: string; variant: string | null; sku: string; barcode: string | null; category: string | null; brand: string | null; unit: string; sector: SectorId; price: string; cost: string; on_hand: string; reorder: string | null; attributes: Record<string, unknown> }>(
        `SELECT v.id, t.id AS template_id, t.name, v.name AS variant, v.sku, v.barcode, t.category, t.brand, t.unit, t.sector,
                trim_scale(coalesce(v.price, t.base_price))::text AS price, trim_scale(coalesce(v.cost, t.base_cost))::text AS cost,
                trim_scale(coalesce((SELECT sum(s.quantity) FROM stock_items s JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
                                      WHERE s.tenant_id = v.tenant_id AND s.variant_id = v.id AND NOT l.is_virtual), 0))::text AS on_hand,
                trim_scale(v.reorder_point)::text AS reorder, t.attributes || v.attributes AS attributes
           FROM product_variants v JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
          ORDER BY t.name, v.sku`,
      )
    ).rows,
  );
  const [templates, variants] = await Promise.all([
    getCustomValues(db, tenantId, "template", [...new Set(rows.map((r) => r.template_id))]),
    getCustomValues(db, tenantId, "variant", rows.map((r) => r.id)),
  ]);
  return toCsv(
    ["الاسم", "النسخة", "الرمز", "الباركود", "التصنيف", "العلامة", "الوحدة", "سعر البيع", "التكلفة", "الكمية", "حد الطلب", "اللون", "المقاس", "المادة", ...columns.map((x) => x.header)],
    rows.map((r) => [
      r.name, r.variant, r.sku, r.barcode, r.category, r.brand, getPreset(r.sector).units.find((u) => u.id === r.unit)?.label ?? r.unit, r.price, r.cost, r.on_hand, r.reorder,
      r.attributes.color, r.attributes.size ?? r.attributes.capacity, r.attributes.material,
      ...columns.map(({ field }) => {
        const v = (field.form === "template" ? templates.get(r.template_id) : variants.get(r.id))?.[field.key];
        return v === undefined ? "" : formatCustomValue(field, v);
      }),
    ]),
  );
}

/**
 * يستورد الصفوف (بعد buildImportRows) كأصناف للقطاع. الصفوف ذات الاسم والتصنيف نفسيهما = منتج واحد بعدة نسخ.
 * locationId: موقع الكمية الافتتاحية (إلزامي إن وُجدت كميات).
 */
export async function importCatalog(
  db: Database,
  tenantId: string,
  input: { sector: SectorId; rows: readonly ImportRow[]; locationId?: string | null; actor?: string; updateExisting?: boolean },
): Promise<ImportResult> {
  let rows = input.rows;
  if (rows.length === 0) throw new DomainError("VALIDATION", "لا صفوف للاستيراد");
  const preset = getPreset(input.sector);
  return inSingleTransaction(db, async (tx) => {
    // ── الموجود مسبقاً في المتجر ──
    const issues: ImportIssue[] = [];
    const updated = input.updateExisting ? await updateCustomValues(tx, tenantId, rows) : new Set<ImportRow>();
    rows = rows.filter((r) => !updated.has(r));
    if (rows.some((r) => r.qty > 0) && !input.locationId) throw new DomainError("VALIDATION", "اختر الموقع الذي توضع فيه الكميات الافتتاحية");
    await withTenant(tx, tenantId, async (q) => {
      const { rows: taken } = await q.query<{ sku: string; barcode: string | null }>(
        "SELECT lower(sku) AS sku, barcode FROM product_variants WHERE lower(sku) = ANY ($1::text[]) OR barcode = ANY ($2::text[])",
        [rows.map((r) => r.sku.toLowerCase()), rows.map((r) => r.barcode).filter((b): b is string => Boolean(b))],
      );
      const skus = new Set(taken.map((t) => t.sku));
      const codes = new Set(taken.map((t) => t.barcode).filter(Boolean));
      for (const r of rows) {
        if (skus.has(r.sku.toLowerCase())) issues.push({ line: r.line, message: `الرمز «${r.sku}» موجود مسبقاً في المتجر` });
        if (r.barcode && codes.has(r.barcode)) issues.push({ line: r.line, message: `الباركود «${r.barcode}» موجود مسبقاً في المتجر` });
      }
      if (input.locationId) {
        const { rows: loc } = await q.query<{ ok: boolean }>("SELECT NOT is_virtual AS ok FROM stock_locations WHERE id = $1", [input.locationId]);
        if (!loc[0]?.ok) issues.push({ line: 0, message: "موقع الكمية الافتتاحية غير صالح" });
      }
    });
    for (const r of rows) {
      if (r.qty > 0 && !Number.isInteger(r.qty) && !preset.features.fractionalUnits) issues.push({ line: r.line, message: "الكمية يجب أن تكون عدداً صحيحاً في هذا القطاع" });
      if (r.qty < 0) issues.push({ line: r.line, message: "الكمية لا تكون سالبة" });
      if (!unitIdFromLabel(r.unit, preset.units, preset.defaultUnit)) {
        issues.push({ line: r.line, message: `الوحدة «${r.unit}» غير معروفة؛ المتاح: ${preset.units.map((u) => u.label).join("، ")}` });
      }
    }
    if (issues.length) throw new DomainError("VALIDATION", `في الملف ${issues.length} خطأ؛ لم يُستورد شيء`, issues.slice(0, 50));

    // ── خصائص القطاع: تُملأ من الأعمدة، والإلزامي الناقص يأخذ «غير محدد» ──
    const templateFields = getActiveFields(preset, "template");
    const variantFields = getActiveFields(preset, "variant");
    const pick = (fields: typeof templateFields, r: ImportRow): Record<string, unknown> => {
      const out: Record<string, unknown> = {};
      for (const f of fields) {
        const value =
          f.key === "color" ? r.color : f.key === "size" || f.key === "capacity" ? r.size : f.key === "material" ? r.material : f.key === "brand" ? r.brand : null;
        if (value) out[f.key] = value;
        else if (f.required && f.type === "text") out[f.key] = PLACEHOLDER;
      }
      return out;
    };

    // ── التجميع: منتج لكل (اسم + تصنيف) ──
    const groups = new Map<string, ImportRow[]>();
    for (const r of rows) {
      const key = productKey(r);
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }

    const result: ImportResult = { templates: 0, variants: 0, received: 0, totalQuantity: 0, updated: updated.size };
    for (const group of groups.values()) {
      const first = group[0]!;
      let templateId: string;
      try {
        const template = await createProductTemplate(tx, tenantId, {
          sector: input.sector,
          name: first.name,
          category: normalizeCategory(first.category) ?? undefined,
          brand: first.brand ?? undefined,
          unit: unitIdFromLabel(first.unit, preset.units, preset.defaultUnit)!,
          basePrice: first.price ?? 0,
          baseCost: first.cost ?? 0,
          attributes: pick(templateFields, first),
          custom: first.custom.template,
        });
        templateId = template.id;
        result.templates++;
      } catch (e) {
        throw new DomainError("VALIDATION", `السطر ${first.line}: ${issueText(e)}`, [{ line: first.line, message: issueText(e) }], { cause: e });
      }
      for (const r of group) {
        try {
          const label = r.variant ?? ([r.size, r.color].filter(Boolean).join(" ") || undefined);
          const variant = await createProductVariant(tx, tenantId, {
            templateId,
            sku: r.sku,
            barcode: r.barcode ?? undefined,
            name: group.length > 1 || label ? label : undefined,
            price: r.price !== null && r.price !== first.price ? r.price : undefined,
            cost: r.cost !== null && r.cost !== first.cost ? r.cost : undefined,
            reorderPoint: r.reorder ?? undefined,
            attributes: pick(variantFields, r),
            custom: r.custom.variant,
          });
          result.variants++;
          if (r.qty > 0) {
            await receiveStock(tx, tenantId, {
              variantId: variant.id,
              locationId: input.locationId!,
              quantity: String(r.qty),
              reference: "استيراد افتتاحي",
              actor: input.actor ?? "استيراد",
            });
            result.received++;
            result.totalQuantity += r.qty;
          }
        } catch (e) {
          throw new DomainError("VALIDATION", `السطر ${r.line}: ${issueText(e)}`, [{ line: r.line, message: issueText(e) }], { cause: e });
        }
      }
    }
    return result;
  });
}
