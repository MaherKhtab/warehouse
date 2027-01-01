// خدمات الكتالوج: قوالب ونسخ بخصائص JSONB يتحقق منها preset القطاع قبل الكتابة.
import { SearchIndex } from "../../lib/search/engine";
import { understandQuery } from "../../lib/search/query";
import { priceFromUsd } from "./usd-pricing";
import { validateBarcode } from "../barcode/gtin";
import { DomainError, translateDbError } from "../db/errors";
import { assertUuid, withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import {
  buildVariantMatrix,
  getPreset,
  isSectorId,
  resolveTemplateFlags,
  validateAttributes,
  type Attributes,
  type FieldLevel,
  type SectorId,
  type SectorPreset,
} from "../presets";
import { variantNameFrom } from "../presets/variant-name";
import { customizePreset, resolveForm, type TenantCustomization } from "../customization";
import { applyCustomValuesOnCreate, enforceCoreFields, fieldsOfRecord, loadCustomization } from "./customization";
import type { ItemFacts } from "../item-facts";
import { loadItemFacts } from "./item-facts";

export interface ProductTemplate {
  id: string;
  sector: SectorId;
  name: string;
  category: string | null;
  brand: string | null;
  unit: string;
  basePrice: string;
  baseCost: string;
  allowFractional: boolean;
  trackSerial: boolean;
  trackLot: boolean;
  isKit: boolean;
  /** أُوقف: لا يظهر في البيع والقوائم، ويبقى سجله. */
  archived: boolean;
  attributes: Attributes;
}

export interface ProductVariant {
  id: string;
  templateId: string;
  sku: string;
  barcode: string | null;
  name: string | null;
  price: string | null;
  /** السعر بالدولار إن كان الصنف يتبع سعر الصرف. */
  priceUsd: string | null;
  cost: string | null;
  /** حد إعادة الطلب (null = بلا تنبيه). */
  reorderPoint: string | null;
  attributes: Attributes;
}

interface TemplateRow {
  id: string;
  sector: string;
  name: string;
  category: string | null;
  brand: string | null;
  unit: string;
  base_price: string;
  base_cost: string;
  allow_fractional: boolean;
  track_serial: boolean;
  track_lot: boolean;
  is_kit: boolean;
  status: string;
  attributes: Attributes;
}

interface VariantRow {
  id: string;
  template_id: string;
  sku: string;
  barcode: string | null;
  name: string | null;
  price: string | null;
  price_usd: string | null;
  cost: string | null;
  reorder_point: string | null;
  attributes: Attributes;
}

function templateColumns(alias = ""): string {
  const a = alias ? `${alias}.` : "";
  return `${a}id, ${a}sector, ${a}name, ${a}category, ${a}brand, ${a}unit, ${a}base_price::text AS base_price,
  ${a}base_cost::text AS base_cost, ${a}allow_fractional, ${a}track_serial, ${a}track_lot, ${a}is_kit, ${a}status, ${a}attributes`;
}
const TEMPLATE_COLUMNS = templateColumns();
const VARIANT_COLUMNS = `id, template_id, sku, barcode, name, price::text AS price, trim_scale(price_usd)::text AS price_usd, cost::text AS cost,
  reorder_point::text AS reorder_point, attributes`;

function toTemplate(r: TemplateRow): ProductTemplate {
  if (!isSectorId(r.sector)) throw new DomainError("SECTOR_DISABLED", `قطاع غير معروف: ${r.sector}`);
  return {
    id: r.id,
    sector: r.sector,
    name: r.name,
    category: r.category,
    brand: r.brand,
    unit: r.unit,
    basePrice: r.base_price,
    baseCost: r.base_cost,
    allowFractional: r.allow_fractional,
    trackSerial: r.track_serial,
    trackLot: r.track_lot,
    isKit: r.is_kit,
    archived: r.status === "archived",
    attributes: r.attributes,
  };
}

function toVariant(r: VariantRow): ProductVariant {
  return {
    id: r.id,
    templateId: r.template_id,
    sku: r.sku,
    barcode: r.barcode,
    name: r.name,
    price: r.price,
    priceUsd: r.price_usd,
    cost: r.cost,
    reorderPoint: r.reorder_point,
    attributes: r.attributes,
  };
}

function validateOrThrow(preset: SectorPreset, level: FieldLevel, attributes: unknown): Attributes {
  const result = validateAttributes(preset, level, attributes);
  if (!result.ok) throw new DomainError("VALIDATION", "خصائص غير صالحة للقطاع", result.issues);
  return result.value;
}

export interface CreateTemplateInput {
  sector: SectorId;
  name: string;
  category?: string;
  brand?: string;
  unit?: string;
  basePrice?: number | string;
  baseCost?: number | string;
  trackSerial?: boolean;
  trackLot?: boolean;
  isKit?: boolean;
  attributes?: Record<string, unknown>;
  /** قيم الخانات المخصصة للمتجر (المفتاح = key الخانة). */
  custom?: Record<string, unknown>;
}

export async function createProductTemplate(
  db: Database,
  tenantId: string,
  input: CreateTemplateInput,
): Promise<ProductTemplate> {
  return withTenant(db, tenantId, (tx) => insertTemplate(tx, tenantId, input));
}

export interface FirstVariantInput {
  /** فارغ = رمز تلقائي (P-0001). */
  sku?: string;
  barcode?: string;
  /** سعر بالدولار يتبع سعر الصرف (يغني عن السعر الأساسي). */
  priceUsd?: number;
  /** أول سعر صرف، إن لم يُحفظ في المتجر سعر بعد. */
  usdRate?: number;
  reorderPoint?: string;
  attributes?: Record<string, unknown>;
}

/**
 * صنف جاهز للبيع والاستلام فوراً: القالب ونسخته الأولى معاً أو لا شيء.
 * إن كان المتجر يفرض خانات أخرى على النسخة لم تُملأ هنا، يُنشأ القالب وحده وتُكمَل نسخته من صفحته (variant = null).
 */
export async function createProduct(
  db: Database,
  tenantId: string,
  input: CreateTemplateInput,
  first: FirstVariantInput,
): Promise<{ template: ProductTemplate; variant: ProductVariant | null }> {
  return withTenant(db, tenantId, async (tx) => {
    // قبل نقطة الحفظ: سعر الصرف الجديد والسعر الأساسي يبقيان ولو أُجّلت النسخة الأولى
    const basePrice = first.priceUsd === undefined ? input.basePrice : await priceFromUsd(tx, tenantId, first.priceUsd, first.usdRate);
    const template = await insertTemplate(tx, tenantId, { ...input, basePrice });
    const customization = await loadCustomization(tx, tenantId);
    await tx.query("SAVEPOINT first_variant");
    try {
      const sku = first.sku?.trim() || (await nextSku(tx));
      const variant = await insertVariant(tx, tenantId, template, { templateId: template.id, sku, barcode: first.barcode, priceUsd: first.priceUsd, reorderPoint: first.reorderPoint, attributes: first.attributes }, customization);
      return { template, variant };
    } catch (error) {
      const e = translateDbError(error);
      // خطأ فيما كتبه المستخدم هنا (باركود مكرر أو غير صالح، رمز مستخدم): يُرفض الكل ليصححه
      const typed = e instanceof DomainError && (e.code !== "VALIDATION" || (Array.isArray(e.details) && e.details.some((i: { key?: string }) => i?.key === "barcode" || i?.key === "sku")));
      if (!(e instanceof DomainError) || typed) throw e;
      await tx.query("ROLLBACK TO SAVEPOINT first_variant");
      return { template, variant: null };
    }
  });
}

/** الرمز التلقائي التالي: P-0001، P-0002… */
export async function nextSku(tx: SqlClient): Promise<string> {
  const { rows } = await tx.query<{ n: number }>(
    "SELECT coalesce(max(substring(sku from '^P-([0-9]{1,8})$')::int), 0) + 1 AS n FROM product_variants WHERE sku ~ '^P-[0-9]{1,8}$'",
  );
  return `P-${String(Number(rows[0]?.n ?? 1)).padStart(4, "0")}`;
}

async function insertTemplate(tx: SqlClient, tenantId: string, input: CreateTemplateInput): Promise<ProductTemplate> {
  if (!isSectorId(input.sector)) throw new DomainError("VALIDATION", "قطاع غير معروف");
  const preset = getPreset(input.sector);
  const flags = resolveTemplateFlags(preset, {
    unit: input.unit ?? preset.defaultUnit,
    trackSerial: input.trackSerial,
    trackLot: input.trackLot,
    isKit: input.isKit,
  });
  if (!flags.ok) throw new DomainError("VALIDATION", flags.errors.join("؛ "), flags.errors);

  // تخصيص هذا المتجر وحده (RLS): خانات مخفية/إلزامية، خصائص قطاع معدّلة، وخانات مخصصة
  const c = await loadCustomization(tx, tenantId);
  const core = enforceCoreFields(resolveForm("template", [preset], c), {
    category: input.category,
    brand: input.brand,
    base_price: input.basePrice,
    base_cost: input.baseCost,
  });
  const attributes = validateOrThrow(customizePreset(preset, "template", c), "template", input.attributes);
  const { rows } = await tx.query<TemplateRow>(
    `INSERT INTO product_templates
       (tenant_id, sector, name, category, brand, unit, base_price, base_cost,
        allow_fractional, track_serial, track_lot, is_kit, attributes)
     VALUES ($1, $2, $3, $4, $5, $6, $7::numeric, $8::numeric, $9, $10, $11, $12, $13::jsonb)
     RETURNING ${TEMPLATE_COLUMNS}`,
    [
      tenantId,
      input.sector,
      input.name,
      core.category ?? null,
      core.brand ?? null,
      flags.flags.unit,
      String(core.base_price ?? 0),
      String(core.base_cost ?? 0),
      flags.flags.allowFractional,
      flags.flags.trackSerial,
      flags.flags.trackLot,
      flags.flags.isKit,
      JSON.stringify(attributes),
    ],
  );
  const template = toTemplate(rows[0] as TemplateRow);
  await applyCustomValuesOnCreate(tx, tenantId, "template", template.id, c, input.custom, fieldsOfRecord(template));
  return template;
}

export interface TemplateEdit {
  name: string;
  category?: string | null;
  brand?: string | null;
  basePrice: number | string;
  baseCost: number | string;
  /** رقم القطعة: غير مُمرَّر = لا يُلمس، وفارغ = يُمحى. */
  partNumber?: string;
}

/** تعديل تعريف الصنف. الوحدة وأعلام التتبع ثابتة بعد الإنشاء: الحركات المسجّلة مبنية عليها. */
export async function updateProductTemplate(db: Database, tenantId: string, templateId: string, edit: TemplateEdit): Promise<ProductTemplate> {
  const name = edit.name.trim();
  if (!name || name.length > 200) throw new DomainError("VALIDATION", "اكتب اسم الصنف (حتى 200 حرف)", [{ key: "name", message: "مطلوب" }]);
  const part = edit.partNumber?.trim();
  if (part && part.length > 40) throw new DomainError("VALIDATION", "رقم القطعة حتى 40 حرفاً", [{ key: "partNumber", message: "طويل" }]);
  return withTenant(db, tenantId, async (tx) => {
    const current = await loadTemplate(tx, templateId);
    const core = enforceCoreFields(resolveForm("template", [getPreset(current.sector)], await loadCustomization(tx, tenantId)), {
      category: edit.category ?? undefined,
      brand: edit.brand ?? undefined,
      base_price: edit.basePrice,
      base_cost: edit.baseCost,
    });
    const { rows } = await tx.query<TemplateRow>(
      `UPDATE product_templates SET name = $2, category = $3, brand = $4, base_price = $5::numeric, base_cost = $6::numeric, updated_at = now(),
              attributes = CASE WHEN $7::text IS NULL THEN attributes WHEN $7 = '' THEN attributes - 'part_number' ELSE attributes || jsonb_build_object('part_number', $7::text) END
        WHERE id = $1 RETURNING ${TEMPLATE_COLUMNS}`,
      [templateId, name, core.category ?? null, core.brand ?? null, String(core.base_price || 0), String(core.base_cost || 0), part ?? null],
    );
    return toTemplate(rows[0] as TemplateRow);
  });
}

export interface VariantEdit {
  sku: string;
  /** فارغ = يعود للاسم المشتق من اللون والمقاس. */
  name?: string | null;
  barcode?: string | null;
  /** فارغ = يرث السعر الأساسي. */
  price?: number | string | null;
  /** رقم = سعر يتبع الصرف، null = يُفك ربطه ويصير price ثابتاً، غير مُمرَّر = المسعَّر بالدولار لا يُلمس سعره. */
  priceUsd?: number | null;
  usdRate?: number;
  cost?: number | string | null;
}

/** تعديل نسخة: الرمز والاسم والباركود والسعر والتكلفة. الحركات مرتبطة بالمعرّف الداخلي فلا تتأثر بتغيير الرمز. */
export async function updateProductVariant(db: Database, tenantId: string, variantId: string, edit: VariantEdit): Promise<ProductVariant> {
  assertUuid(variantId, "variantId");
  const sku = edit.sku.trim();
  if (!sku) throw new DomainError("VALIDATION", "الرمز مطلوب", [{ key: "sku", message: "مطلوب" }]);
  let barcode: string | null = null;
  if (edit.barcode?.trim()) {
    const check = validateBarcode(edit.barcode);
    if (!check.ok) throw new DomainError("VALIDATION", check.message, [{ key: "barcode", message: check.message }]);
    barcode = check.value;
  }
  const amount = (v: number | string | null | undefined, label: string): string | null => {
    if (v === null || v === undefined || v === "") return null;
    if (!(Number(v) >= 0)) throw new DomainError("VALIDATION", `${label} رقم موجب أو صفر`);
    return String(v);
  };
  const price = amount(edit.price, "السعر");
  const cost = amount(edit.cost, "التكلفة");
  return withTenant(db, tenantId, async (tx) => {
    const { rows: found } = await tx.query<VariantRow>(`SELECT ${VARIANT_COLUMNS} FROM product_variants WHERE id = $1 FOR UPDATE`, [variantId]);
    if (!found[0]) throw new DomainError("NOT_FOUND", "النسخة غير موجودة");
    const template = await loadTemplate(tx, found[0].template_id);
    const was = found[0];
    let usd = was.price_usd;
    let nextPrice = usd === null ? price : was.price;
    if (edit.priceUsd === null) [usd, nextPrice] = [null, price];
    // سعر دولاري لم يتغير لا يُعاد حسابه: قد يكون السعر معدّلاً بنسبة أو بتقريب
    else if (edit.priceUsd !== undefined && (usd === null || Number(usd) !== edit.priceUsd))
      [usd, nextPrice] = [String(edit.priceUsd), String(await priceFromUsd(tx, tenantId, edit.priceUsd, edit.usdRate))];
    const { rows } = await tx.query<VariantRow>(
      `UPDATE product_variants SET sku = $2, name = $3, barcode = $4, cost = $6::numeric, updated_at = now(),
              price = $5::numeric, price_usd = $7::numeric
        WHERE id = $1 RETURNING ${VARIANT_COLUMNS}`,
      [variantId, sku, edit.name?.trim() || variantNameFrom(found[0].attributes, template.name), barcode, nextPrice, cost, usd],
    );
    return toVariant(rows[0] as VariantRow);
  });
}

/**
 * حذف صنف: ما لم تُسجَّل عليه حركة أو فاتورة يُحذف نهائياً، وما له سجل يُوقَف (يختفي من البيع والقوائم ويبقى في الدفاتر).
 * صنف له رصيد لا يُوقَف حتى لا تضيع بضاعة من الجرد.
 */
export async function removeProduct(db: Database, tenantId: string, templateId: string): Promise<"deleted" | "archived"> {
  return withTenant(db, tenantId, async (tx) => {
    await loadTemplate(tx, templateId);
    const { rows: stock } = await tx.query<{ qty: string }>(
      `SELECT coalesce(sum(s.quantity), 0)::text AS qty FROM stock_items s
         JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
         JOIN product_variants v ON v.tenant_id = s.tenant_id AND v.id = s.variant_id
        WHERE v.template_id = $1 AND NOT l.is_virtual`,
      [templateId],
    );
    const qty = Number(stock[0]?.qty ?? 0);
    if (qty !== 0) throw new DomainError("VALIDATION", `في المخزون ${qty} من هذا الصنف. اصرفها أو صحّح رصيدها أولاً ثم احذفه`);
    await tx.query("SAVEPOINT remove_product");
    try {
      await tx.query("DELETE FROM product_templates WHERE id = $1", [templateId]);
      return "deleted";
    } catch (error) {
      const e = translateDbError(error);
      if (!(e instanceof DomainError)) throw e;
      await tx.query("ROLLBACK TO SAVEPOINT remove_product");
    }
    await setStatus(tx, templateId, "archived");
    return "archived";
  });
}

/** يعيد صنفاً أُوقف إلى البيع والقوائم. */
export async function restoreProduct(db: Database, tenantId: string, templateId: string): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    await loadTemplate(tx, templateId);
    await setStatus(tx, templateId, "active");
  });
}

