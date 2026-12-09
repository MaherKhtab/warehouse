// أرقام لوحة التحكم ورصيف المستودع — كلها من الدفتر نفسه (تحت RLS، لمتجر واحد).
import type { DockData, DockKind, LaneFlow, RackInfo } from "../dashboard/dock-layout";
import { withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import { WAREHOUSE_TZ } from "../time";

const DOCK_KINDS: ReadonlySet<string> = new Set<DockKind>(["supplier", "customer", "adjustment", "production"]);
const RACK_LIMIT = 8;

export async function getDockData(db: Database, tenantId: string, days = 30): Promise<DockData> {
  const window = Math.min(Math.max(Math.trunc(days), 1), 365);
  return withTenant(db, tenantId, async (tx) => {
    // كل حركة تُصنَّف بطرفيها: افتراضي → فعلي = وارد إلى المستودع، فعلي → افتراضي = صادر، فعلي → فعلي = نقل داخلي
    const flows = await tx.query<{ from_kind: string; from_virtual: boolean; to_kind: string; to_virtual: boolean; n: number }>(
      `SELECT f.kind AS from_kind, f.is_virtual AS from_virtual, t.kind AS to_kind, t.is_virtual AS to_virtual,
              count(*)::int AS n
         FROM stock_movements m
         JOIN stock_locations f ON f.tenant_id = m.tenant_id AND f.id = m.from_location_id
         JOIN stock_locations t ON t.tenant_id = m.tenant_id AND t.id = m.to_location_id
        WHERE m.occurred_at >= now() - make_interval(days => $1)
        GROUP BY 1, 2, 3, 4`,
      [window],
    );

    const lanes = new Map<DockKind, LaneFlow>();
    const lane = (kind: DockKind) => {
      let l = lanes.get(kind);
      if (!l) {
        l = { kind, inbound: 0, outbound: 0 };
        lanes.set(kind, l);
      }
      return l;
    };
    let internalTransfers = 0;
    let totalMovements = 0;
    for (const r of flows.rows) {
      const n = Number(r.n);
      totalMovements += n;
      if (r.from_virtual && !r.to_virtual && DOCK_KINDS.has(r.from_kind)) lane(r.from_kind as DockKind).inbound += n;
      else if (!r.from_virtual && r.to_virtual && DOCK_KINDS.has(r.to_kind)) lane(r.to_kind as DockKind).outbound += n;
      else if (!r.from_virtual && !r.to_virtual) internalTransfers += n;
    }

    // الطبلية/الكرتونة (container) ليست رفاً: بضاعتها تُحسب للموقع الذي تقف فيه
    const racks = await tx.query<{ code: string; path: string; items: number }>(
      `WITH placed AS (
         SELECT s.id, s.quantity, coalesce(CASE WHEN c.kind = 'container' THEN c.parent_id END, s.location_id) AS rack_id
           FROM stock_items s JOIN stock_locations c ON c.tenant_id = s.tenant_id AND c.id = s.location_id)
       SELECT l.code, l.path, count(p.id) FILTER (WHERE p.quantity > 0)::int AS items
         FROM stock_locations l
         LEFT JOIN placed p ON p.rack_id = l.id
        WHERE NOT l.is_virtual AND l.kind <> 'container'
        GROUP BY l.id, l.code, l.path
        ORDER BY items DESC, l.path
        LIMIT $1`,
      [RACK_LIMIT],
    );
    const totals = await tx.query<{ racks: number; items: number; discrepancies: number }>(
      `SELECT (SELECT count(*)::int FROM stock_locations WHERE NOT is_virtual AND kind <> 'container') AS racks,
              (SELECT count(DISTINCT s.variant_id)::int
                 FROM stock_items s JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
                WHERE NOT l.is_virtual AND s.quantity > 0) AS items,
              (SELECT count(*)::int FROM stock_ledger_discrepancies) AS discrepancies`,
    );
    const t = totals.rows[0];

    return {
      days: window,
      lanes: [...lanes.values()],
      racks: racks.rows.map((r): RackInfo => ({ code: r.code, path: r.path, items: Number(r.items) })),
      racksTotal: Number(t?.racks ?? 0),
      internalTransfers,
      totalMovements,
      discrepancies: Number(t?.discrepancies ?? 0),
      itemsOnHand: Number(t?.items ?? 0),
    };
  });
}

export interface DailyFlow {
  /** اليوم المحلي للمستودع "YYYY-MM-DD". */
  day: string;
  /** حركات من موقع افتراضي إلى رف فعلي (استلام، إرجاع من عميل، تسوية زائدة...). */
  inbound: number;
  /** حركات من رف فعلي إلى موقع افتراضي. */
  outbound: number;
}

/** سلسلة يومية كاملة (أيام بلا حركة = صفر) بتوقيت المستودع — لمنحنى «نبض المستودع». */
export async function getDailyFlow(db: Database, tenantId: string, days = 30, tz: string = WAREHOUSE_TZ): Promise<DailyFlow[]> {
  const window = Math.min(Math.max(Math.trunc(days), 1), 365);
  return withTenant(db, tenantId, async (tx) => {
    const r = await tx.query<{ day: string; inbound: number; outbound: number }>(
      `WITH span AS (
         SELECT generate_series((now() AT TIME ZONE $2)::date - ($1 - 1), (now() AT TIME ZONE $2)::date, interval '1 day')::date AS day),
       flow AS (
         SELECT (m.occurred_at AT TIME ZONE $2)::date AS day,
                count(*) FILTER (WHERE f.is_virtual AND NOT t.is_virtual)::int AS inbound,
                count(*) FILTER (WHERE NOT f.is_virtual AND t.is_virtual)::int AS outbound
           FROM stock_movements m
           JOIN stock_locations f ON f.tenant_id = m.tenant_id AND f.id = m.from_location_id
           JOIN stock_locations t ON t.tenant_id = m.tenant_id AND t.id = m.to_location_id
          WHERE m.occurred_at >= now() - make_interval(days => $1 + 1)
          GROUP BY 1)
       SELECT to_char(s.day, 'YYYY-MM-DD') AS day, coalesce(f.inbound, 0) AS inbound, coalesce(f.outbound, 0) AS outbound
         FROM span s LEFT JOIN flow f ON f.day = s.day
        ORDER BY s.day`,
      [window, tz],
    );
    return r.rows.map((x) => ({ day: x.day, inbound: Number(x.inbound), outbound: Number(x.outbound) }));
  });
}
