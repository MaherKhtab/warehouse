// خدمات المخزون بالقيد المزدوج.
// القاعدة: لا يوجد في هذا الملف (ولا في أي مكان) UPDATE على stock_items.
// كل تغيير = INSERT في stock_movements، والـ trigger يحدّث طرفي القيد في نفس المعاملة ذرياً.
import { DomainError } from "../db/errors";
import { assertUuid, withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { settleOversale } from "./oversale";
import { getVirtualLocationId } from "./locations";

export type MovementType =
  | "receipt"
  | "issue"
  | "transfer"
  | "adjustment"
  | "count"
  | "return_in"
  | "return_out"
  | "reversal"
  | "assembly"
  | "disassembly";

export type Quantity = number | string;

export interface MovementInput {
  type: Exclude<MovementType, "reversal" | "count" | "assembly" | "disassembly">;
  variantId: string;
  fromLocationId: string;
  toLocationId: string;
  quantity: Quantity;
  lotCode?: string;
  serialNumber?: string;
  expiresOn?: string;
  unitCost?: Quantity;
  reference?: string;
  note?: string;
  /** مفتاح فريد لكل حركة تُسجَّل دون اتصال؛ إعادة الإرسال لا تكرر الأثر. */
  idempotencyKey?: string;
  actor?: string;
  /** المستند الذي أنشأ الحركة (أمر استلام، مرتجع، شحنة، قائمة تجهيز) — للتتبع والتدقيق. */
  documentType?: "receiving" | "rma" | "shipment" | "pick" | "cycle_count" | "task";
  documentId?: string;
  occurredAt?: Date;
}

export interface StockMovement {
  id: string;
  type: MovementType;
  variantId: string;
  fromLocationId: string;
  toLocationId: string;
  quantity: string;
  lotCode: string | null;
  serialNumber: string | null;
  reference: string | null;
  reversesMovementId: string | null;
  idempotencyKey: string | null;
  occurredAt: Date;
}

export interface PositionBalance {
  locationId: string;
  quantity: string;
}

export interface MovementResult {
  movement: StockMovement;
  /** true إذا كانت الحركة مسجلة مسبقاً بنفس idempotencyKey (لم يُطبَّق أثر جديد). */
  duplicate: boolean;
  /** رصيد موقعي المصدر والوجهة بعد الحركة (نفس التشغيلة/التسلسلي). */
  balances: { from: PositionBalance; to: PositionBalance };
}

interface MovementRow {
  id: string;
  movement_type: MovementType;
  variant_id: string;
  from_location_id: string;
  to_location_id: string;
  quantity: string;
  lot_code: string | null;
  serial_number: string | null;
  reference: string | null;
  reverses_movement_id: string | null;
  idempotency_key: string | null;
  occurred_at: Date | string;
}

function movementColumns(alias = ""): string {
  const a = alias ? `${alias}.` : "";
  return `${a}id, ${a}movement_type, ${a}variant_id, ${a}from_location_id, ${a}to_location_id,
  ${a}quantity::text AS quantity, ${a}lot_code, ${a}serial_number, ${a}reference, ${a}reverses_movement_id,
  ${a}idempotency_key, ${a}occurred_at`;
}
const MOVEMENT_COLUMNS = movementColumns();

function toMovement(r: MovementRow): StockMovement {
  return {
    id: r.id,
    type: r.movement_type,
    variantId: r.variant_id,
    fromLocationId: r.from_location_id,
    toLocationId: r.to_location_id,
    quantity: r.quantity,
    lotCode: r.lot_code,
    serialNumber: r.serial_number,
    reference: r.reference,
    reversesMovementId: r.reverses_movement_id,
    idempotencyKey: r.idempotency_key,
    occurredAt: r.occurred_at instanceof Date ? r.occurred_at : new Date(r.occurred_at),
  };
}

const DECIMAL_RE = /^\d+(\.\d{1,4})?$/;

function normalizeQuantity(q: Quantity): string {
  const s = typeof q === "number" ? String(q) : q.trim();
  if (!DECIMAL_RE.test(s) || Number(s) <= 0) {
    throw new DomainError("VALIDATION", "الكمية يجب أن تكون رقماً موجباً بأربع خانات عشرية كحد أقصى");
  }
  return s;
}

async function positionBalance(
  tx: SqlClient,
  m: StockMovement,
  locationId: string,
): Promise<PositionBalance> {
  const { rows } = await tx.query<{ quantity: string }>(
    `SELECT quantity::text AS quantity FROM stock_items
      WHERE variant_id = $1 AND location_id = $2
        AND lot_code IS NOT DISTINCT FROM $3 AND serial_number IS NOT DISTINCT FROM $4`,
    [m.variantId, locationId, m.lotCode, m.serialNumber],
  );
  return { locationId, quantity: rows[0]?.quantity ?? "0.0000" };
}

async function withBalances(tx: SqlClient, movement: StockMovement, duplicate: boolean): Promise<MovementResult> {
  return {
    movement,
    duplicate,
    balances: {
      from: await positionBalance(tx, movement, movement.fromLocationId),
      to: await positionBalance(tx, movement, movement.toLocationId),
    },
  };
}

/**
 * يسجّل حركة داخل معاملة قائمة (السياق مضبوط مسبقاً).
 * قابل للتركيب: عدة حركات في معاملة واحدة تنجح معاً أو تفشل معاً.
 */
export async function postMovement(tx: SqlClient, tenantId: string, input: MovementInput): Promise<MovementResult> {
  assertUuid(input.variantId, "variantId");
  assertUuid(input.fromLocationId, "fromLocationId");
  assertUuid(input.toLocationId, "toLocationId");
  if (input.fromLocationId === input.toLocationId) {
    throw new DomainError("VALIDATION", "موقع المصدر والوجهة متطابقان");
  }
  const quantity = normalizeQuantity(input.quantity);

  const { rows } = await tx.query<MovementRow>(
    `INSERT INTO stock_movements
       (tenant_id, movement_type, variant_id, from_location_id, to_location_id, quantity,
        lot_code, serial_number, expires_on, unit_cost, reference, note, idempotency_key, actor, occurred_at,
        document_type, document_id)
     VALUES ($1, $2, $3, $4, $5, $6::numeric, $7, $8, $9::date, $10::numeric, $11, $12, $13, $14,
             coalesce($15::timestamptz, now()), $16, $17::uuid)
     ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
     RETURNING ${MOVEMENT_COLUMNS}`,
    [
      tenantId,
      input.type,
      input.variantId,
      input.fromLocationId,
      input.toLocationId,
      quantity,
      input.lotCode ?? null,
      input.serialNumber ?? null,
      input.expiresOn ?? null,
      input.unitCost === undefined ? null : String(input.unitCost),
      input.reference ?? null,
      input.note ?? null,
      input.idempotencyKey ?? null,
      input.actor ?? null,
      input.occurredAt?.toISOString() ?? null,
      input.documentType ?? null,
      input.documentId ?? null,
    ],
  );

  if (rows[0]) return withBalances(tx, toMovement(rows[0]), false);

  // تعارض idempotency: نعيد الحركة الأصلية دون أثر جديد.
  const existing = await tx.query<MovementRow>(
    `SELECT ${MOVEMENT_COLUMNS} FROM stock_movements WHERE idempotency_key = $1`,
    [input.idempotencyKey ?? null],
  );
  if (!existing.rows[0]) throw new DomainError("NOT_FOUND", "تعذر تسجيل الحركة");
  return withBalances(tx, toMovement(existing.rows[0]), true);
}

/** الدالة الذرية الأساسية: معاملة واحدة = حركة + تحديث طرفي القيد. */
export async function recordMovement(db: Database, tenantId: string, input: MovementInput): Promise<MovementResult> {
  return withTenant(db, tenantId, (tx) => postMovement(tx, tenantId, input));
}

type CommonFields = Omit<MovementInput, "type" | "fromLocationId" | "toLocationId">;

/** استلام من المورد إلى موقع فيزيائي. */
export async function receiveStock(
  db: Database,
  tenantId: string,
  input: CommonFields & { locationId: string },
): Promise<MovementResult> {
  return withTenant(db, tenantId, async (tx) => {
    const result = await postMovement(tx, tenantId, {
      ...input,
      type: "receipt",
      fromLocationId: await getVirtualLocationId(tx, "supplier"),
      toLocationId: input.locationId,
    });
    if (!result.duplicate) await settleOversale(tx, tenantId, input.locationId, new Map([[input.variantId, Number(input.quantity)]]));
    return result;
  });
}

/** صرف/بيع من موقع فيزيائي إلى العميل. */
export async function issueStock(
  db: Database,
  tenantId: string,
  input: CommonFields & { locationId: string },
): Promise<MovementResult> {
  return withTenant(db, tenantId, async (tx) =>
    postMovement(tx, tenantId, {
      ...input,
      type: "issue",
      fromLocationId: input.locationId,
      toLocationId: await getVirtualLocationId(tx, "customer"),
    }),
  );
}

/** مرتجع من العميل إلى موقع فيزيائي. */
export async function returnFromCustomer(
  db: Database,
  tenantId: string,
  input: CommonFields & { locationId: string },
): Promise<MovementResult> {
  return withTenant(db, tenantId, async (tx) =>
    postMovement(tx, tenantId, {
      ...input,
      type: "return_in",
      fromLocationId: await getVirtualLocationId(tx, "customer"),
      toLocationId: input.locationId,
    }),
  );
}

/** نقل بين موقعين فيزيائيين. */
export async function transferStock(
  db: Database,
  tenantId: string,
  input: CommonFields & { fromLocationId: string; toLocationId: string },
): Promise<MovementResult> {
  return recordMovement(db, tenantId, { ...input, type: "transfer" });
}

/**
 * جرد: يُدخل الكمية المعدودة، ويحسب الفرق في قاعدة البيانات تحت قفل الصف (app.record_count)
 * ثم يسجله كحركة count مقابل موقع التسويات. يعيد null إذا لم يوجد فرق.
 */
export async function recordCount(
  db: Database,
  tenantId: string,
  input: {
    variantId: string;
    locationId: string;
    counted: Quantity;
    lotCode?: string;
    serialNumber?: string;
    reference?: string;
    actor?: string;
    idempotencyKey?: string;
  },
): Promise<StockMovement | null> {
  assertUuid(input.variantId, "variantId");
  assertUuid(input.locationId, "locationId");
  const counted = typeof input.counted === "number" ? String(input.counted) : input.counted.trim();
  if (!/^\d+(\.\d{1,4})?$/.test(counted)) throw new DomainError("VALIDATION", "الكمية المعدودة غير صالحة");

  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string | null }>(
      "SELECT app.record_count($1, $2, $3::numeric, $4, $5, $6, $7, $8) AS id",
      [
        input.variantId,
        input.locationId,
        counted,
        input.lotCode ?? null,
        input.serialNumber ?? null,
        input.reference ?? null,
        input.actor ?? null,
        input.idempotencyKey ?? null,
      ],
    );
    const id = rows[0]?.id;
    if (!id) return null;
    const m = await tx.query<MovementRow>(`SELECT ${MOVEMENT_COLUMNS} FROM stock_movements WHERE id = $1`, [id]);
    return m.rows[0] ? toMovement(m.rows[0]) : null;
  });
}

