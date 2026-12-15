// العمليات: التحويل بين المستودعات («بضاعة في الطريق»)، التجهيز الذكي FEFO/FIFO، والجرد الدوري.
// كل أثر مخزني حركة في الدفتر مرتبطة بمستندها؛ والحجر والحجز مفروضان في قاعدة البيانات.
import { TERMS } from "../edition";
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { postMovement, type Quantity } from "./inventory";
import { getVirtualLocationId } from "./locations";

const num = (v: string | number | null | undefined) => Number(v ?? 0);
const toDate = (v: Date | string) => (v instanceof Date ? v : new Date(v));

// ═══════════════ التحويل بين المستودعات ═══════════════

export interface ShipmentLineInput {
  variantId: string;
  fromLocationId: string;
  quantity: Quantity;
  lotCode?: string;
  serialNumber?: string;
}

/** إرسال: كل سطر حركة نقل من موقع المصدر إلى «بضاعة في الطريق» في معاملة واحدة. */
export async function shipTransfer(
  db: Database,
  tenantId: string,
  input: { reference: string; toLocationId: string; lines: readonly ShipmentLineInput[]; actor?: string },
): Promise<{ id: string }> {
  if (!input.reference.trim()) throw new DomainError("VALIDATION", "رقم الشحنة مطلوب");
  if (input.lines.length === 0) throw new DomainError("VALIDATION", "أضف صنفاً واحداً على الأقل");
  return withTenant(db, tenantId, async (tx) => {
    const transit = await getVirtualLocationId(tx, "transit");
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO shipments (tenant_id, reference, to_location_id) VALUES ($1, $2, $3) RETURNING id`,
      [tenantId, input.reference.trim(), input.toLocationId],
    );
    const id = (rows[0] as { id: string }).id;
    for (const line of input.lines) {
      if (line.fromLocationId === input.toLocationId) throw new DomainError("VALIDATION", "المصدر والوجهة متطابقان");
      // تاريخ الصلاحية يرافق الدفعة إلى الوجهة
      const exp = await tx.query<{ expires_on: string | null }>(
        `SELECT expires_on::text AS expires_on FROM stock_items
          WHERE variant_id = $1 AND location_id = $2 AND lot_code IS NOT DISTINCT FROM $3 AND serial_number IS NOT DISTINCT FROM $4`,
        [line.variantId, line.fromLocationId, line.lotCode ?? null, line.serialNumber ?? null],
      );
      const expiresOn = exp.rows[0]?.expires_on ?? null;
      await tx.query(
        `INSERT INTO shipment_lines (tenant_id, shipment_id, variant_id, from_location_id, quantity, lot_code, serial_number, expires_on)
         VALUES ($1, $2, $3, $4, $5::numeric, $6, $7, $8::date)`,
        [tenantId, id, line.variantId, line.fromLocationId, String(line.quantity), line.lotCode ?? null, line.serialNumber ?? null, expiresOn],
      );
      await postMovement(tx, tenantId, {
        type: "transfer",
        variantId: line.variantId,
        fromLocationId: line.fromLocationId,
        toLocationId: transit,
        quantity: line.quantity,
        lotCode: line.lotCode,
        serialNumber: line.serialNumber,
        expiresOn: expiresOn ?? undefined,
        reference: input.reference.trim(),
        note: `إرسال إلى ${TERMS.siteKind} آخر`,
        actor: input.actor,
        documentType: "shipment",
        documentId: id,
      });
    }
    return { id };
  });
}

/** تأكيد الاستلام في الوجهة: نقل كل سطر من «بضاعة في الطريق» إلى موقع الوجهة. */
export async function receiveTransfer(db: Database, tenantId: string, shipmentId: string, actor?: string): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ reference: string; to_location_id: string; status: string }>(
      `SELECT reference, to_location_id, status FROM shipments WHERE id = $1 FOR UPDATE`,
      [shipmentId],
    );
    const s = rows[0];
    if (!s) throw new DomainError("NOT_FOUND", "الشحنة غير موجودة");
    if (s.status !== "in_transit") throw new DomainError("VALIDATION", "تم استلام هذه الشحنة مسبقاً");
    const transit = await getVirtualLocationId(tx, "transit");
    const lines = await tx.query<{ id: string; variant_id: string; quantity: string; lot_code: string | null; serial_number: string | null; expires_on: string | null }>(
      `SELECT id, variant_id, quantity::text AS quantity, lot_code, serial_number, expires_on::text AS expires_on
         FROM shipment_lines WHERE shipment_id = $1`,
      [shipmentId],
    );
    for (const l of lines.rows) {
      await postMovement(tx, tenantId, {
        type: "transfer",
        variantId: l.variant_id,
        fromLocationId: transit,
        toLocationId: s.to_location_id,
        quantity: l.quantity,
        lotCode: l.lot_code ?? undefined,
        serialNumber: l.serial_number ?? undefined,
        expiresOn: l.expires_on ?? undefined,
        reference: s.reference,
        note: "استلام تحويل",
        actor,
        idempotencyKey: `shipment-receive:${l.id}`,
        documentType: "shipment",
        documentId: shipmentId,
      });
    }
    await tx.query(`UPDATE shipments SET status = 'received', received_at = now() WHERE id = $1`, [shipmentId]);
  });
}

export interface Shipment {
  id: string;
  reference: string;
  toPath: string;
  status: "in_transit" | "received";
  shippedAt: Date;
  receivedAt: Date | null;
  lines: { sku: string; name: string; fromPath: string; quantity: number; lotCode: string | null }[];
  units: number;
}

export async function listShipments(db: Database, tenantId: string): Promise<Shipment[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows: ships } = await tx.query<{ id: string; reference: string; path: string; status: Shipment["status"]; shipped_at: Date; received_at: Date | null }>(
      `SELECT s.id, s.reference, l.path, s.status, s.shipped_at, s.received_at
         FROM shipments s JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.to_location_id
        ORDER BY (s.status = 'in_transit') DESC, s.shipped_at DESC LIMIT 100`,
    );
    const { rows: lines } = await tx.query<{ shipment_id: string; sku: string; name: string; path: string; quantity: string; lot_code: string | null }>(
      `SELECT sl.shipment_id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, l.path, sl.quantity::text AS quantity, sl.lot_code
         FROM shipment_lines sl
         JOIN product_variants v ON v.tenant_id = sl.tenant_id AND v.id = sl.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
         JOIN stock_locations l ON l.tenant_id = sl.tenant_id AND l.id = sl.from_location_id`,
    );
    return ships.map((s) => {
      const ls = lines
        .filter((l) => l.shipment_id === s.id)
        .map((l) => ({ sku: l.sku, name: l.name, fromPath: l.path, quantity: num(l.quantity), lotCode: l.lot_code }));
      return {
        id: s.id,
        reference: s.reference,
        toPath: s.path,
        status: s.status,
        shippedAt: toDate(s.shipped_at),
        receivedAt: s.received_at ? toDate(s.received_at) : null,
        lines: ls,
        units: ls.reduce((n, l) => n + l.quantity, 0),
      };
    });
  });
}

// ═══════════════ التجهيز الذكي FEFO / FIFO ═══════════════

export type PickPolicy = "fefo" | "fifo";

interface Candidate {
  variant_id: string;
  location_id: string;
  path: string;
  lot_code: string | null;
  serial_number: string | null;
  expires_on: string | null;
  available: string;
  first_in: Date | null;
}

/** مواقع السحب المرشحة لصنف: فعلية، غير محجورة، بلا حجر صنف/دفعة، ناقص ما خُصص في قوائم مفتوحة. */
async function candidates(tx: SqlClient, variantId: string, policy: PickPolicy): Promise<Candidate[]> {
  const { rows } = await tx.query<Candidate>(
    `SELECT s.variant_id, s.location_id, l.path, s.lot_code, s.serial_number, s.expires_on::text AS expires_on,
            (s.quantity - coalesce((SELECT sum(pl.quantity) FROM pick_lines pl
                                     JOIN pick_lists p ON p.tenant_id = pl.tenant_id AND p.id = pl.pick_id
                                    WHERE p.status = 'open' AND pl.picked_at IS NULL
                                      AND pl.variant_id = s.variant_id AND pl.location_id = s.location_id
                                      AND pl.lot_code IS NOT DISTINCT FROM s.lot_code
                                      AND pl.serial_number IS NOT DISTINCT FROM s.serial_number), 0))::text AS available,
            (SELECT min(m.occurred_at) FROM stock_movements m
              WHERE m.variant_id = s.variant_id AND m.to_location_id = s.location_id
                AND m.lot_code IS NOT DISTINCT FROM s.lot_code) AS first_in
       FROM stock_items s
       JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
      WHERE s.variant_id = $1 AND s.quantity > 0 AND NOT l.is_virtual AND NOT l.on_hold
        AND NOT EXISTS (SELECT 1 FROM stock_holds h
                         WHERE h.released_at IS NULL AND h.variant_id = s.variant_id
                           AND (h.lot_code IS NULL OR h.lot_code IS NOT DISTINCT FROM s.lot_code)
                           AND (h.location_id IS NULL OR h.location_id = s.location_id))`,
    [variantId],
  );
  const firstIn = (c: Candidate) => (c.first_in ? toDate(c.first_in).getTime() : 0);
  return rows
    .filter((c) => num(c.available) > 0)
    .sort((a, b) => {
      if (policy === "fefo") {
        // الأقرب انتهاءً أولاً؛ بلا صلاحية في الآخر، ثم الأقدم دخولاً
        const ea = a.expires_on ?? "9999-12-31";
        const eb = b.expires_on ?? "9999-12-31";
        if (ea !== eb) return ea < eb ? -1 : 1;
      }
      return firstIn(a) - firstIn(b) || a.path.localeCompare(b.path);
    });
}

/**
 * ينشئ قائمة تجهيز: يخصص كل سطر طلب على المواقع حسب السياسة، ثم يرتب السطور بمسار الرفوف (path)
 * حتى يمشي العامل مرة واحدة. يحترم الحجوزات: لا يُخصَّص من الكمية المحجوزة لطلبات أخرى.
 */
export async function createPickList(
  db: Database,
  tenantId: string,
  input: { reference: string; orderRef: string; policy: PickPolicy; lines: readonly { variantId: string; quantity: Quantity }[] },
): Promise<{ id: string }> {
  return withTenant(db, tenantId, (tx) => insertPickList(tx, tenantId, input));
}

/** إنشاء قائمة تجهيز داخل معاملة قائمة — تستخدمها الموجات لعدة طلبات ذرياً (waveId وخانة السلة tote اختياريان). */
export async function insertPickList(
  tx: SqlClient,
  tenantId: string,
  input: { reference: string; orderRef: string; policy: PickPolicy; lines: readonly { variantId: string; quantity: Quantity }[]; waveId?: string; tote?: number },
): Promise<{ id: string }> {
  if (!input.reference.trim() || !input.orderRef.trim()) throw new DomainError("VALIDATION", "رقم القائمة ورقم الطلب مطلوبان");
  if (input.lines.length === 0) throw new DomainError("VALIDATION", "أضف صنفاً واحداً على الأقل");
  {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO pick_lists (tenant_id, reference, order_ref, policy, wave_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, input.reference.trim(), input.orderRef.trim(), input.policy, input.waveId ?? null],
    );
    const id = (rows[0] as { id: string }).id;
    const allocations: { c: Candidate; qty: number }[] = [];
    for (const line of input.lines) {
      let need = Number(line.quantity);
      if (!(need > 0)) throw new DomainError("VALIDATION", "الكمية يجب أن تكون موجبة");
      const avail = await tx.query<{ atp: string }>(
        `SELECT (app.sellable_on_hand($1) - app.reserved_quantity($1, $2))::text AS atp`,
        [line.variantId, input.orderRef.trim()],
      );
      if (need > num(avail.rows[0]?.atp)) {
        throw new DomainError("INSUFFICIENT_STOCK", `الكمية المتاحة للتجهيز ${num(avail.rows[0]?.atp)} فقط (بعد الحجر والحجوزات)`);
      }
      for (const c of await candidates(tx, line.variantId, input.policy)) {
        if (need <= 0) break;
        const take = Math.min(need, num(c.available));
        allocations.push({ c, qty: take });
        need -= take;
      }
      if (need > 1e-9) throw new DomainError("INSUFFICIENT_STOCK", "لا توجد مواقع كافية للتجهيز");
    }
    allocations.sort((a, b) => a.c.path.localeCompare(b.c.path));
    let seq = 1;
    for (const a of allocations) {
      await tx.query(
        `INSERT INTO pick_lines (tenant_id, pick_id, sequence, variant_id, location_id, lot_code, serial_number, expires_on, quantity, tote)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9::numeric, $10)`,
        [tenantId, id, seq++, a.c.variant_id, a.c.location_id, a.c.lot_code, a.c.serial_number, a.c.expires_on, String(a.qty), input.tote ?? null],
      );
    }
    return { id };
  }
}

/** تأكيد سحب سطر: صرف للعميل بمرجع الطلب (يستهلك حجزه)، وعند اكتمال القائمة تُغلق وتُستوفى حجوزات الطلب. */
export async function confirmPickLine(db: Database, tenantId: string, lineId: string, actor?: string): Promise<{ completed: boolean }> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ pick_id: string; order_ref: string; status: string; variant_id: string; location_id: string; lot_code: string | null; serial_number: string | null; quantity: string; picked_at: Date | null }>(
      `SELECT pl.pick_id, p.order_ref, p.status, pl.variant_id, pl.location_id, pl.lot_code, pl.serial_number,
              pl.quantity::text AS quantity, pl.picked_at
         FROM pick_lines pl JOIN pick_lists p ON p.tenant_id = pl.tenant_id AND p.id = pl.pick_id
        WHERE pl.id = $1`,
      [lineId],
    );
    const l = rows[0];
    if (!l) throw new DomainError("NOT_FOUND", "سطر التجهيز غير موجود");
    if (l.picked_at || l.status !== "open") return { completed: l.status === "picked" };
    await postMovement(tx, tenantId, {
      type: "issue",
      variantId: l.variant_id,
      fromLocationId: l.location_id,
      toLocationId: await getVirtualLocationId(tx, "customer"),
      quantity: l.quantity,
      lotCode: l.lot_code ?? undefined,
      serialNumber: l.serial_number ?? undefined,
      reference: l.order_ref,
      note: "تجهيز طلب",
      actor,
      idempotencyKey: `pick:${lineId}`,
      documentType: "pick",
      documentId: l.pick_id,
    });
    await tx.query(`UPDATE pick_lines SET picked_at = now() WHERE id = $1`, [lineId]);
    const left = await tx.query(`SELECT 1 FROM pick_lines WHERE pick_id = $1 AND picked_at IS NULL LIMIT 1`, [l.pick_id]);
    if (left.rows.length > 0) return { completed: false };
    const done = await tx.query<{ wave_id: string | null }>(
      `UPDATE pick_lists SET status = 'picked', completed_at = now() WHERE id = $1 RETURNING wave_id`,
      [l.pick_id],
    );
    await tx.query(`UPDATE reservations SET status = 'fulfilled', closed_at = now() WHERE order_ref = $1 AND status = 'active'`, [l.order_ref]);
    // اكتمال آخر قائمة في الموجة يُغلق الموجة نفسها
    const waveId = done.rows[0]?.wave_id;
    if (waveId) {
      await tx.query(
        `UPDATE pick_waves SET status = 'picked', completed_at = now()
          WHERE id = $1 AND status = 'open' AND NOT EXISTS (SELECT 1 FROM pick_lists WHERE wave_id = $1 AND status = 'open')`,
        [waveId],
      );
    }
    return { completed: true };
  });
}

export interface PickList {
  id: string;
  reference: string;
  orderRef: string;
  policy: PickPolicy;
  status: "open" | "picked";
  createdAt: Date;
  lines: { id: string; sequence: number; sku: string; name: string; path: string; lotCode: string | null; serialNumber: string | null; expiresOn: string | null; quantity: number; pickedAt: Date | null }[];
}

export async function listPickLists(db: Database, tenantId: string): Promise<PickList[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows: lists } = await tx.query<{ id: string; reference: string; order_ref: string; policy: PickPolicy; status: PickList["status"]; created_at: Date }>(
      `SELECT id, reference, order_ref, policy, status, created_at FROM pick_lists ORDER BY status, created_at DESC LIMIT 100`,
    );
    const { rows: lines } = await tx.query<{ id: string; pick_id: string; sequence: number; sku: string; name: string; path: string; lot_code: string | null; serial_number: string | null; expires_on: string | null; quantity: string; picked_at: Date | null }>(
      `SELECT pl.id, pl.pick_id, pl.sequence, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, l.path,
              pl.lot_code, pl.serial_number, pl.expires_on::text AS expires_on, pl.quantity::text AS quantity, pl.picked_at
         FROM pick_lines pl
         JOIN product_variants v ON v.tenant_id = pl.tenant_id AND v.id = pl.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
         JOIN stock_locations l ON l.tenant_id = pl.tenant_id AND l.id = pl.location_id
        ORDER BY pl.sequence`,
    );
    return lists.map((p) => ({
      id: p.id,
      reference: p.reference,
      orderRef: p.order_ref,
      policy: p.policy,
      status: p.status,
      createdAt: toDate(p.created_at),
      lines: lines
        .filter((l) => l.pick_id === p.id)
        .map((l) => ({
          id: l.id,
          sequence: Number(l.sequence),
          sku: l.sku,
          name: l.name,
          path: l.path,
          lotCode: l.lot_code,
          serialNumber: l.serial_number,
          expiresOn: l.expires_on,
          quantity: num(l.quantity),
          pickedAt: l.picked_at ? toDate(l.picked_at) : null,
        })),
    }));
  });
}

// ═══════════════ الجرد الدوري ═══════════════

/** ينشئ جرداً لرف (مع ما تحته) أو فئة، ويأخذ لقطة الرصيد المتوقع لكل بطاقة دون إيقاف العمل. */
export async function createCycleCount(
  db: Database,
  tenantId: string,
  input: { reference: string; locationId?: string; category?: string; scheduledOn?: string },
): Promise<{ id: string; lines: number }> {
  if (!input.reference.trim()) throw new DomainError("VALIDATION", "رقم الجرد مطلوب");
  if (!input.locationId && !input.category?.trim()) throw new DomainError("VALIDATION", "اختر موقعاً أو فئة للجرد");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO cycle_counts (tenant_id, reference, location_id, category, scheduled_on)
       VALUES ($1, $2, $3, $4, coalesce($5::date, current_date)) RETURNING id`,
      [tenantId, input.reference.trim(), input.locationId || null, input.category?.trim() || null, input.scheduledOn || null],
    );
    const id = (rows[0] as { id: string }).id;
    const inserted = await tx.query<{ n: number }>(
      `WITH scope AS (
         SELECT l.id FROM stock_locations l
          WHERE NOT l.is_virtual
            AND ($2::uuid IS NULL OR l.id = $2 OR l.path LIKE (SELECT path FROM stock_locations WHERE id = $2) || '/%')
       ), ins AS (
         INSERT INTO cycle_count_lines (tenant_id, count_id, variant_id, location_id, lot_code, serial_number, expected)
         SELECT $1, $3, s.variant_id, s.location_id, s.lot_code, s.serial_number, s.quantity
           FROM stock_items s
           JOIN product_variants v ON v.tenant_id = s.tenant_id AND v.id = s.variant_id
           JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
          WHERE s.quantity <> 0 AND s.location_id IN (SELECT id FROM scope)
            AND ($4::text IS NULL OR t.category = $4)
         RETURNING 1)
       SELECT count(*)::int AS n FROM ins`,
      [tenantId, input.locationId || null, id, input.category?.trim() || null],
    );
    return { id, lines: Number(inserted.rows[0]?.n ?? 0) };
  });
}

