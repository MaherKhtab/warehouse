// البيع الفوري: صنف باسمه وسعره من نقطة البيع مباشرة، بلا إدخال أصناف أو مواقع أولاً. كل ما يُباع يُحفظ للمرة القادمة.
import { validateBarcode } from "../barcode/gtin";
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { getPreset, isSectorId } from "../presets";
import { validateCustomValues } from "../customization";
import type { SectorPreset } from "../presets/types";
import { nextSku } from "./catalog";
import { loadCustomization, writeCustomValues } from "./customization";
import { priceFromUsd } from "./usd-pricing";

export interface QuickItem {
  name: string;
  barcode?: string;
  /** سعر البيع بعملة المتجر كما بيع. */
  price: string;
  /** سعر دولاري يتبع سعر الصرف (يغني عن price في الصنف المحفوظ). */
  priceUsd?: number;
  usdRate?: number;
  partNumber?: string;
  /** خانات المتجر كما كُتبت وقت البيع. */
  custom?: Readonly<Record<string, string>>;
}

export const DEFAULT_PLACE = "المحل";

/** مكان البيع لمتجر لم يُنشئ مكاناً بعد: «المحل». */
export async function ensureSaleLocation(db: Database, tenantId: string): Promise<string> {
  return withTenant(db, tenantId, async (tx) => {
    await lock(tx, tenantId);
    const find = async () =>
      (await tx.query<{ id: string }>("SELECT id FROM stock_locations WHERE NOT is_virtual AND NOT on_hold AND kind <> 'container' ORDER BY (parent_id IS NULL) DESC, created_at LIMIT 1")).rows[0]?.id;
    const existing = await find();
    if (existing) return existing;
    const { rows } = await tx.query<{ id: string }>("INSERT INTO stock_locations (tenant_id, code, name, kind) VALUES ($1, 'SHOP', $2, 'warehouse') RETURNING id", [tenantId, DEFAULT_PLACE]);
    return rows[0]!.id;
  });
}

/** بيعان معاً لا ينشئان الصنف نفسه أو المكان نفسه مرتين. */
async function lock(tx: SqlClient, tenantId: string): Promise<void> {
  await tx.query("SELECT pg_advisory_xact_lock(hashtext('quick-sale:' || $1::text))", [tenantId]);
}

/** معرّف نسخة لكل صنف مكتوب باسمه: الموجود بالباركود أو الاسم نفسه، وإلا صنف جديد بسعره. */
export async function ensureQuickItems(db: Database, tenantId: string, items: readonly QuickItem[]): Promise<string[]> {
  return withTenant(db, tenantId, async (tx) => {
    await lock(tx, tenantId);
    const out: string[] = [];
    for (const item of items) out.push(await ensureItem(tx, tenantId, item));
    return out;
  });
}

