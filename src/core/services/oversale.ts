// البيع قبل إدخال البضاعة: محل يبدأ البيع من أول يوم دون أن يسجّل كمياته.
// الدفتر لا يقبل رصيداً سالباً، فما ينقص الفاتورة يدخل بحركة جرد ظاهرة بهذا المرجع ضمن معاملة الفاتورة نفسها.
// وعند أول شراء أو استلام لاحق يُخصم ما بيع قبله، فيصح الرصيد وتُحسب تكلفة ما بيع على الربح.
// يشمل فقط صنفاً لم تُدخل له كمية قط: متى دخلت (شراء أو جرد أو استلام) صار الرصيد ملزماً كالمعتاد.
import { withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { getVirtualLocationId } from "./locations";

export const OVERSALE_REF = "بيع قبل إدخال الكمية";

/** شرط SQL: دخلت للصنف v كمية فعلية يوماً (شراء أو استلام أو جرد). دونه يُباع بلا رصيد. ref = رقم معامل OVERSALE_REF. */
export const stockedSql = (ref: string) => `EXISTS (
          SELECT 1 FROM stock_movements m
            JOIN stock_locations f ON f.tenant_id = m.tenant_id AND f.id = m.from_location_id AND f.is_virtual
           WHERE m.variant_id = v.id AND m.movement_type <> 'return_in' AND m.reference IS DISTINCT FROM ${ref})`;

async function move(tx: SqlClient, tenantId: string, variantId: string, from: string, to: string, quantity: number, note: string): Promise<void> {
  await tx.query(
    `INSERT INTO stock_movements (tenant_id, movement_type, variant_id, from_location_id, to_location_id, quantity, reference, note)
     VALUES ($1, 'count', $2, $3, $4, $5::numeric, $6, $7)`,
    [tenantId, variantId, from, to, quantity.toFixed(4), OVERSALE_REF, note],
  );
}

/** يغطي نقص الأصناف التي لم تُدخل لها كمية قط. ما عداها يبقى قراره لقاعدة البيانات (الرصيد غير كافٍ). */
export async function coverOversale(tx: SqlClient, tenantId: string, locationId: string, need: ReadonlyMap<string, number>): Promise<void> {
  if (need.size === 0) return;
  const { rows } = await tx.query<{ id: string; have: string }>(
    `SELECT v.id, coalesce((SELECT sum(s.quantity) FROM stock_items s WHERE s.variant_id = v.id AND s.location_id = $2), 0)::text AS have
       FROM product_variants v
       JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
      WHERE v.id = ANY ($1::uuid[]) AND v.status = 'active' AND NOT t.track_serial AND NOT t.track_lot AND NOT t.is_kit
        AND NOT ${stockedSql("$3")}`,
    [[...need.keys()], locationId, OVERSALE_REF],
  );
  let adjust: string | undefined;
  for (const r of rows) {
    const short = Math.round(((need.get(r.id) ?? 0) - Number(r.have)) * 1e4) / 1e4;
    if (short <= 0) continue;
    adjust ??= await getVirtualLocationId(tx, "adjustment");
    await move(tx, tenantId, r.id, adjust, locationId, short, "بيع صنف لم تُدخل كميته بعد");
  }
}

/** بعد دخول بضاعة إلى موقع: يخصم منها ما بيع قبل إدخالها. جردٌ سابق يعني أن الرصيد عُدّ فعلاً، فلا خصم. */
export async function settleOversale(tx: SqlClient, tenantId: string, locationId: string, received: ReadonlyMap<string, number>): Promise<void> {
  if (received.size === 0) return;
  const { rows } = await tx.query<{ id: string; owed: string; have: string }>(
    `SELECT x.id, x.owed::text AS owed, coalesce((SELECT sum(s.quantity) FROM stock_items s WHERE s.variant_id = x.id AND s.location_id = $2), 0)::text AS have
       FROM (SELECT m.variant_id AS id, sum(CASE WHEN f.is_virtual THEN m.quantity ELSE -m.quantity END) AS owed
               FROM stock_movements m JOIN stock_locations f ON f.tenant_id = m.tenant_id AND f.id = m.from_location_id
              WHERE m.variant_id = ANY ($1::uuid[]) AND m.reference = $3 AND m.movement_type = 'count' GROUP BY m.variant_id) x
      WHERE x.owed > 0
        AND NOT EXISTS (SELECT 1 FROM stock_movements c WHERE c.variant_id = x.id AND c.movement_type = 'count' AND c.reference IS DISTINCT FROM $3)`,
    [[...received.keys()], locationId, OVERSALE_REF],
  );
  if (!rows.length) return;
  const adjust = await getVirtualLocationId(tx, "adjustment");
  for (const r of rows) {
    const take = Math.min(Number(r.owed), received.get(r.id) ?? 0, Number(r.have));
    if (take > 0) await move(tx, tenantId, r.id, locationId, adjust, take, "خصم ما بيع قبل إدخال البضاعة");
  }
}

/** أصناف بيعت ولم تُسجَّل لها كمية ولا تكلفة بعد: سعرها كله محسوب ربحاً حتى يُسجَّل شراؤها. */
export async function countSoldWithoutCost(db: Database, tenantId: string): Promise<number> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM product_variants v
        WHERE EXISTS (SELECT 1 FROM stock_movements o WHERE o.variant_id = v.id AND o.reference = $1) AND NOT ${stockedSql("$1")}`,
      [OVERSALE_REF],
    );
    return Number(rows[0]?.n ?? 0);
  });
}