/** القالب ونسخه معاً، فتستبعده كل القوائم سواء فحصت حالة الصنف أو النسخة. */
async function setStatus(tx: SqlClient, templateId: string, status: "active" | "archived"): Promise<void> {
  await tx.query("UPDATE product_templates SET status = $2, updated_at = now() WHERE id = $1", [templateId, status]);
  await tx.query("UPDATE product_variants SET status = $2, updated_at = now() WHERE template_id = $1", [templateId, status]);
}

async function loadTemplate(tx: SqlClient, templateId: string): Promise<ProductTemplate> {
  assertUuid(templateId, "templateId");
  const { rows } = await tx.query<TemplateRow>(
    `SELECT ${TEMPLATE_COLUMNS} FROM product_templates WHERE id = $1`,
    [templateId],
  );
  if (!rows[0]) throw new DomainError("NOT_FOUND", "القالب غير موجود");
  return toTemplate(rows[0]);
}

export interface CreateVariantInput {
  templateId: string;
  sku: string;
  barcode?: string;
  name?: string;
  price?: number | string;
  /** سعر بالدولار يتبع سعر الصرف (يغني عن price). */
  priceUsd?: number;
  usdRate?: number;
  cost?: number | string;
  reorderPoint?: number | string;
  attributes?: Record<string, unknown>;
  /** قيم الخانات المخصصة للمتجر (المفتاح = key الخانة). */
  custom?: Record<string, unknown>;
}