async function ensureItem(tx: SqlClient, tenantId: string, item: QuickItem): Promise<string> {
  const name = item.name.replace(/\s+/g, " ").trim();
  if (!name || name.length > 200) throw new DomainError("VALIDATION", "اكتب اسم الصنف (حتى 200 حرف)", [{ key: "name", message: "مطلوب" }]);
  // باركود غير صالح لا يوقف البيع: يُحفظ الصنف بلا باركود
  const check = item.barcode?.trim() ? validateBarcode(item.barcode) : null;
  const barcode = check?.ok ? check.value : null;
  const { rows: found } = await tx.query<{ id: string }>(
    `SELECT v.id FROM product_variants v JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
      WHERE v.status = 'active' AND t.status = 'active'
        AND (v.barcode = $2 OR lower(regexp_replace(btrim(t.name || ' ' || coalesce(v.name, '')), '\\s+', ' ', 'g')) = lower($1))
      ORDER BY (v.barcode IS NOT DISTINCT FROM $2) DESC, v.created_at LIMIT 1`,
    [name, barcode],
  );
  if (found[0]) return found[0].id;
  const { rows: tenant } = await tx.query<{ primary_sector: string }>("SELECT primary_sector FROM tenants WHERE id = $1", [tenantId]);
  const sector = tenant[0]?.primary_sector;
  if (!isSectorId(sector)) throw new DomainError("SECTOR_DISABLED", "قطاع المتجر غير معروف");
  const preset = getPreset(sector);
  const price = item.priceUsd === undefined ? item.price : String(await priceFromUsd(tx, tenantId, item.priceUsd, item.usdRate));
  // خصائص القطاع الإلزامية (مادة، لون…) لا تُطلب وسط البيع: تُكمَل من صفحة الصنف إن أرادها
  const { rows: tpl } = await tx.query<{ id: string }>(
    "INSERT INTO product_templates (tenant_id, sector, name, unit, base_price, attributes) VALUES ($1, $2, $3, $4, $5::numeric, $6::jsonb) RETURNING id",
    [tenantId, sector, name, preset.defaultUnit, price, JSON.stringify(partAttributes(preset, item.partNumber))],
  );
  if (item.custom) await keepCustom(tx, tenantId, tpl[0]!.id, item.custom);
  // باركود محفوظ لصنف موقوف: لا يُكرَّر ولا يوقف البيع
  const taken = barcode ? (await tx.query("SELECT 1 FROM product_variants WHERE barcode = $1", [barcode])).rows.length > 0 : false;
  const { rows } = await tx.query<{ id: string }>(
    "INSERT INTO product_variants (tenant_id, template_id, sku, barcode, price, price_usd) VALUES ($1, $2, $3, $4, $5::numeric, $6::numeric) RETURNING id",
    [tenantId, tpl[0]!.id, await nextSku(tx), taken ? null : barcode, price, item.priceUsd === undefined ? null : String(item.priceUsd)],
  );
  return rows[0]!.id;
}

/** رقم القطعة إن قبله القطاع؛ وإلا يُترك، فلا يوقف البيع. */
function partAttributes(preset: SectorPreset, partNumber: string | undefined): Record<string, unknown> {
  if (!partNumber) return {};
  const max = preset.fields.find((f) => f.level === "template" && f.key === "part_number")?.maxLength;
  return preset.fields.some((f) => f.level === "template" && f.key === "part_number") && partNumber.length <= (max ?? 200) ? { part_number: partNumber } : {};
}

/** يحفظ ما صحّ من خانات القطعة. خانة غير معروفة أو قيمة لا تناسبها تُترك وحدها، وتُكمَل من صفحة الصنف. */
async function keepCustom(tx: SqlClient, tenantId: string, templateId: string, raw: Readonly<Record<string, string>>): Promise<void> {
  const c = await loadCustomization(tx, tenantId);
  const values: Record<string, unknown> = { ...raw };
  const first = validateCustomValues("template", c, values, { partial: true });
  if (!first.ok) for (const i of first.issues) delete values[i.key];
  const checked = first.ok ? first : validateCustomValues("template", c, values, { partial: true });
  if (checked.ok) await writeCustomValues(tx, tenantId, "template", templateId, Object.fromEntries(Object.entries(checked.value).filter(([, v]) => v !== null)), c);
}

/** صنف محفوظ بلا سعر بيع الآن بسعر: يُحفظ سعره للمرة القادمة. */
export async function learnPrices(db: Database, tenantId: string, lines: readonly { variantId: string; unitPrice: string }[]): Promise<void> {
  const priced = lines.filter((l) => /^[0-9a-f-]{36}$/i.test(l.variantId) && Number(l.unitPrice) > 0);
  if (!priced.length) return;
  await withTenant(db, tenantId, async (tx) => {
    for (const l of priced)
      await tx.query(
        `UPDATE product_variants v SET price = $2::numeric, updated_at = now() FROM product_templates t
          WHERE v.id = $1 AND t.tenant_id = v.tenant_id AND t.id = v.template_id AND v.price_usd IS NULL AND coalesce(v.price, t.base_price, 0) = 0`,
        [l.variantId, l.unitPrice],
      );
  });
}
