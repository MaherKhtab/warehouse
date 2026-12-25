// الوارد: أوامر الاستلام (المتوقع مقابل المستلم)، التسكين الذكي المقترح، والمرتجعات مع الفرز.
// كل كمية تدخل المخزون حركة في الدفتر مرتبطة بمستندها (document_type/document_id)؛ لا أرصدة تُكتب مباشرة.
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { customizedDocument } from "./customization";
import { postMovement, type MovementResult, type Quantity } from "./inventory";
import { getVirtualLocationId } from "./locations";

const num = (v: string | number | null | undefined) => Number(v ?? 0);

// ═══════════════ أوامر الاستلام ═══════════════

export interface ReceivingLineInput {
  variantId: string;
  expectedQty: Quantity;
}

export async function createReceivingOrder(
  db: Database,
  tenantId: string,
  input: { reference: string; supplier?: string; expectedOn?: string; lines: readonly ReceivingLineInput[]; custom?: unknown },
): Promise<{ id: string }> {
  if (!input.reference.trim()) throw new DomainError("VALIDATION", "رقم أمر الاستلام مطلوب");
  if (input.lines.length === 0) throw new DomainError("VALIDATION", "أضف صنفاً واحداً على الأقل");
  return withTenant(db, tenantId, async (tx) => {
    const finish = await customizedDocument(tx, tenantId, "receiving", { supplier: input.supplier, expected_on: input.expectedOn }, input.custom);
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO receiving_orders (tenant_id, reference, supplier, expected_on) VALUES ($1, $2, $3, $4::date) RETURNING id`,
      [tenantId, input.reference.trim(), input.supplier?.trim() || null, input.expectedOn || null],
    );
    const id = (rows[0] as { id: string }).id;
    for (const line of input.lines) {
      await tx.query(
        `INSERT INTO receiving_lines (tenant_id, order_id, variant_id, expected_qty) VALUES ($1, $2, $3, $4::numeric)`,
        [tenantId, id, line.variantId, String(line.expectedQty)],
      );
    }
    await finish(id);
    return { id };
  });
}

export interface ReceivingLine {
  variantId: string;
  sku: string;
  name: string;
  trackLot: boolean;
  trackSerial: boolean;
  expected: number;
  received: number;
  /** المستلم − المتوقع: سالب = نقص، موجب = زيادة. */
  variance: number;
}

export interface ReceivingOrder {
  id: string;
  reference: string;
  supplier: string | null;
  expectedOn: string | null;
  status: "open" | "closed";
  createdAt: Date;
  lines: ReceivingLine[];
  expected: number;
  received: number;
}

async function loadOrders(tx: SqlClient, id?: string): Promise<ReceivingOrder[]> {
  const { rows: orders } = await tx.query<{ id: string; reference: string; supplier: string | null; expected_on: string | null; status: "open" | "closed"; created_at: Date }>(
    `SELECT id, reference, supplier, expected_on::text AS expected_on, status, created_at
       FROM receiving_orders WHERE ($1::uuid IS NULL OR id = $1) ORDER BY status, created_at DESC`,
    [id ?? null],
  );
  const { rows: lines } = await tx.query<{ order_id: string; variant_id: string; sku: string; name: string; track_lot: boolean; track_serial: boolean; expected: string; received: string }>(
    `SELECT l.order_id, l.variant_id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, t.track_lot, t.track_serial,
            l.expected_qty::text AS expected,
            coalesce((SELECT sum(m.quantity) FROM stock_movements m
                       WHERE m.document_type = 'receiving' AND m.document_id = l.order_id AND m.variant_id = l.variant_id
                         AND m.movement_type = 'receipt'), 0)::text AS received
       FROM receiving_lines l
       JOIN product_variants v ON v.tenant_id = l.tenant_id AND v.id = l.variant_id
       JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
      WHERE ($1::uuid IS NULL OR l.order_id = $1)
      ORDER BY v.sku`,
    [id ?? null],
  );
  return orders.map((o) => {
    const ls = lines
      .filter((l) => l.order_id === o.id)
      .map((l) => ({
        variantId: l.variant_id,
        sku: l.sku,
        name: l.name,
        trackLot: l.track_lot,
        trackSerial: l.track_serial,
        expected: num(l.expected),
        received: num(l.received),
        variance: num(l.received) - num(l.expected),
      }));
    return {
      id: o.id,
      reference: o.reference,
      supplier: o.supplier,
      expectedOn: o.expected_on,
      status: o.status,
      createdAt: o.created_at instanceof Date ? o.created_at : new Date(o.created_at),
      lines: ls,
      expected: ls.reduce((n, l) => n + l.expected, 0),
      received: ls.reduce((n, l) => n + l.received, 0),
    };
  });
}

export async function listReceivingOrders(db: Database, tenantId: string): Promise<ReceivingOrder[]> {
  return withTenant(db, tenantId, (tx) => loadOrders(tx));
}

export async function getReceivingOrder(db: Database, tenantId: string, id: string): Promise<ReceivingOrder | null> {
  return withTenant(db, tenantId, async (tx) => (await loadOrders(tx, id))[0] ?? null);
}

/** استلام كمية من سطر في الأمر: حركة receipt من المورد إلى الموقع، مرتبطة بالأمر. */
export async function receiveAgainstOrder(
  db: Database,
  tenantId: string,
  input: {
    orderId: string;
    variantId: string;
    locationId: string;
    quantity: Quantity;
    lotCode?: string;
    serialNumber?: string;
    expiresOn?: string;
    idempotencyKey?: string;
    actor?: string;
  },
): Promise<MovementResult> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ reference: string; status: string }>(
      `SELECT o.reference, o.status FROM receiving_orders o
        JOIN receiving_lines l ON l.tenant_id = o.tenant_id AND l.order_id = o.id
       WHERE o.id = $1 AND l.variant_id = $2`,
      [input.orderId, input.variantId],
    );
    const order = rows[0];
    if (!order) throw new DomainError("NOT_FOUND", "الصنف ليس ضمن أمر الاستلام");
    if (order.status !== "open") throw new DomainError("VALIDATION", "أمر الاستلام مغلق");
    return postMovement(tx, tenantId, {
      type: "receipt",
      variantId: input.variantId,
      fromLocationId: await getVirtualLocationId(tx, "supplier"),
      toLocationId: input.locationId,
      quantity: input.quantity,
      lotCode: input.lotCode,
      serialNumber: input.serialNumber,
      expiresOn: input.expiresOn,
      reference: order.reference,
      idempotencyKey: input.idempotencyKey,
      actor: input.actor,
      documentType: "receiving",
      documentId: input.orderId,
    });
  });
}

/** إغلاق الأمر وإرجاع ملخص الفروقات (نقص/زيادة لكل صنف). */
export async function closeReceivingOrder(db: Database, tenantId: string, id: string): Promise<ReceivingOrder> {
  return withTenant(db, tenantId, async (tx) => {
    await tx.query(`UPDATE receiving_orders SET status = 'closed', closed_at = now() WHERE id = $1 AND status = 'open'`, [id]);
    const order = (await loadOrders(tx, id))[0];
    if (!order) throw new DomainError("NOT_FOUND", "أمر الاستلام غير موجود");
    return order;
  });
}

// ═══════════════ التسكين الذكي ═══════════════

export interface PutawaySuggestion {
  locationId: string;
  path: string;
  name: string;
  reason: "same_item" | "free_capacity" | "empty";
  /** كمية هذا الصنف الموجودة في الموقع الآن. */
  sameItemQty: number;
  /** السعة المتبقية بالوحدات (null = بلا سعة محددة). */
  free: number | null;
}

/**
 * يقترح الرف الأنسب: (1) رف فيه الصنف نفسه وتتسع سعته، (2) أكثر الرفوف فراغاً، (3) رف فارغ.
 * التسكين إلى رفوف وخانات تخزين فقط (لا مناطق استلام)، ويستبعد المحجور وموقع المصدر وما لا يتسع للكمية.
 */
export async function suggestPutaway(
  db: Database,
  tenantId: string,
  input: { variantId: string; quantity: Quantity; fromLocationId?: string },
  limit = 3,
): Promise<PutawaySuggestion[]> {
  const qty = Number(input.quantity);
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; path: string; name: string; capacity: string | null; used: string; same: string }>(
      `SELECT l.id, l.path, l.name, l.capacity::text AS capacity,
              coalesce(sum(s.quantity), 0)::text AS used,
              coalesce(sum(s.quantity) FILTER (WHERE s.variant_id = $1), 0)::text AS same
         FROM stock_locations l
         LEFT JOIN stock_items s ON s.tenant_id = l.tenant_id AND s.location_id = l.id AND s.quantity > 0
        WHERE NOT l.is_virtual AND NOT l.on_hold AND l.kind IN ('shelf', 'bin')
          AND ($2::uuid IS NULL OR l.id <> $2)
        GROUP BY l.id, l.path, l.name, l.capacity`,
      [input.variantId, input.fromLocationId ?? null],
    );
    return rows
      .map((r) => {
        const free = r.capacity === null ? null : num(r.capacity) - num(r.used);
        const sameItemQty = num(r.same);
        const reason: PutawaySuggestion["reason"] = sameItemQty > 0 ? "same_item" : num(r.used) === 0 ? "empty" : "free_capacity";
        return { locationId: r.id, path: r.path, name: r.name, reason, sameItemQty, free };
      })
      .filter((s) => s.free === null || s.free >= qty)
      .sort((a, b) => {
        const rank = (s: PutawaySuggestion) => (s.reason === "same_item" ? 0 : s.free !== null ? 1 : 2);
        if (rank(a) !== rank(b)) return rank(a) - rank(b);
        if (a.reason === "same_item") return b.sameItemQty - a.sameItemQty;
        return (b.free ?? 0) - (a.free ?? 0) || a.path.localeCompare(b.path);
      })
      .slice(0, limit);
  });
}

// ═══════════════ المرتجعات (RMA) ═══════════════

export type Disposition = "restock" | "quarantine" | "scrap";

export async function createRma(
  db: Database,
  tenantId: string,
  input: {
    reference: string;
    customer?: string;
    reason?: string;
    lines: readonly { variantId: string; quantity: Quantity; lotCode?: string; serialNumber?: string }[];
    custom?: unknown;
  },
): Promise<{ id: string }> {
  if (!input.reference.trim()) throw new DomainError("VALIDATION", "رقم المرتجع مطلوب");
  if (input.lines.length === 0) throw new DomainError("VALIDATION", "أضف صنفاً واحداً على الأقل");
  return withTenant(db, tenantId, async (tx) => {
    const finish = await customizedDocument(tx, tenantId, "rma", { customer: input.customer, reason: input.reason }, input.custom);
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO rma_orders (tenant_id, reference, customer, reason) VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, input.reference.trim(), input.customer?.trim() || null, input.reason?.trim() || null],
    );
    const id = (rows[0] as { id: string }).id;
    for (const l of input.lines) {
      await tx.query(
        `INSERT INTO rma_lines (tenant_id, rma_id, variant_id, quantity, lot_code, serial_number) VALUES ($1, $2, $3, $4::numeric, $5, $6)`,
        [tenantId, id, l.variantId, String(l.quantity), l.lotCode ?? null, l.serialNumber ?? null],
      );
    }
    await finish(id);
    return { id };
  });
}

/** موقع افتراضي لكل فرز: الحجر → أول موقع محجور بغير سبب "تالف"، التالف → موقع محجور سببه "تالف". */
async function dispositionLocation(tx: SqlClient, disposition: Disposition): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `SELECT id FROM stock_locations
      WHERE NOT is_virtual AND on_hold AND ($1 = (coalesce(hold_reason, '') LIKE '%تالف%'))
      ORDER BY path LIMIT 1`,
    [disposition === "scrap"],
  );
  if (!rows[0]) {
    throw new DomainError(
      "LOCATION_RULE",
      disposition === "scrap" ? "أنشئ موقعاً محجوراً للتالف (سبب الحجر يحتوي «تالف»)" : "أنشئ موقع حجر لفحص المرتجعات",
    );
  }
  return rows[0].id;
}

/**
 * فرز سطر مرتجع: حركة return_in من العميل إلى موقع الفرز.
 * restock → الموقع المختار (مخزون صالح)، quarantine → موقع الحجر، scrap → موقع التالف (كلاهما محجور لا يُصرف منه).
 */
export async function processRmaLine(
  db: Database,
  tenantId: string,
  input: { lineId: string; disposition: Disposition; locationId?: string; actor?: string },
): Promise<MovementResult> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ rma_id: string; reference: string; variant_id: string; quantity: string; lot_code: string | null; serial_number: string | null; processed_at: Date | null; status: string }>(
      `SELECT l.rma_id, r.reference, l.variant_id, l.quantity::text AS quantity, l.lot_code, l.serial_number, l.processed_at, r.status
         FROM rma_lines l JOIN rma_orders r ON r.tenant_id = l.tenant_id AND r.id = l.rma_id
        WHERE l.id = $1`,
      [input.lineId],
    );
    const line = rows[0];
    if (!line) throw new DomainError("NOT_FOUND", "سطر المرتجع غير موجود");
    if (line.processed_at || line.status !== "open") throw new DomainError("VALIDATION", "تم فرز هذا السطر مسبقاً");
    let target = input.locationId;
    if (input.disposition === "restock") {
      if (!target) throw new DomainError("VALIDATION", "اختر موقع الإرجاع للمخزون الصالح");
    } else {
      target = target ?? (await dispositionLocation(tx, input.disposition));
    }
    const result = await postMovement(tx, tenantId, {
      type: "return_in",
      variantId: line.variant_id,
      fromLocationId: await getVirtualLocationId(tx, "customer"),
      toLocationId: target,
      quantity: line.quantity,
      lotCode: line.lot_code ?? undefined,
      serialNumber: line.serial_number ?? undefined,
      reference: line.reference,
      note: input.disposition === "restock" ? "مرتجع صالح" : input.disposition === "quarantine" ? "مرتجع للفحص" : "مرتجع تالف",
      actor: input.actor,
      idempotencyKey: `rma:${input.lineId}`,
      documentType: "rma",
      documentId: line.rma_id,
    });
    await tx.query(`UPDATE rma_lines SET disposition = $2, location_id = $3, processed_at = now() WHERE id = $1`, [
      input.lineId,
      input.disposition,
      target,
    ]);
    // يُغلق المرتجع تلقائياً عند فرز كل سطوره
    await tx.query(
      `UPDATE rma_orders SET status = 'closed', closed_at = now()
        WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM rma_lines WHERE rma_id = $1 AND processed_at IS NULL)`,
      [line.rma_id],
    );
    return result;
  });
}

export interface RmaOrder {
  id: string;
  reference: string;
  customer: string | null;
  reason: string | null;
  status: "open" | "closed";
  createdAt: Date;
  lines: {
    id: string;
    sku: string;
    name: string;
    quantity: number;
    lotCode: string | null;
    serialNumber: string | null;
    disposition: Disposition | null;
    locationPath: string | null;
  }[];
}

export async function listRmas(db: Database, tenantId: string): Promise<RmaOrder[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows: orders } = await tx.query<{ id: string; reference: string; customer: string | null; reason: string | null; status: "open" | "closed"; created_at: Date }>(
      `SELECT id, reference, customer, reason, status, created_at FROM rma_orders ORDER BY status DESC, created_at DESC`,
    );
    const { rows: lines } = await tx.query<{ id: string; rma_id: string; sku: string; name: string; quantity: string; lot_code: string | null; serial_number: string | null; disposition: Disposition | null; path: string | null }>(
      `SELECT l.id, l.rma_id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, l.quantity::text AS quantity,
              l.lot_code, l.serial_number, l.disposition, loc.path
         FROM rma_lines l
         JOIN product_variants v ON v.tenant_id = l.tenant_id AND v.id = l.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
         LEFT JOIN stock_locations loc ON loc.tenant_id = l.tenant_id AND loc.id = l.location_id
        ORDER BY v.sku`,
    );
    return orders.map((o) => ({
      id: o.id,
      reference: o.reference,
      customer: o.customer,
      reason: o.reason,
      status: o.status,
      createdAt: o.created_at instanceof Date ? o.created_at : new Date(o.created_at),
      lines: lines
        .filter((l) => l.rma_id === o.id)
        .map((l) => ({
          id: l.id,
          sku: l.sku,
          name: l.name,
          quantity: num(l.quantity),
          lotCode: l.lot_code,
          serialNumber: l.serial_number,
          disposition: l.disposition,
          locationPath: l.path,
        })),
    }));
  });
}
