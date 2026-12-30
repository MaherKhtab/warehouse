// لوحة الأصناف («منزلي»): صف لكل نسخة بباركودها ووحداتها ورصيدها الفعلي وسعرها وسعرها السابق،
// وشجرة تصنيفات بالأعداد، وتعديل الأسعار جماعياً، ونقل الأصناف لتصنيف آخر.
// كل القراءة والكتابة تحت RLS للمتجر (withTenant)؛ تغيير السعر يُسجَّل تلقائياً في price_changes بمشغّل (0017).
import {
  PERCENT_MAX,
  PERCENT_MIN,
  UNCATEGORIZED,
  adjustedPrice,
  isRoundingStep,
  normalizeCategory,
  splitCategory,
  stockStatus,
  type RoundingStep,
  type StockStatus,
} from "../catalog-board";
import { SearchIndex } from "../../lib/search/engine";
import { applyFilter, hasFilter, understandQuery } from "../../lib/search/query";
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import type { ItemFacts } from "../item-facts";
import { loadItemFacts } from "./item-facts";
import { getPreset, isSectorId } from "../presets";

export interface BoardRow {
  variantId: string;
  templateId: string;
  name: string;
  sku: string;
  barcode: string | null;
  category: string;
  parent: string;
  child: string | null;
  brand: string | null;
  unitLabel: string;
  uoms: { label: string; factor: number }[];
  onHand: number;
  reorderPoint: number | null;
  price: number;
  /** السعر بالدولار للأصناف التي تتبع سعر الصرف، أو null. */
  priceUsd: number | null;
  /** السعر قبل آخر تغيير خلال 30 يوماً (للعرض مشطوباً)، أو null. */
  previousPrice: number | null;
  status: StockStatus;
  isKit: boolean;
  trackSerial: boolean;
  trackLot: boolean;
  facts: ItemFacts;
}

export interface CategoryNode {
  name: string;
  count: number;
  children: { name: string; path: string; count: number }[];
}

export interface BoardFilter {
  /** «المطبخ» (كل فروعه) أو «المطبخ › أدوات التقطيع». */
  category?: string;
  q?: string;
  inStock?: boolean;
  brand?: string;
  /** سعر الدولار، لمن يبحث «أقل من عشرة دولار». */
  usdRate?: number | null;
}

/** كل نسخ المتجر النشطة بصف واحد لكل نسخة. */
export async function listBoardRows(db: Database, tenantId: string): Promise<BoardRow[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      variant_id: string; template_id: string; name: string; sku: string; barcode: string | null; category: string | null;
      brand: string | null; sector: string; unit: string; reorder_point: string | null; price: string; price_usd: string | null; previous_price: string | null;
      on_hand: string; is_kit: boolean; track_serial: boolean; track_lot: boolean; uoms: { label: string; factor: string }[] | null;
    }>(
      `SELECT v.id AS variant_id, t.id AS template_id,
              CASE WHEN v.name IS NULL THEN t.name ELSE t.name || ' · ' || v.name END AS name,
              v.sku, v.barcode, t.category, coalesce(t.brand, t.attributes->>'brand') AS brand, t.sector, t.unit,
              v.reorder_point::text AS reorder_point, coalesce(v.price, t.base_price)::text AS price, v.price_usd::text AS price_usd,
              (SELECT pc.old_price::text FROM price_changes pc
                WHERE pc.tenant_id = v.tenant_id AND pc.variant_id = v.id AND pc.changed_at > now() - interval '30 days'
                ORDER BY pc.changed_at DESC LIMIT 1) AS previous_price,
              coalesce((SELECT sum(si.quantity) FROM stock_items si
                          JOIN stock_locations l ON l.tenant_id = si.tenant_id AND l.id = si.location_id
                         WHERE si.tenant_id = v.tenant_id AND si.variant_id = v.id AND NOT l.is_virtual), 0)::text AS on_hand,
              t.is_kit, t.track_serial, t.track_lot,
              (SELECT json_agg(json_build_object('label', u.label, 'factor', u.factor::text) ORDER BY u.factor)
                 FROM variant_uoms u WHERE u.tenant_id = v.tenant_id AND u.variant_id = v.id) AS uoms
         FROM product_variants v
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE v.status = 'active' AND t.status = 'active'
        ORDER BY t.category NULLS LAST, t.name, v.sku`,
    );
    const facts = await loadItemFacts(tx, tenantId);
    return rows.map((r) => {
      const { parent, child } = splitCategory(r.category);
      const onHand = Number(r.on_hand);
      const reorderPoint = r.reorder_point === null ? null : Number(r.reorder_point);
      const unitLabel = isSectorId(r.sector) ? (getPreset(r.sector).units.find((u) => u.id === r.unit)?.label ?? r.unit) : r.unit;
      const price = Number(r.price);
      const previous = r.previous_price === null ? null : Number(r.previous_price);
      return {
        variantId: r.variant_id,
        templateId: r.template_id,
        name: r.name,
        sku: r.sku,
        barcode: r.barcode,
        category: r.category ?? "",
        parent,
        child,
        brand: r.brand,
        unitLabel,
        uoms: (r.uoms ?? []).map((u) => ({ label: u.label, factor: Number(u.factor) })),
        onHand,
        reorderPoint,
        price,
        priceUsd: r.price_usd === null ? null : Number(r.price_usd),
        previousPrice: previous !== null && previous !== price ? previous : null,
        status: stockStatus(onHand, reorderPoint),
        isKit: r.is_kit,
        trackSerial: r.track_serial,
        trackLot: r.track_lot,
        facts: facts(r.template_id),
      };
    });
  });
}

