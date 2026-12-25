// خدمات الكتالوج: قوالب ونسخ بخصائص JSONB يتحقق منها preset القطاع قبل الكتابة.
import { convertedPrice } from "../usd-pricing";
import { currentUsdRate } from "./usd-pricing";
import { validateBarcode } from "../barcode/gtin";
import { DomainError } from "../db/errors";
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
import { customizePreset, resolveForm, type TenantCustomization } from "../customization";
import { applyCustomValuesOnCreate, enforceCoreFields, fieldsOfRecord, loadCustomization } from "./customization";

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
  ${a}base_cost::text AS base_cost, ${a}allow_fractional, ${a}track_serial, ${a}track_lot, ${a}is_kit, ${a}attributes`;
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
  if (!isSectorId(input.sector)) throw new DomainError("VALIDATION", "قطاع غير معروف");
  const preset = getPreset(input.sector);
  const flags = resolveTemplateFlags(preset, {
    unit: input.unit ?? preset.defaultUnit,
    trackSerial: input.trackSerial,
    trackLot: input.trackLot,
    isKit: input.isKit,
  });
  if (!flags.ok) throw new DomainError("VALIDATION", flags.errors.join("؛ "), flags.errors);

  return withTenant(db, tenantId, async (tx) => {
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
  });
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
  if (input.priceUsd !== undefined) {
    if (!Number.isFinite(input.priceUsd) || input.priceUsd < 0) throw new DomainError("VALIDATION", "السعر بالدولار رقم موجب", [{ key: "priceUsd", message: "رقم موجب" }]);
    const fx = await currentUsdRate(tx);
    if (!fx) throw new DomainError("VALIDATION", "حدّد سعر صرف الدولار أولاً");
    price = convertedPrice(input.priceUsd, fx.rate, fx.step);
  }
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
      input.name ?? null,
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
}

/** قائمة القوالب مع عدد النسخ، اختيارياً لقطاع واحد. */
export async function listTemplates(
  db: Database,
  tenantId: string,
  filter: { sector?: SectorId; q?: string } = {},
): Promise<TemplateSummary[]> {
  // البحث: الاسم/الفئة/العلامة أو رمز/باركود أي نسخة، مع توحيد الهمزات والتاء المربوطة والألف المقصورة
  const q = filter.q?.replace(/[\u064B-\u065F\u0670\u0640]/g, "").trim().slice(0, 80) || null;
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<TemplateRow & { variant_count: number | string }>(
      `WITH needle AS (SELECT '%' || translate(lower($2::text), 'أإآةى', 'اااهي') || '%' AS n)
       SELECT ${templateColumns("t")},
              (SELECT count(*) FROM product_variants v WHERE v.tenant_id = t.tenant_id AND v.template_id = t.id)
                AS variant_count
         FROM product_templates t, needle
        WHERE ($1::text IS NULL OR t.sector = $1)
          AND ($2::text IS NULL
               OR translate(lower(t.name || ' ' || coalesce(t.category, '') || ' ' || coalesce(t.brand, '')), 'أإآةى', 'اااهي') LIKE needle.n
               OR EXISTS (SELECT 1 FROM product_variants v
                           WHERE v.tenant_id = t.tenant_id AND v.template_id = t.id
                             AND (lower(v.sku) LIKE needle.n OR v.barcode LIKE needle.n
                                  OR translate(lower(coalesce(v.name, '')), 'أإآةى', 'اااهي') LIKE needle.n)))
        ORDER BY t.created_at DESC`,
      [filter.sector ?? null, q],
    );
    return rows.map((r) => ({ ...toTemplate(r), variantCount: Number(r.variant_count) }));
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
}

/** النسخ النشطة مع أعلام التتبع — لنماذج الحركات المخزنية. */
export async function listStockableVariants(db: Database, tenantId: string): Promise<StockableVariant[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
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
      `SELECT v.id, v.sku, v.barcode, coalesce(v.name, t.name) AS label,
              btrim(t.name || ' ' || coalesce(v.name, '')) AS full_name, t.sector, t.unit,
              t.allow_fractional, t.track_serial, t.track_lot
         FROM product_variants v
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE v.status = 'active' AND t.status = 'active'
        ORDER BY v.sku`,
    );
    return rows.filter((r) => isSectorId(r.sector)).map((r) => ({
      id: r.id,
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