async function insertVariant(
  tx: SqlClient,
  tenantId: string,
  template: ProductTemplate,
  input: CreateVariantInput,
  c: TenantCustomization,
): Promise<ProductVariant> {
  const preset = getPreset(template.sector);
  let price = input.price;
  if (input.priceUsd !== undefined) price = await priceFromUsd(tx, tenantId, input.priceUsd, input.usdRate);
  const core = enforceCoreFields(resolveForm("variant", [preset], c), {
    barcode: input.barcode,
    price,
    cost: input.cost,
    reorder_point: input.reorderPoint,
  });
  const attributes = validateOrThrow(customizePreset(preset, "variant", c), "variant", input.attributes);
  let barcode: string | null = null;
  if (core.barcode !== undefined && core.barcode.trim() !== "") {
    const check = validateBarcode(core.barcode);
    if (!check.ok) throw new DomainError("VALIDATION", check.message, [{ key: "barcode", message: check.message }]);
    barcode = check.value;
  }
  const { rows } = await tx.query<VariantRow>(
    `INSERT INTO product_variants (tenant_id, template_id, sku, barcode, name, price, cost, attributes, reorder_point, price_usd)
     VALUES ($1, $2, $3, $4, $5, $6::numeric, $7::numeric, $8::jsonb, $9::numeric, $10::numeric)
     RETURNING ${VARIANT_COLUMNS}`,
    [
      tenantId,
      template.id,
      input.sku.trim(),
      barcode,
      input.name?.trim() || variantNameFrom(attributes, template.name),
      core.price === undefined || core.price === "" ? null : String(core.price),
      core.cost === undefined || core.cost === "" ? null : String(core.cost),
      JSON.stringify(attributes),
      core.reorder_point === undefined || core.reorder_point === "" ? null : String(core.reorder_point),
      input.priceUsd === undefined ? null : String(input.priceUsd),
    ],
  );
  const variant = toVariant(rows[0] as VariantRow);
  await applyCustomValuesOnCreate(tx, tenantId, "variant", variant.id, c, input.custom, fieldsOfRecord({ attributes: variant.attributes }));
  return variant;
}