export async function submitCountLine(db: Database, tenantId: string, lineId: string, counted: Quantity): Promise<void> {
  const value = Number(counted);
  if (!(value >= 0) || !/^\d+(\.\d{1,4})?$/.test(String(counted).trim())) throw new DomainError("VALIDATION", "الكمية المعدودة غير صالحة");
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query(
      `UPDATE cycle_count_lines SET counted = $2::numeric
        WHERE id = $1 AND (SELECT status FROM cycle_counts c WHERE c.id = cycle_count_lines.count_id) = 'open' RETURNING id`,
      [lineId, String(counted).trim()],
    );
    if (rows.length === 0) throw new DomainError("VALIDATION", "سطر الجرد غير موجود أو الجرد مغلق");
  });
}

/** إغلاق الجرد: كل سطر معدود يمر بـ app.record_count (يحسب الفرق تحت قفل الصف ويسجله حركة جرد). */
export async function closeCycleCount(
  db: Database,
  tenantId: string,
  countId: string,
  actor?: string,
): Promise<{ counted: number; adjusted: number; netVariance: number }> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ reference: string; status: string }>(`SELECT reference, status FROM cycle_counts WHERE id = $1 FOR UPDATE`, [countId]);
    const cc = rows[0];
    if (!cc) throw new DomainError("NOT_FOUND", "الجرد غير موجود");
    if (cc.status !== "open") throw new DomainError("VALIDATION", "الجرد مغلق مسبقاً");
    const lines = await tx.query<{ id: string; variant_id: string; location_id: string; lot_code: string | null; serial_number: string | null; expected: string; counted: string }>(
      `SELECT id, variant_id, location_id, lot_code, serial_number, expected::text AS expected, counted::text AS counted
         FROM cycle_count_lines WHERE count_id = $1 AND counted IS NOT NULL`,
      [countId],
    );
    let adjusted = 0;
    let net = 0;
    for (const l of lines.rows) {
      const r = await tx.query<{ id: string | null }>(
        `SELECT app.record_count($1, $2, $3::numeric, $4, $5, $6, $7, $8) AS id`,
        [l.variant_id, l.location_id, l.counted, l.lot_code, l.serial_number, cc.reference, actor ?? null, `cycle:${l.id}`],
      );
      if (r.rows[0]?.id) {
        adjusted++;
        net += num(l.counted) - num(l.expected);
      }
    }
    await tx.query(`UPDATE cycle_counts SET status = 'closed', closed_at = now() WHERE id = $1`, [countId]);
    return { counted: lines.rows.length, adjusted, netVariance: net };
  });
}

