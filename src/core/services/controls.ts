// ضوابط المخزون: الحجر (موقع/صنف/دفعة)، سعة المواقع والإشغال، الحجوزات والمتاح للبيع (ATP).
// المنع الفعلي في قاعدة البيانات (app.guard_holds_and_reservations / app.check_reservation)؛ هنا الإدارة والعرض.
import { customizedDocument } from "./customization";
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import type { Quantity } from "./inventory";

const num = (v: string | number | null | undefined) => Number(v ?? 0);
const toDate = (v: Date | string) => (v instanceof Date ? v : new Date(v));

// ═══════════════ الحجر ═══════════════

export async function setLocationHold(
  db: Database,
  tenantId: string,
  locationId: string,
  input: { onHold: boolean; reason?: string },
): Promise<void> {
  if (input.onHold && !input.reason?.trim()) throw new DomainError("VALIDATION", "اذكر سبب الحجر");
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query(
      `UPDATE stock_locations SET on_hold = $2, hold_reason = $3 WHERE id = $1 AND NOT is_virtual RETURNING id`,
      [locationId, input.onHold, input.onHold ? input.reason?.trim() : null],
    );
    if (rows.length === 0) throw new DomainError("NOT_FOUND", "الموقع غير موجود");
  });
}

export async function createItemHold(
  db: Database,
  tenantId: string,
  input: { variantId: string; lotCode?: string; locationId?: string; reason: string },
): Promise<{ id: string }> {
  if (!input.reason.trim()) throw new DomainError("VALIDATION", "اذكر سبب الحجر");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO stock_holds (tenant_id, variant_id, lot_code, location_id, reason) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, input.variantId, input.lotCode?.trim() || null, input.locationId || null, input.reason.trim()],
    );
    return rows[0] as { id: string };
  });
}

export async function releaseItemHold(db: Database, tenantId: string, holdId: string): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query(
      `UPDATE stock_holds SET released_at = now(), released_by = app.current_user_id() WHERE id = $1 AND released_at IS NULL RETURNING id`,
      [holdId],
    );
    if (rows.length === 0) throw new DomainError("NOT_FOUND", "الحجر غير موجود أو مرفوع مسبقاً");
  });
}

export interface HoldsOverview {
  locations: { id: string; path: string; name: string; reason: string | null; units: number }[];
  items: { id: string; sku: string; name: string; lotCode: string | null; locationPath: string | null; reason: string; createdAt: Date; units: number }[];
}

export async function listHolds(db: Database, tenantId: string): Promise<HoldsOverview> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows: locs } = await tx.query<{ id: string; path: string; name: string; hold_reason: string | null; units: string }>(
      `SELECT l.id, l.path, l.name, l.hold_reason,
              coalesce((SELECT sum(s.quantity) FROM stock_items s WHERE s.location_id = l.id), 0)::text AS units
         FROM stock_locations l WHERE l.on_hold ORDER BY l.path`,
    );
    const { rows: items } = await tx.query<{ id: string; sku: string; name: string; lot_code: string | null; path: string | null; reason: string; created_at: Date; units: string }>(
      `SELECT h.id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, h.lot_code, loc.path, h.reason, h.created_at,
              coalesce((SELECT sum(s.quantity) FROM stock_items s
                         JOIN stock_locations sl ON sl.tenant_id = s.tenant_id AND sl.id = s.location_id
                        WHERE s.variant_id = h.variant_id AND NOT sl.is_virtual
                          AND (h.lot_code IS NULL OR s.lot_code IS NOT DISTINCT FROM h.lot_code)
                          AND (h.location_id IS NULL OR s.location_id = h.location_id)), 0)::text AS units
         FROM stock_holds h
         JOIN product_variants v ON v.tenant_id = h.tenant_id AND v.id = h.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
         LEFT JOIN stock_locations loc ON loc.tenant_id = h.tenant_id AND loc.id = h.location_id
        WHERE h.released_at IS NULL ORDER BY h.created_at DESC`,
    );
    return {
      locations: locs.map((l) => ({ id: l.id, path: l.path, name: l.name, reason: l.hold_reason, units: num(l.units) })),
      items: items.map((h) => ({
        id: h.id,
        sku: h.sku,
        name: h.name,
        lotCode: h.lot_code,
        locationPath: h.path,
        reason: h.reason,
        createdAt: toDate(h.created_at),
        units: num(h.units),
      })),
    };
  });
}

// ═══════════════ السعة والإشغال ═══════════════

export async function setLocationCapacity(db: Database, tenantId: string, locationId: string, capacity: Quantity | null): Promise<void> {
  const value = capacity === null || capacity === "" ? null : Number(capacity);
  if (value !== null && !(value > 0)) throw new DomainError("VALIDATION", "السعة رقم موجب", [{ key: "capacity", message: "غير صالح" }]);
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query(`UPDATE stock_locations SET capacity = $2::numeric WHERE id = $1 AND NOT is_virtual RETURNING id`, [
      locationId,
      value === null ? null : String(value),
    ]);
    if (rows.length === 0) throw new DomainError("NOT_FOUND", "الموقع غير موجود");
  });
}

