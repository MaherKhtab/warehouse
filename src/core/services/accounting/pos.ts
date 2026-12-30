// نقطة البيع: كتالوج البيع السريع (السعر والمتوفر في موقع البيع) وملخص يوم الكاشير.
import { assertUuid, withTenant } from "../../db/tenant-context";
import type { Database } from "../../db/types";
import type { ItemFacts } from "../../item-facts";
import { getPreset, isSectorId } from "../../presets";
import { loadItemFacts } from "../item-facts";
import { OVERSALE_REF, stockedSql } from "../oversale";
import { assertIsoDate } from "./shared";

/** اسم الوحدة بالعربية من إعدادات القطاع («piece» ← «قطعة»). */
export function unitName(sector: string, unit: string): string {
  return isSectorId(sector) ? (getPreset(sector).units.find((u) => u.id === unit)?.label ?? unit) : unit;
}

export interface PosItem {
  id: string;
  sku: string;
  barcode: string | null;
  label: string;
  /** اسم القالب + النسخة، للبحث والمطابقة الصوتية. */
  fullName: string;
  price: string;
  /** المتوفر في مكان البيع كله (المحل أو المستودع بكل رفوفه): ما نقص عن الرف يُنقل إليه تلقائياً عند البيع. */
  onHand: string;
  /** false = لم تُدخل كميته بعد: يُباع، ولا يُقال «نفد». */
  counted: boolean;
  unit: string;
  allowFractional: boolean;
  trackSerial: boolean;
  /** الأرقام التسلسلية المتوفرة في موقع البيع (للأصناف المتتبَّعة بالرقم). */
  serials: string[];
  /** غائب في صفحة محفوظة من إصدار سابق. */
  facts?: ItemFacts;
}

/** الأصناف النشطة بسعر البيع والمتوفر في مكان البيع (المكان الأعلى للموقع بكل رفوفه). */
export async function posCatalog(db: Database, tenantId: string, locationId: string | null): Promise<PosItem[]> {
  if (locationId) assertUuid(locationId, "locationId");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; template_id: string; sku: string; barcode: string | null; label: string; full_name: string; price: string; on_hand: string;
      unit: string; sector: string; allow_fractional: boolean; track_serial: boolean; serials: string[] | null; counted: boolean;
    }>(
      `WITH scope AS (
         SELECT l.id FROM stock_locations l
          WHERE NOT l.is_virtual
            AND NOT l.on_hold
            AND ($1::uuid IS NULL OR split_part(l.path, '/', 1) = (SELECT split_part(p.path, '/', 1) FROM stock_locations p WHERE p.id = $1))
       )
       SELECT v.id, t.id AS template_id, v.sku, v.barcode, btrim(t.name || ' ' || coalesce(v.name, '')) AS label, btrim(t.name || ' ' || coalesce(v.name, '')) AS full_name,
              coalesce(v.price, t.base_price)::text AS price,
              coalesce((SELECT sum(s.quantity) FROM stock_items s WHERE s.variant_id = v.id AND s.location_id IN (SELECT id FROM scope)), 0)::text AS on_hand,
              t.unit, t.sector, t.allow_fractional, t.track_serial,
              (t.track_serial OR t.track_lot OR t.is_kit OR ${stockedSql("$2")}) AS counted,
              CASE WHEN t.track_serial THEN (SELECT array_agg(s.serial_number ORDER BY s.serial_number) FROM stock_items s
                 WHERE s.variant_id = v.id AND s.quantity > 0 AND s.serial_number IS NOT NULL AND s.location_id IN (SELECT id FROM scope)) END AS serials
         FROM product_variants v
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE v.status = 'active' AND t.status = 'active'
        ORDER BY full_name, v.sku`,
      [locationId, OVERSALE_REF],
    );
    const facts = await loadItemFacts(tx, tenantId);
    return rows.map((r) => ({
      facts: facts(r.template_id), counted: r.counted, id: r.id, sku: r.sku, barcode: r.barcode, label: r.label, fullName: r.full_name, price: r.price, onHand: r.on_hand,
      unit: unitName(r.sector, r.unit), allowFractional: r.allow_fractional, trackSerial: r.track_serial, serials: r.serials ?? [],
    }));
  });
}

export interface CashierDay {
  invoices: number;
  total: string;
  cash: string;
  credit: string;
}

/** مبيعات اليوم (للكاشير الحالي إن أُعطي، وإلا للمتجر). */
export async function salesOfDay(db: Database, tenantId: string, day: string, userId?: string): Promise<CashierDay> {
  assertIsoDate(day);
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ n: number; total: string; cash: string; credit: string }>(
      `SELECT count(*)::int AS n, coalesce(sum(total), 0)::text AS total,
              coalesce(sum(total) FILTER (WHERE payment_mode = 'cash'), 0)::text AS cash,
              coalesce(sum(total) FILTER (WHERE payment_mode = 'credit'), 0)::text AS credit
         FROM acc_invoices WHERE kind = 'sale' AND invoice_date = $1::date AND ($2::text IS NULL OR posted_by = $2)`,
      [day, userId ?? null],
    );
    const r = rows[0]!;
    return { invoices: Number(r.n), total: r.total, cash: r.cash, credit: r.credit };
  });
}

/** موقع البيع الافتراضي: من المواقع المرشحة (القابلة للبيع)، الذي يحمل أكبر كمية من البضاعة — المحل عادةً. */
export async function bestSaleLocation(db: Database, tenantId: string, candidates: readonly string[]): Promise<string | null> {
  if (candidates.length === 0) return null;
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `SELECT s.location_id AS id FROM stock_items s
        WHERE s.quantity > 0 AND s.location_id = ANY ($1::uuid[])
        GROUP BY s.location_id ORDER BY sum(s.quantity) DESC LIMIT 1`,
      [candidates],
    );
    return rows[0]?.id ?? null;
  });
}