export async function createProductVariant(
  db: Database,
  tenantId: string,
  input: CreateVariantInput,
): Promise<ProductVariant> {
  return withTenant(db, tenantId, async (tx) =>
    insertVariant(tx, tenantId, await loadTemplate(tx, input.templateId), input, await loadCustomization(tx, tenantId)),
  );
}

function buildMatrixOrThrow(
  preset: SectorPreset,
  baseSku: string,
  axisValues: Readonly<Record<string, readonly string[]>>,
) {
  try {
    return buildVariantMatrix(preset, baseSku, axisValues);
  } catch (e) {
    throw new DomainError("VALIDATION", e instanceof Error ? e.message : String(e));
  }
}

/** يولّد كل نسخ المصفوفة (مقاس × لون...) في معاملة واحدة: إما كلها أو لا شيء. */
/** يضبط حد إعادة الطلب لنسخة (null يلغي التنبيه). تعريف وصفي، لا يمس الأرصدة. */
export async function setReorderPoint(
  db: Database,
  tenantId: string,
  variantId: string,
  reorderPoint: number | string | null,
): Promise<ProductVariant> {
  const value = reorderPoint === null || reorderPoint === "" ? null : String(reorderPoint);
  if (value !== null && !(Number(value) >= 0)) {
    throw new DomainError("VALIDATION", "حد إعادة الطلب رقم موجب أو صفر", [{ key: "reorderPoint", message: "غير صالح" }]);
  }
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<VariantRow>(
      `UPDATE product_variants SET reorder_point = $2::numeric WHERE id = $1 RETURNING ${VARIANT_COLUMNS}`,
      [variantId, value],
    );
    if (!rows[0]) throw new DomainError("NOT_FOUND", "النسخة غير موجودة");
    return toVariant(rows[0]);
  });
}