export interface LocationOccupancy {
  locationId: string;
  path: string;
  capacity: number | null;
  used: number;
  /** 0..1 (أو أكثر عند تجاوز السعة)؛ null بلا سعة محددة. */
  ratio: number | null;
  onHold: boolean;
}

export async function getOccupancy(db: Database, tenantId: string): Promise<LocationOccupancy[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; path: string; capacity: string | null; used: string; on_hold: boolean }>(
      `SELECT l.id, l.path, l.capacity::text AS capacity, l.on_hold,
              coalesce((SELECT sum(s.quantity) FROM stock_items s WHERE s.location_id = l.id AND s.quantity > 0), 0)::text AS used
         FROM stock_locations l WHERE NOT l.is_virtual ORDER BY l.path`,
    );
    return rows.map((r) => {
      const capacity = r.capacity === null ? null : num(r.capacity);
      return { locationId: r.id, path: r.path, capacity, used: num(r.used), ratio: capacity ? num(r.used) / capacity : null, onHold: r.on_hold };
    });
  });
}

// ═══════════════ الحجوزات والمتاح للبيع ═══════════════

export async function createReservation(
  db: Database,
  tenantId: string,
  input: { variantId: string; quantity: Quantity; orderRef: string; customer?: string; custom?: unknown },
): Promise<{ id: string }> {
  if (!input.orderRef.trim()) throw new DomainError("VALIDATION", "رقم الطلب مطلوب");
  return withTenant(db, tenantId, async (tx) => {
    const finish = await customizedDocument(tx, tenantId, "reservation", { customer: input.customer }, input.custom);
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO reservations (tenant_id, variant_id, quantity, order_ref, customer) VALUES ($1, $2, $3::numeric, $4, $5) RETURNING id`,
      [tenantId, input.variantId, String(input.quantity), input.orderRef.trim(), input.customer?.trim() || null],
    );
    const { id } = rows[0] as { id: string };
    await finish(id);
    return { id };
  });
}

export async function releaseReservation(db: Database, tenantId: string, id: string): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query(
      `UPDATE reservations SET status = 'released', closed_at = now() WHERE id = $1 AND status = 'active' RETURNING id`,
      [id],
    );
    if (rows.length === 0) throw new DomainError("NOT_FOUND", "الحجز غير موجود أو مغلق");
  });
}

export interface Reservation {
  id: string;
  sku: string;
  name: string;
  quantity: number;
  orderRef: string;
  customer: string | null;
  status: "active" | "released" | "fulfilled";
  createdAt: Date;
}

export async function listReservations(db: Database, tenantId: string): Promise<Reservation[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; sku: string; name: string; quantity: string; order_ref: string; customer: string | null; status: Reservation["status"]; created_at: Date }>(
      `SELECT r.id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, r.quantity::text AS quantity,
              r.order_ref, r.customer, r.status, r.created_at
         FROM reservations r
         JOIN product_variants v ON v.tenant_id = r.tenant_id AND v.id = r.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        ORDER BY (r.status = 'active') DESC, r.created_at DESC
        LIMIT 200`,
    );
    return rows.map((r) => ({ ...r, quantity: num(r.quantity), orderRef: r.order_ref, createdAt: toDate(r.created_at) }));
  });
}

export interface Availability {
  variantId: string;
  sku: string;
  name: string;
  /** كل الرصيد في المواقع الفعلية. */
  onHand: number;
  /** تحت الحجر (موقع محجور أو حجر صنف/دفعة). */
  held: number;
  reserved: number;
  /** المتاح للبيع/الصرف = الصالح للصرف − المحجوز. */
  atp: number;
}

export async function getAvailability(db: Database, tenantId: string): Promise<Availability[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; sku: string; name: string; on_hand: string; sellable: string; reserved: string }>(
      `SELECT v.id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name,
              coalesce((SELECT sum(s.quantity) FROM stock_items s
                         JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
                        WHERE s.variant_id = v.id AND NOT l.is_virtual), 0)::text AS on_hand,
              app.sellable_on_hand(v.id)::text AS sellable,
              app.reserved_quantity(v.id, NULL)::text AS reserved
         FROM product_variants v
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE v.status = 'active'
        ORDER BY v.sku`,
    );
    return rows
      .map((r) => {
        const onHand = num(r.on_hand);
        const sellable = num(r.sellable);
        const reserved = num(r.reserved);
        return { variantId: r.id, sku: r.sku, name: r.name, onHand, held: onHand - sellable, reserved, atp: sellable - reserved };
      })
      .filter((a) => a.onHand > 0 || a.reserved > 0);
  });
}
