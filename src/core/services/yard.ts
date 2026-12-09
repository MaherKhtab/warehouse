// الساحة والأرصفة: أبواب التحميل، مواعيد الشاحنات بلا تعارض (مفروض في قاعدة البيانات W0018)،
// والعبور المباشر (Cross-dock): الوارد المطلوب لطلب محجوز يُصرف فوراً من منطقة التجهيز دون تخزين.
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import { postMovement, type Quantity } from "./inventory";
import { getVirtualLocationId } from "./locations";

const num = (v: string | number | null | undefined) => Number(v ?? 0);
const toDate = (v: Date | string) => (v instanceof Date ? v : new Date(v));

export type DockDirection = "inbound" | "outbound" | "both";
export type AppointmentStatus = "scheduled" | "arrived" | "at_door" | "completed" | "no_show";

export interface DockDoor {
  id: string;
  code: string;
  name: string;
  direction: DockDirection;
}

export async function createDockDoor(db: Database, tenantId: string, input: { code: string; name: string; direction: DockDirection }): Promise<{ id: string }> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO dock_doors (tenant_id, code, name, direction) VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, input.code.trim(), input.name.trim(), input.direction],
    );
    return { id: (rows[0] as { id: string }).id };
  });
}

export async function listDockDoors(db: Database, tenantId: string): Promise<DockDoor[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<DockDoor>(`SELECT id, code, name, direction FROM dock_doors WHERE is_active ORDER BY code`);
    return rows;
  });
}

export async function scheduleAppointment(
  db: Database,
  tenantId: string,
  input: {
    reference: string;
    doorId: string;
    direction: "inbound" | "outbound";
    startsAt: Date;
    durationMinutes: number;
    carrier?: string;
    vehicle?: string;
    receivingOrderId?: string;
    shipmentId?: string;
  },
): Promise<{ id: string }> {
  if (!input.reference.trim()) throw new DomainError("VALIDATION", "رقم الموعد مطلوب");
  if (!(input.durationMinutes >= 5 && input.durationMinutes <= 24 * 60)) throw new DomainError("VALIDATION", "مدة الموعد بين 5 دقائق و24 ساعة");
  if (Number.isNaN(input.startsAt.getTime())) throw new DomainError("VALIDATION", "وقت البدء غير صالح");
  const endsAt = new Date(input.startsAt.getTime() + input.durationMinutes * 60_000);
  return withTenant(db, tenantId, async (tx) => {
    const door = await tx.query<{ direction: DockDirection }>(`SELECT direction FROM dock_doors WHERE id = $1`, [input.doorId]);
    const dir = door.rows[0]?.direction;
    if (!dir) throw new DomainError("NOT_FOUND", "الرصيف غير موجود");
    if (dir !== "both" && dir !== input.direction) throw new DomainError("VALIDATION", "هذا الرصيف لا يخدم هذا الاتجاه");
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO dock_appointments (tenant_id, reference, door_id, direction, carrier, vehicle, starts_at, ends_at, receiving_order_id, shipment_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [tenantId, input.reference.trim(), input.doorId, input.direction, input.carrier?.trim() || null, input.vehicle?.trim() || null,
        input.startsAt.toISOString(), endsAt.toISOString(), input.receivingOrderId ?? null, input.shipmentId ?? null],
    );
    return { id: (rows[0] as { id: string }).id };
  });
}

const NEXT: Readonly<Record<AppointmentStatus, readonly AppointmentStatus[]>> = {
  scheduled: ["arrived", "no_show"],
  arrived: ["at_door"],
  at_door: ["completed"],
  completed: [],
  no_show: [],
};

export function nextAppointmentStatuses(status: AppointmentStatus): readonly AppointmentStatus[] {
  return NEXT[status];
}