/** عدد النسخ النشطة (لشارة «الأصناف» في الشريط الجانبي) — استعلام واحد خفيف. */
export async function countActiveVariants(db: Database, tenantId: string): Promise<number> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM product_variants v
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE v.status = 'active' AND t.status = 'active'`,
    );
    return Number(rows[0]?.n ?? 0);
  });
}

/** شجرة بمستويين: التصنيفات الرئيسية بأعدادها، وتحت كل منها فروعه. مرتبة بالأكثر أصنافاً. */
export function buildCategoryTree(rows: readonly BoardRow[]): CategoryNode[] {
  const map = new Map<string, { count: number; children: Map<string, number> }>();
  for (const r of rows) {
    const node = map.get(r.parent) ?? { count: 0, children: new Map<string, number>() };
    node.count++;
    if (r.child) node.children.set(r.child, (node.children.get(r.child) ?? 0) + 1);
    map.set(r.parent, node);
  }
  return [...map.entries()]
    .map(([name, n]) => ({
      name,
      count: n.count,
      children: [...n.children.entries()]
        .map(([child, count]) => ({ name: child, path: normalizeCategory(`${name}/${child}`)!, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ar")),
    }))
    .sort((a, b) => (a.name === UNCATEGORIZED ? 1 : b.name === UNCATEGORIZED ? -1 : b.count - a.count || a.name.localeCompare(b.name, "ar")));
}

/** تصفية الصفوف: تصنيف (رئيسي بكل فروعه أو فرعي بعينه)، المتوفر فقط، العلامة، والبحث (الأقرب أولاً) بما فيه من حدود سعر وكمية. */
export function filterBoardRows(rows: readonly BoardRow[], filter: BoardFilter): BoardRow[] {
  const cat = filter.category ? splitCategory(filter.category) : null;
  const pool = rows.filter((r) => {
    if (cat && (r.parent !== cat.parent || (cat.child !== null && r.child !== cat.child))) return false;
    if (filter.inStock && r.onHand <= 0) return false;
    if (filter.brand && r.brand !== filter.brand) return false;
    return true;
  });
  const q = filter.q?.trim().slice(0, 80);
  if (!q) return pool;
  const asked = understandQuery(q);
  const found = asked.text || !hasFilter(asked.filter) ? new SearchIndex(pool, (r) => ({ name: r.name, codes: [r.sku, r.barcode, ...r.facts.codes], extra: [r.category, r.brand ?? "", r.facts.words] })).search(asked.text || q, 1000).map((h) => h.item) : pool;
  return applyFilter(found, asked.filter, (r) => ({ price: r.price, onHand: r.onHand, low: r.status === "low", priceUsd: r.priceUsd }), filter.usdRate);
}

const MAX_BATCH = 500;

function assertIds(ids: readonly string[]): string[] {
  const unique = [...new Set(ids)];
  if (unique.length === 0) throw new DomainError("VALIDATION", "حدّد صنفاً واحداً على الأقل");
  if (unique.length > MAX_BATCH) throw new DomainError("VALIDATION", `الحد الأقصى ${MAX_BATCH} صنف في العملية الواحدة`);
  if (!unique.every((id) => /^[0-9a-f-]{36}$/i.test(id))) throw new DomainError("VALIDATION", "معرّف صنف غير صالح");
  return unique;
}

export interface PriceChange {
  variantId: string;
  sku: string;
  name: string;
  oldPrice: number;
  newPrice: number;
}

/**
 * يرفع (أو يخفض) أسعار النسخ المحددة بنسبة واحدة مع التقريب، في معاملة واحدة.
 * كل تغيير يُسجَّل في price_changes بمشغّل قاعدة البيانات مع السبب.
 */
export async function adjustPrices(
  db: Database,
  tenantId: string,
  input: { variantIds: readonly string[]; percent: number; roundTo: number; reason?: string },
): Promise<PriceChange[]> {
  const ids = assertIds(input.variantIds);
  if (!Number.isFinite(input.percent) || input.percent === 0 || input.percent < PERCENT_MIN || input.percent > PERCENT_MAX) {
    throw new DomainError("VALIDATION", `النسبة بين ${PERCENT_MIN}% و${PERCENT_MAX}%، ولا تساوي صفراً`);
  }
  if (!isRoundingStep(input.roundTo)) throw new DomainError("VALIDATION", "خطوة تقريب غير مسموحة");
  const step: RoundingStep = input.roundTo;
  const reason = (input.reason?.trim() || `${input.percent > 0 ? "رفع" : "خفض"} ${Math.abs(input.percent)}%`).slice(0, 200);
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; sku: string; name: string; price: string }>(
      `SELECT v.id, v.sku, CASE WHEN v.name IS NULL THEN t.name ELSE t.name || ' · ' || v.name END AS name,
              coalesce(v.price, t.base_price)::text AS price
         FROM product_variants v JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE v.id = ANY ($1::uuid[])
        ORDER BY v.sku
          FOR UPDATE OF v`,
      [ids],
    );
    if (rows.length !== ids.length) throw new DomainError("NOT_FOUND", "بعض الأصناف المحددة غير موجودة في هذا المتجر");
    await tx.query("SELECT set_config('app.price_reason', $1, true)", [reason]);
    const changes: PriceChange[] = [];
    for (const r of rows) {
      const oldPrice = Number(r.price);
      const newPrice = adjustedPrice(oldPrice, input.percent, step);
      if (newPrice === oldPrice) continue;
      // صنف مسعَّر بالدولار: يتحرك سعره الدولاري بالنسبة نفسها، وإلا ألغى تحديث الصرف القادم هذا التعديل
      await tx.query(
        `UPDATE product_variants SET price = $2::numeric, updated_at = now(),
                price_usd = CASE WHEN $3::numeric > 0 THEN round(price_usd * $2::numeric / $3::numeric, 4) ELSE price_usd END
          WHERE id = $1`,
        [r.id, newPrice.toFixed(2), String(oldPrice)],
      );
      changes.push({ variantId: r.id, sku: r.sku, name: r.name, oldPrice, newPrice });
    }
    return changes;
  });
}

/** ينقل قوالب النسخ المحددة إلى تصنيف آخر (التصنيف صفة القالب، فتنتقل كل نسخه معه). */
export async function moveToCategory(
  db: Database,
  tenantId: string,
  input: { variantIds: readonly string[]; category: string },
): Promise<{ templates: number; category: string }> {
  const ids = assertIds(input.variantIds);
  const category = normalizeCategory(input.category);
  if (!category || category.length > 120) throw new DomainError("VALIDATION", "اكتب اسم التصنيف (حتى 120 حرفاً)");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `UPDATE product_templates t SET category = $2, updated_at = now()
        WHERE t.id IN (SELECT v.template_id FROM product_variants v WHERE v.id = ANY ($1::uuid[]))
        RETURNING t.id`,
      [ids, category],
    );
    return { templates: rows.length, category };
  });
}
