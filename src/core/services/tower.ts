// بيانات برج المراقبة: طابور كل محطة الآن، والتدفق بين المحطات خلال الفترة — كلها من الجداول والدفتر مباشرة.
import { withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import type { StationKey, TowerData } from "../dashboard/tower-layout";

const num = (v: string | number | null | undefined) => Number(v ?? 0);

export interface TowerFigures {
  ordersInFlight: number;
  trucksToday: number;
  lateTrucks: number;
  openTasks: number;
  dispatched: number;
  discrepancies: number;
}

export async function getTowerData(db: Database, tenantId: string, days = 7): Promise<{ data: TowerData; figures: TowerFigures }> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<Record<string, string>>(
      `WITH win AS (SELECT now() - make_interval(days => $1) AS since)
       SELECT
         -- الطوابير الآن
         (SELECT count(*) FROM dock_appointments WHERE status IN ('scheduled', 'arrived', 'at_door')
             AND starts_at < date_trunc('day', now()) + interval '1 day' AND ends_at > date_trunc('day', now()))::text AS q_dock,
         (SELECT coalesce(sum(greatest(rl.expected_qty - coalesce((SELECT sum(m.quantity) FROM stock_movements m
             WHERE m.document_type = 'receiving' AND m.document_id = o.id AND m.variant_id = rl.variant_id AND m.movement_type = 'receipt'), 0), 0)), 0)
            FROM receiving_orders o JOIN receiving_lines rl ON rl.tenant_id = o.tenant_id AND rl.order_id = o.id WHERE o.status = 'open')::text AS q_receive,
         (SELECT count(*) FROM warehouse_tasks WHERE status IN ('open', 'in_progress') AND kind IN ('putaway', 'replenish', 'move'))::text AS q_putaway,
         (SELECT coalesce(sum(s.quantity), 0) FROM stock_items s JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
            WHERE NOT l.is_virtual)::text AS q_storage,
         (SELECT count(*) FROM pick_lines pl JOIN pick_lists p ON p.tenant_id = pl.tenant_id AND p.id = pl.pick_id
            WHERE p.status = 'open' AND pl.picked_at IS NULL)::text AS q_pick,
         (SELECT greatest(coalesce((SELECT sum(pl.quantity) FROM pick_lines pl WHERE pl.picked_at IS NOT NULL), 0)
                        - coalesce((SELECT sum(quantity) FROM package_lines), 0), 0)
                 + (SELECT count(*) FROM packages WHERE status = 'open'))::text AS q_pack,
         (SELECT count(*) FROM outbound_shipments WHERE status = 'labelled')::text AS q_ship,
         -- التدفق خلال الفترة
         (SELECT count(*) FROM dock_appointments, win WHERE direction = 'inbound' AND arrived_at >= win.since)::text AS f_dock,
         (SELECT count(*) FROM stock_movements, win WHERE movement_type IN ('receipt', 'return_in') AND occurred_at >= win.since)::text AS f_receive,
         (SELECT count(*) FROM stock_movements m, win WHERE m.movement_type = 'transfer' AND m.occurred_at >= win.since
             AND EXISTS (SELECT 1 FROM stock_locations l WHERE l.id = m.to_location_id AND NOT l.is_virtual))::text AS f_putaway,
         (SELECT count(*) FROM stock_movements, win WHERE movement_type = 'issue' AND occurred_at >= win.since)::text AS f_storage,
         (SELECT count(*) FROM package_lines, win WHERE packed_at >= win.since)::text AS f_pick,
         (SELECT count(*) FROM packages, win WHERE sealed_at >= win.since)::text AS f_pack,
         (SELECT count(*) FROM outbound_shipments, win WHERE dispatched_at >= win.since)::text AS f_ship,
         -- أرقام المركز
         (SELECT count(DISTINCT ref) FROM (
             SELECT order_ref AS ref FROM reservations WHERE status = 'active'
             UNION SELECT order_ref FROM pick_lists WHERE status = 'open'
             UNION SELECT order_ref FROM packages WHERE status <> 'shipped') x)::text AS in_flight,
         (SELECT count(*) FROM dock_appointments WHERE starts_at >= date_trunc('day', now()) AND starts_at < date_trunc('day', now()) + interval '1 day')::text AS trucks_today,
         (SELECT count(*) FROM dock_appointments WHERE status = 'scheduled' AND starts_at < now() - interval '15 minutes')::text AS late,
         (SELECT count(*) FROM warehouse_tasks WHERE status IN ('open', 'in_progress'))::text AS open_tasks,
         (SELECT count(*) FROM stock_ledger_discrepancies)::text AS discrepancies`,
      [days],
    );
    const r = rows[0] ?? {};
    const keys: StationKey[] = ["dock", "receive", "putaway", "storage", "pick", "pack", "ship"];
    return {
      data: {
        days,
        stations: keys.map((key) => ({ key, value: num(r[`q_${key}`]) })),
        flows: Object.fromEntries(keys.map((k) => [k, num(r[`f_${k}`])])) as Record<StationKey, number>,
      },
      figures: {
        ordersInFlight: num(r.in_flight),
        trucksToday: num(r.trucks_today),
        lateTrucks: num(r.late),
        openTasks: num(r.open_tasks),
        dispatched: num(r.f_ship),
        discrepancies: num(r.discrepancies),
      },
    };
  });
}