export async function createVariantMatrix(
  db: Database,
  tenantId: string,
  templateId: string,
  baseSku: string,
  axisValues: Readonly<Record<string, readonly string[]>>,
  /** خانات مخصصة تُطبَّق على كل النسخ المولّدة. */
  custom?: Record<string, unknown>,
): Promise<ProductVariant[]> {
  return withTenant(db, tenantId, async (tx) => {
    const template = await loadTemplate(tx, templateId);
    const c = await loadCustomization(tx, tenantId);
    const matrix = buildMatrixOrThrow(getPreset(template.sector), baseSku, axisValues);
    const created: ProductVariant[] = [];
    for (const v of matrix) {
      created.push(await insertVariant(tx, tenantId, template, { templateId, sku: v.sku, attributes: v.attributes, custom }, c));
    }
    return created;
  });
}

/** بحث بالاحتواء على JSONB (@>) — يستفيد من فهرس GIN (jsonb_path_ops). */
export async function findVariantsByAttributes(
  db: Database,
  tenantId: string,
  filter: Attributes,
): Promise<ProductVariant[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<VariantRow>(
      `SELECT ${VARIANT_COLUMNS} FROM product_variants WHERE attributes @> $1::jsonb ORDER BY sku`,
      [JSON.stringify(filter)],
    );
    return rows.map(toVariant);
  });
}