/** تصحيح حركة بحركة عكسية مطابقة (الدفتر لا يُعدَّل). مرة واحدة فقط لكل حركة. */
export async function reverseMovement(
  db: Database,
  tenantId: string,
  movementId: string,
  options: { reason: string; actor?: string },
): Promise<MovementResult> {
  assertUuid(movementId, "movementId");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<MovementRow>(
      `INSERT INTO stock_movements
         (tenant_id, movement_type, variant_id, from_location_id, to_location_id, quantity,
          lot_code, serial_number, reference, note, actor, reverses_movement_id)
       SELECT tenant_id, 'reversal', variant_id, to_location_id, from_location_id, quantity,
              lot_code, serial_number, reference, $2, $3, id
         FROM stock_movements WHERE id = $1
       RETURNING ${MOVEMENT_COLUMNS}`,
      [movementId, options.reason, options.actor ?? null],
    );
    if (!rows[0]) throw new DomainError("NOT_FOUND", "الحركة غير موجودة");
    return withBalances(tx, toMovement(rows[0]), false);
  });
}

export interface StockOnHand {
  variantId: string;
  locationId: string;
  locationPath: string;
  lotCode: string | null;
  serialNumber: string | null;
  expiresOn: string | null;
  quantity: string;
}

/** الرصيد الفيزيائي الحالي (المواقع الافتراضية مستبعدة). */
export async function getStockOnHand(
  db: Database,
  tenantId: string,
  filter: { variantId?: string; locationId?: string } = {},
): Promise<StockOnHand[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      variant_id: string;
      location_id: string;
      path: string;
      lot_code: string | null;
      serial_number: string | null;
      expires_on: string | null;
      quantity: string;
    }>(
      `SELECT s.variant_id, s.location_id, l.path, s.lot_code, s.serial_number,
              s.expires_on::text AS expires_on, s.quantity::text AS quantity
         FROM stock_items s
         JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
        WHERE NOT l.is_virtual AND s.quantity <> 0
          AND ($1::uuid IS NULL OR s.variant_id = $1)
          AND ($2::uuid IS NULL OR s.location_id = $2)
        ORDER BY l.path, s.lot_code NULLS FIRST, s.serial_number NULLS FIRST`,
      [filter.variantId ?? null, filter.locationId ?? null],
    );
    return rows.map((r) => ({
      variantId: r.variant_id,
      locationId: r.location_id,
      locationPath: r.path,
      lotCode: r.lot_code,
      serialNumber: r.serial_number,
      expiresOn: r.expires_on,
      quantity: r.quantity,
    }));
  });
}