export interface CycleCount {
  id: string;
  reference: string;
  scope: string;
  scheduledOn: string;
  status: "open" | "closed";
  lines: { id: string; sku: string; name: string; path: string; lotCode: string | null; serialNumber: string | null; expected: number; counted: number | null }[];
}

export async function listCycleCounts(db: Database, tenantId: string): Promise<CycleCount[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows: counts } = await tx.query<{ id: string; reference: string; path: string | null; category: string | null; scheduled_on: string; status: CycleCount["status"] }>(
      `SELECT c.id, c.reference, l.path, c.category, c.scheduled_on::text AS scheduled_on, c.status
         FROM cycle_counts c LEFT JOIN stock_locations l ON l.tenant_id = c.tenant_id AND l.id = c.location_id
        ORDER BY c.status DESC, c.scheduled_on DESC LIMIT 50`,
    );
    const { rows: lines } = await tx.query<{ id: string; count_id: string; sku: string; name: string; path: string; lot_code: string | null; serial_number: string | null; expected: string; counted: string | null }>(
      `SELECT cl.id, cl.count_id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, l.path, cl.lot_code, cl.serial_number,
              cl.expected::text AS expected, cl.counted::text AS counted
         FROM cycle_count_lines cl
         JOIN product_variants v ON v.tenant_id = cl.tenant_id AND v.id = cl.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
         JOIN stock_locations l ON l.tenant_id = cl.tenant_id AND l.id = cl.location_id
        ORDER BY l.path, v.sku`,
    );
    return counts.map((c) => ({
      id: c.id,
      reference: c.reference,
      scope: [c.path, c.category].filter(Boolean).join(" · "),
      scheduledOn: c.scheduled_on,
      status: c.status,
      lines: lines
        .filter((l) => l.count_id === c.id)
        .map((l) => ({
          id: l.id,
          sku: l.sku,
          name: l.name,
          path: l.path,
          lotCode: l.lot_code,
          serialNumber: l.serial_number,
          expected: num(l.expected),
          counted: l.counted === null ? null : num(l.counted),
        })),
    }));
  });
}
