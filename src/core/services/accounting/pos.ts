// نقطة البيع: كتالوج البيع السريع (السعر والمتوفر في موقع البيع) وملخص يوم الكاشير.
import { assertUuid, withTenant } from "../../db/tenant-context";
import type { Database } from "../../db/types";
import { assertIsoDate } from "./shared";

export interface PosItem {
  id: string;
  sku: string;
  barcode: string | null;
  label: string;
  /** اسم القالب + النسخة، للبحث والمطابقة الصوتية. */
  fullName: string;
  price: string;
  /** المتوفر في موقع البيع وما تحته. */
  onHand: string;
  unit: string;
  allowFractional: boolean;
  trackSerial: boolean;
}

/** الأصناف النشطة بسعر البيع والمتوفر في موقع البيع (الموقع وكل ما تحته في الشجرة). */
export async function posCatalog(db: Database, tenantId: string, locationId: string | null): Promise<PosItem[]> {
  if (locationId) assertUuid(locationId, "locationId");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; sku: string; barcode: string | null; label: string; full_name: string; price: string; on_hand: string;
      unit: string; allow_fractional: boolean; track_serial: boolean;
    }>(
      `WITH scope AS (
         SELECT l.id FROM stock_locations l
          WHERE NOT l.is_virtual
            AND ($1::uuid IS NULL OR l.id = $1 OR l.path LIKE (SELECT p.path FROM stock_locations p WHERE p.id = $1) || '/%')
       )
       SELECT v.id, v.sku, v.barcode, coalesce(v.name, t.name) AS label, btrim(t.name || ' ' || coalesce(v.name, '')) AS full_name,
              coalesce(v.price, t.base_price)::text AS price,
              coalesce((SELECT sum(s.quantity) FROM stock_items s WHERE s.variant_id = v.id AND s.location_id IN (SELECT id FROM scope)), 0)::text AS on_hand,
              t.unit, t.allow_fractional, t.track_serial
         FROM product_variants v
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE v.status = 'active' AND t.status = 'active'
        ORDER BY full_name, v.sku`,
      [locationId],
    );
    return rows.map((r) => ({
      id: r.id, sku: r.sku, barcode: r.barcode, label: r.label, fullName: r.full_name, price: r.price, onHand: r.on_hand,
      unit: r.unit, allowFractional: r.allow_fractional, trackSerial: r.track_serial,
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