export async function advanceAppointment(db: Database, tenantId: string, id: string, status: AppointmentStatus): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    const cur = await tx.query<{ status: AppointmentStatus }>(`SELECT status FROM dock_appointments WHERE id = $1`, [id]);
    const from = cur.rows[0]?.status;
    if (!from) throw new DomainError("NOT_FOUND", "الموعد غير موجود");
    if (!NEXT[from].includes(status)) throw new DomainError("VALIDATION", "انتقال حالة غير مسموح");
    await tx.query(
      `UPDATE dock_appointments SET status = $2,
              arrived_at = CASE WHEN $2 = 'arrived' THEN now() ELSE arrived_at END,
              completed_at = CASE WHEN $2 IN ('completed', 'no_show') THEN now() ELSE completed_at END
        WHERE id = $1`,
      [id, status],
    );
  });
}

export interface Appointment {
  id: string;
  reference: string;
  doorId: string;
  doorCode: string;
  direction: "inbound" | "outbound";
  carrier: string | null;
  vehicle: string | null;
  startsAt: Date;
  endsAt: Date;
  status: AppointmentStatus;
  arrivedAt: Date | null;
  /** دقائق التأخير عند الوصول (سالب = مبكر). */
  lateMinutes: number | null;
  linkedRef: string | null;
}

/** مواعيد نافذة زمنية (لوحة الساحة تمرر يوماً بتوقيت المستودع). */
export async function listAppointments(db: Database, tenantId: string, start: Date, end: Date): Promise<Appointment[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; reference: string; door_id: string; door_code: string; direction: Appointment["direction"]; carrier: string | null;
      vehicle: string | null; starts_at: Date; ends_at: Date; status: AppointmentStatus; arrived_at: Date | null; linked_ref: string | null;
    }>(
      `SELECT a.id, a.reference, a.door_id, d.code AS door_code, a.direction, a.carrier, a.vehicle, a.starts_at, a.ends_at,
              a.status, a.arrived_at, coalesce(r.reference, s.reference) AS linked_ref
         FROM dock_appointments a
         JOIN dock_doors d ON d.tenant_id = a.tenant_id AND d.id = a.door_id
         LEFT JOIN receiving_orders r ON r.tenant_id = a.tenant_id AND r.id = a.receiving_order_id
         LEFT JOIN outbound_shipments s ON s.tenant_id = a.tenant_id AND s.id = a.shipment_id
        WHERE a.starts_at < $2 AND a.ends_at > $1
        ORDER BY a.starts_at, d.code`,
      [start.toISOString(), end.toISOString()],
    );
    return rows.map((r) => {
      const startsAt = toDate(r.starts_at);
      const arrivedAt = r.arrived_at ? toDate(r.arrived_at) : null;
      return {
        id: r.id, reference: r.reference, doorId: r.door_id, doorCode: r.door_code, direction: r.direction, carrier: r.carrier,
        vehicle: r.vehicle, startsAt, endsAt: toDate(r.ends_at), status: r.status, arrivedAt,
        lateMinutes: arrivedAt ? Math.round((arrivedAt.getTime() - startsAt.getTime()) / 60_000) : null,
        linkedRef: r.linked_ref,
      };
    });
  });
}

// ═══════════════ العبور المباشر ═══════════════

export interface CrossDockOpportunity {
  receivingOrderId: string;
  receivingRef: string;
  variantId: string;
  sku: string;
  name: string;
  orderRef: string;
  /** min(المتبقي من أمر الاستلام، كمية الحجز) — ما يمكن عبوره دون تخزين. */
  quantity: number;
  trackLot: boolean;
}