export async function getVariantBySku(db: Database, tenantId: string, sku: string): Promise<ProductVariant | null> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<VariantRow>(`SELECT ${VARIANT_COLUMNS} FROM product_variants WHERE sku = $1`, [sku]);
    return rows[0] ? toVariant(rows[0]) : null;
  });
}

export interface TemplateSummary extends ProductTemplate {
  variantCount: number;
  /** ما يميّزه في مهنته، لسطر تحت اسمه. */
  facts: readonly string[];
}

/** قائمة القوالب مع عدد النسخ، اختيارياً لقطاع واحد. */
export async function listTemplates(
  db: Database,
  tenantId: string,
  filter: { sector?: SectorId; q?: string; archived?: boolean } = {},
): Promise<TemplateSummary[]> {
  const q = filter.q?.trim().slice(0, 80) || "";
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<TemplateRow & { variant_count: number | string; words: string | null; codes: (string | null)[] | null }>(
      `SELECT ${templateColumns("t")},
              (SELECT count(*) FROM product_variants v WHERE v.tenant_id = t.tenant_id AND v.template_id = t.id)
                AS variant_count,
              CASE WHEN $3 THEN (SELECT string_agg(v.name, ' ') FROM product_variants v WHERE v.tenant_id = t.tenant_id AND v.template_id = t.id) END AS words,
              CASE WHEN $3 THEN (SELECT array_agg(v.sku) || array_agg(v.barcode) FROM product_variants v WHERE v.tenant_id = t.tenant_id AND v.template_id = t.id) END AS codes
         FROM product_templates t
        WHERE ($1::text IS NULL OR t.sector = $1)
          AND (t.status = 'archived') = $2
        ORDER BY t.created_at DESC`,
      [filter.sector ?? null, filter.archived === true, q !== ""],
    );
    // البحث بمحرّك واحد للكتابة والصوت (lib/search): لهجة وجموع وأخطاء إملائية، والأقرب أولاً
    const facts = await loadItemFacts(tx, tenantId);
    const found = q ? new SearchIndex(rows, (r) => ({ name: r.name, codes: [...(r.codes ?? []), ...facts(r.id).codes], extra: [r.words ?? "", r.category ?? "", r.brand ?? "", facts(r.id).words] })).search(understandQuery(q).text || q, 500).map((h) => h.item) : rows;
    return found.map((r) => ({ ...toTemplate(r), variantCount: Number(r.variant_count), facts: facts(r.id).line }));
  });
}