/** تدقيق الدفتر: يجب أن يعيد مصفوفة فارغة دائماً. */
export async function verifyLedger(
  db: Database,
  tenantId: string,
): Promise<{ variantId: string; locationId: string; cardQuantity: string; ledgerQuantity: string }[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      variant_id: string;
      location_id: string;
      card_quantity: string;
      ledger_quantity: string;
    }>(
      `SELECT variant_id, location_id, card_quantity::text AS card_quantity, ledger_quantity::text AS ledger_quantity
         FROM stock_ledger_discrepancies`,
    );
    return rows.map((r) => ({
      variantId: r.variant_id,
      locationId: r.location_id,
      cardQuantity: r.card_quantity,
      ledgerQuantity: r.ledger_quantity,
    }));
  });
}

export interface MovementLogEntry extends StockMovement {
  sku: string;
  fromPath: string;
  toPath: string;
  note: string | null;
  /** تم عكس هذه الحركة بحركة reversal لاحقة. */
  reversed: boolean;
  /** جزء من عملية تجميع/تفكيك (لا تُعكس منفردة). */
  operationId: string | null;
}

/** سجل الحركات الأحدث أولاً مع الرمز ومسارات المواقع. */
export async function listMovements(
  db: Database,
  tenantId: string,
  filter: { variantId?: string; limit?: number } = {},
): Promise<MovementLogEntry[]> {
  const limit = Math.min(Math.max(filter.limit ?? 50, 1), 500);
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<
      MovementRow & {
        sku: string;
        from_path: string;
        to_path: string;
        note: string | null;
        reversed: boolean;
        operation_id: string | null;
      }
    >(
      `SELECT ${movementColumns("m")}, m.note, m.operation_id, v.sku,
              f.path AS from_path, t.path AS to_path,
              EXISTS (SELECT 1 FROM stock_movements r
                       WHERE r.tenant_id = m.tenant_id AND r.reverses_movement_id = m.id) AS reversed
         FROM stock_movements m
         JOIN product_variants v ON v.tenant_id = m.tenant_id AND v.id = m.variant_id
         JOIN stock_locations f ON f.tenant_id = m.tenant_id AND f.id = m.from_location_id
         JOIN stock_locations t ON t.tenant_id = m.tenant_id AND t.id = m.to_location_id
        WHERE ($1::uuid IS NULL OR m.variant_id = $1)
        ORDER BY m.recorded_at DESC, m.id
        LIMIT $2`,
      [filter.variantId ?? null, limit],
    );
    return rows.map((r) => ({
      ...toMovement(r),
      sku: r.sku,
      fromPath: r.from_path,
      toPath: r.to_path,
      note: r.note,
      reversed: r.reversed,
      operationId: r.operation_id,
    }));
  });
}

