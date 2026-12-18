// معرض المتجر في لوحة التحكم: أكثر أصناف الزبون حضوراً في مخزونه، بأسعارها وألوانها الحقيقية.
// قراءة فقط تحت RLS للمتجر نفسه.
import { withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import { colorSwatch, inferShape, knownShape, type ShowcaseItem } from "../showroom";

export async function getShowroomItems(db: Database, tenantId: string, limit = 9): Promise<ShowcaseItem[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      sku: string; name: string; category: string | null; price: string; track_serial: boolean; is_kit: boolean;
      warranty: string | null; colors: string[] | null;
    }>(
      `SELECT (array_agg(v.sku ORDER BY v.sku))[1] AS sku, t.name, t.category,
              min(coalesce(v.price, t.base_price))::text AS price, t.track_serial, t.is_kit,
              t.attributes->>'warranty_months' AS warranty,
              array_remove(array_agg(DISTINCT v.attributes->>'color'), NULL) AS colors,
              -- الرصيد في المواقع الفعلية فقط (المواقع الافتراضية للمورد/الزبون هي الطرف الآخر من القيد)
              coalesce((SELECT sum(si.quantity) FROM stock_items si
                          JOIN product_variants pv ON pv.id = si.variant_id AND pv.tenant_id = si.tenant_id
                          JOIN stock_locations l ON l.id = si.location_id AND l.tenant_id = si.tenant_id
                         WHERE pv.template_id = t.id AND NOT l.is_virtual), 0) AS on_hand
         FROM product_templates t
         JOIN product_variants v ON v.template_id = t.id AND v.tenant_id = t.tenant_id
        WHERE t.status = 'active'
        GROUP BY t.tenant_id, t.id
        ORDER BY on_hand DESC, t.name
        LIMIT $1`,
      [limit * 4],
    );
    // المعرض يعرض ما يُعرف شكله فعلاً (طنجرة، صحن، غلاية…)؛ ولا يلجأ للأشكال التقريبية إلا إن قلّت القطع
    const confident = rows.filter((r) => knownShape({ name: r.name, category: r.category, isKit: r.is_kit }) !== null);
    const picked = (confident.length >= Math.min(4, rows.length) ? confident : rows).slice(0, limit);
    return picked.map((r) => {
      const colors = (r.colors ?? []).slice(0, 4);
      return {
        sku: r.sku,
        name: r.name,
        category: r.category ?? "",
        price: r.price,
        shape: inferShape({ name: r.name, category: r.category, isKit: r.is_kit, trackSerial: r.track_serial }),
        swatches: colors.length ? [...new Set(colors.map(colorSwatch))] : [colorSwatch(null)],
        colors,
        serial: r.track_serial,
        warrantyMonths: r.warranty && /^\d+$/.test(r.warranty) ? Number(r.warranty) : null,
      };
    });
  });
}