/** قالب واحد مع كل نسخه. */
export async function getTemplateDetail(
  db: Database,
  tenantId: string,
  templateId: string,
): Promise<{ template: ProductTemplate; variants: ProductVariant[] } | null> {
  assertUuid(templateId, "templateId");
  return withTenant(db, tenantId, async (tx) => {
    const t = await tx.query<TemplateRow>(`SELECT ${TEMPLATE_COLUMNS} FROM product_templates WHERE id = $1`, [templateId]);
    if (!t.rows[0]) return null;
    const v = await tx.query<VariantRow>(
      `SELECT ${VARIANT_COLUMNS} FROM product_variants WHERE template_id = $1 ORDER BY sku`,
      [templateId],
    );
    return { template: toTemplate(t.rows[0]), variants: v.rows.map(toVariant) };
  });
}

export interface StockableVariant {
  id: string;
  sku: string;
  barcode: string | null;
  label: string;
  /** اسم القالب + اسم النسخة: للمطابقة الصوتية والبحث (label وحده قد يكون "مقاس L" فقط). */
  fullName: string;
  sector: SectorId;
  unit: string;
  allowFractional: boolean;
  trackSerial: boolean;
  trackLot: boolean;
  /** ما يميّزه في مهنته: يُعرض ويُبحث به في كل قائمة اختيار. */
  facts: ItemFacts;
}

/** النسخ النشطة مع أعلام التتبع — لنماذج الحركات المخزنية. */
export async function listStockableVariants(db: Database, tenantId: string): Promise<StockableVariant[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      template_id: string;
      sku: string;
      barcode: string | null;
      label: string;
      full_name: string;
      sector: string;
      unit: string;
      allow_fractional: boolean;
      track_serial: boolean;
      track_lot: boolean;
    }>(
      `SELECT v.id, t.id AS template_id, v.sku, v.barcode, btrim(t.name || ' ' || coalesce(v.name, '')) AS label,
              btrim(t.name || ' ' || coalesce(v.name, '')) AS full_name, t.sector, t.unit,
              t.allow_fractional, t.track_serial, t.track_lot
         FROM product_variants v
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE v.status = 'active' AND t.status = 'active'
        ORDER BY v.sku`,
    );
    const facts = await loadItemFacts(tx, tenantId);
    return rows.filter((r) => isSectorId(r.sector)).map((r) => ({
      id: r.id,
      facts: facts(r.template_id),
      sku: r.sku,
      barcode: r.barcode,
      label: r.label,
      fullName: r.full_name,
      sector: r.sector as SectorId,
      unit: r.unit,
      allowFractional: r.allow_fractional,
      trackSerial: r.track_serial,
      trackLot: r.track_lot,
    }));
  });
}

export interface LabelVariantRow {
  id: string;
  templateId: string;
  sku: string;
  barcode: string | null;
  name: string;
  price: string;
  sector: SectorId;
  attributes: Attributes;
  isKit: boolean;
}

/** النسخ النشطة مع ما يلزم للملصقات (الاسم الكامل والسعر الفعلي والخصائص). */
export async function listLabelVariants(db: Database, tenantId: string): Promise<LabelVariantRow[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      template_id: string;
      sku: string;
      barcode: string | null;
      name: string;
      price: string;
      sector: string;
      attributes: Attributes;
      is_kit: boolean;
    }>(
      `SELECT v.id, v.template_id, v.sku, v.barcode,
              CASE WHEN v.name IS NULL THEN t.name ELSE t.name || ' — ' || v.name END AS name,
              coalesce(v.price, t.base_price)::text AS price, t.sector, v.attributes, t.is_kit
         FROM product_variants v
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE v.status = 'active'
        ORDER BY t.name, v.sku`,
    );
    return rows
      .filter((r) => isSectorId(r.sector))
      .map((r) => ({
        id: r.id,
        templateId: r.template_id,
        sku: r.sku,
        barcode: r.barcode,
        name: r.name,
        price: r.price,
        sector: r.sector as SectorId,
        attributes: r.attributes,
        isKit: r.is_kit,
      }));
  });
}