export interface LowStockRow {
  variantId: string;
  sku: string;
  label: string;
  unit: string;
  onHand: string;
  reorderPoint: string;
  /** الكمية المقترحة لإعادة الرصيد إلى ضعف الحد (اقتراح للعرض فقط). */
  suggested: string;
  /** آخر موقع استُلمت فيه النسخة — لتعبئة نموذج الاستلام السريع. */
  lastReceiptLocationId: string | null;
}

/**
 * النسخ التي هبط رصيدها الفعلي (مجموع المواقع غير الافتراضية، أي ناتج الدفتر) إلى حد إعادة الطلب أو دونه.
 * قراءة فقط تحت RLS؛ لا تمس الأرصدة.
 */
export async function listLowStock(db: Database, tenantId: string): Promise<LowStockRow[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      variant_id: string;
      sku: string;
      label: string;
      unit: string;
      on_hand: string;
      reorder_point: string;
      suggested: string;
      last_location: string | null;
    }>(
      `WITH on_hand AS (
         SELECT s.variant_id, sum(s.quantity) AS qty
           FROM stock_items s
           JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
          WHERE NOT l.is_virtual
          GROUP BY s.variant_id
       )
       SELECT v.id AS variant_id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS label, t.unit,
              coalesce(o.qty, 0)::text AS on_hand, v.reorder_point::text AS reorder_point,
              greatest(v.reorder_point * 2 - coalesce(o.qty, 0), 0)::text AS suggested,
              (SELECT m.to_location_id FROM stock_movements m
                WHERE m.variant_id = v.id AND m.movement_type = 'receipt'
                ORDER BY m.recorded_at DESC LIMIT 1) AS last_location
         FROM product_variants v
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
         LEFT JOIN on_hand o ON o.variant_id = v.id
        WHERE v.reorder_point IS NOT NULL AND v.status = 'active' AND t.status = 'active'
          AND coalesce(o.qty, 0) <= v.reorder_point
        ORDER BY coalesce(o.qty, 0) / nullif(v.reorder_point, 0) NULLS LAST, v.sku`,
    );
    return rows.map((r) => ({
      variantId: r.variant_id,
      sku: r.sku,
      label: r.label,
      unit: r.unit,
      onHand: r.on_hand,
      reorderPoint: r.reorder_point,
      suggested: r.suggested,
      lastReceiptLocationId: r.last_location,
    }));
  });
}