/** أوامر استلام مفتوحة لأصناف عليها حجوزات نشطة لطلبات لم تبدأ تجهيزها. */
export async function listCrossDockOpportunities(db: Database, tenantId: string): Promise<CrossDockOpportunity[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      order_id: string; reference: string; variant_id: string; sku: string; name: string; order_ref: string; remaining: string; reserved: string; track_lot: boolean;
    }>(
      `WITH remaining AS (
         SELECT o.id AS order_id, o.reference, rl.variant_id,
                rl.expected_qty - coalesce((SELECT sum(m.quantity) FROM stock_movements m
                                             WHERE m.document_type = 'receiving' AND m.document_id = o.id
                                               AND m.variant_id = rl.variant_id AND m.movement_type = 'receipt'), 0) AS remaining
           FROM receiving_orders o JOIN receiving_lines rl ON rl.tenant_id = o.tenant_id AND rl.order_id = o.id
          WHERE o.status = 'open')
       SELECT r.order_id, r.reference, r.variant_id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name,
              res.order_ref, r.remaining::text AS remaining, sum(res.quantity)::text AS reserved, t.track_lot
         FROM remaining r
         JOIN reservations res ON res.variant_id = r.variant_id AND res.status = 'active'
         JOIN product_variants v ON v.id = r.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE r.remaining > 0 AND NOT t.track_serial
          AND NOT EXISTS (SELECT 1 FROM pick_lists p WHERE p.order_ref = res.order_ref AND p.status = 'open')
        GROUP BY r.order_id, r.reference, r.variant_id, v.sku, t.name, v.name, res.order_ref, r.remaining, t.track_lot
        ORDER BY r.reference, v.sku`,
    );
    return rows.map((r) => ({
      receivingOrderId: r.order_id, receivingRef: r.reference, variantId: r.variant_id, sku: r.sku, name: r.name, orderRef: r.order_ref,
      quantity: Math.min(num(r.remaining), num(r.reserved)), trackLot: r.track_lot,
    }));
  });
}

/**
 * عبور مباشر ذري: استلام من المورد إلى منطقة التجهيز للشحن، ثم صرف فوري للعميل بمرجع الطلب (يستهلك حجزه)،
 * وتخفيض الحجز بالكمية العابرة. حركتان في الدفتر مرتبطتان بأمر الاستلام؛ لا تخزين ولا تجهيز.
 */
export async function crossDock(
  db: Database,
  tenantId: string,
  input: { receivingOrderId: string; variantId: string; orderRef: string; quantity: Quantity; stagingLocationId: string; lotCode?: string; expiresOn?: string; actor?: string },
): Promise<void> {
  const qty = Number(input.quantity);
  if (!(qty > 0)) throw new DomainError("VALIDATION", "الكمية يجب أن تكون موجبة");
  await withTenant(db, tenantId, async (tx) => {
    const order = await tx.query<{ reference: string; status: string }>(`SELECT reference, status FROM receiving_orders WHERE id = $1`, [input.receivingOrderId]);
    const o = order.rows[0];
    if (!o || o.status !== "open") throw new DomainError("VALIDATION", "أمر الاستلام غير مفتوح");
    const reserved = await tx.query<{ id: string; quantity: string }>(
      `SELECT id, quantity::text AS quantity FROM reservations
        WHERE order_ref = $1 AND variant_id = $2 AND status = 'active' ORDER BY created_at FOR UPDATE`,
      [input.orderRef, input.variantId],
    );
    const totalReserved = reserved.rows.reduce((s, r) => s + num(r.quantity), 0);
    if (qty > totalReserved) throw new DomainError("VALIDATION", `الكمية تتجاوز المحجوز للطلب (${totalReserved})`);
    const common = { variantId: input.variantId, quantity: String(qty), lotCode: input.lotCode, actor: input.actor, documentType: "receiving" as const, documentId: input.receivingOrderId };
    await postMovement(tx, tenantId, {
      ...common,
      type: "receipt",
      fromLocationId: await getVirtualLocationId(tx, "supplier"),
      toLocationId: input.stagingLocationId,
      expiresOn: input.expiresOn,
      reference: o.reference,
      note: `عبور مباشر للطلب ${input.orderRef}`,
    });
    await postMovement(tx, tenantId, {
      ...common,
      type: "issue",
      fromLocationId: input.stagingLocationId,
      toLocationId: await getVirtualLocationId(tx, "customer"),
      reference: input.orderRef,
      note: `عبور مباشر من ${o.reference}`,
    });
    // تخفيض الحجوزات بالترتيب: ما يُستوفى كاملاً يُغلق، والجزئي يُنقص
    let left = qty;
    for (const r of reserved.rows) {
      if (left <= 0) break;
      const q = num(r.quantity);
      if (left >= q) {
        await tx.query(`UPDATE reservations SET status = 'fulfilled', closed_at = now() WHERE id = $1`, [r.id]);
        left -= q;
      } else {
        await tx.query(`UPDATE reservations SET quantity = quantity - $2::numeric WHERE id = $1`, [r.id, String(left)]);
        left = 0;
      }
    }
  });
}
