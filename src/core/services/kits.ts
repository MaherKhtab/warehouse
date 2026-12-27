// الأطقم: إدارة المكونات، والتجميع/التفكيك كعملية مركّبة ذرية عبر app.run_kit_operation.
// كل الحركات تمر عبر دفتر القيد المزدوج؛ نقص أي مكوّن يرفض العملية كلها (W0001) دون أي أثر.
import { DomainError } from "../db/errors";
import { assertUuid, withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";

export interface KitComponent {
  componentVariantId: string;
  sku: string;
  label: string;
  unit: string;
  quantity: string;
}

export interface KitCandidate {
  id: string;
  sku: string;
  label: string;
  unit: string;
  allowFractional: boolean;
}

const QTY_RE = /^\d+(\.\d{1,4})?$/;

function normalizeQuantity(q: string | number, label: string): string {
  const s = typeof q === "number" ? String(q) : q.trim();
  if (!QTY_RE.test(s) || Number(s) <= 0) throw new DomainError("VALIDATION", `${label} يجب أن تكون رقماً موجباً`);
  return s;
}

export async function listKitComponents(db: Database, tenantId: string, kitVariantId: string): Promise<KitComponent[]> {
  assertUuid(kitVariantId, "kitVariantId");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ component_variant_id: string; sku: string; label: string; unit: string; quantity: string }>(
      `SELECT kc.component_variant_id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS label, t.unit, kc.quantity::text AS quantity
         FROM kit_components kc
         JOIN product_variants v ON v.tenant_id = kc.tenant_id AND v.id = kc.component_variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE kc.kit_variant_id = $1
        ORDER BY v.sku`,
      [kitVariantId],
    );
    return rows.map((r) => ({
      componentVariantId: r.component_variant_id,
      sku: r.sku,
      label: r.label,
      unit: r.unit,
      quantity: r.quantity,
    }));
  });
}

/** النسخ التي يمكن أن تكون مكونات (ليست أطقماً، وغير متتبعة بتسلسل/تشغيلة في هذه المرحلة). */
export async function listKitCandidates(db: Database, tenantId: string): Promise<KitCandidate[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; sku: string; label: string; unit: string; allow_fractional: boolean }>(
      `SELECT v.id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS label, t.unit, t.allow_fractional
         FROM product_variants v
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE NOT t.is_kit AND NOT t.track_serial AND NOT t.track_lot AND v.status = 'active'
        ORDER BY v.sku`,
    );
    return rows.map((r) => ({ id: r.id, sku: r.sku, label: r.label, unit: r.unit, allowFractional: r.allow_fractional }));
  });
}

/** يضيف مكوّناً أو يحدّث كميته لكل طقم واحد. */
export async function setKitComponent(
  db: Database,
  tenantId: string,
  kitVariantId: string,
  componentVariantId: string,
  quantity: string | number,
): Promise<void> {
  assertUuid(kitVariantId, "kitVariantId");
  assertUuid(componentVariantId, "componentVariantId");
  const qty = normalizeQuantity(quantity, "الكمية لكل طقم");
  await withTenant(db, tenantId, (tx) =>
    tx.query(
      `INSERT INTO kit_components (tenant_id, kit_variant_id, component_variant_id, quantity)
       VALUES ($1, $2, $3, $4::numeric)
       ON CONFLICT (tenant_id, kit_variant_id, component_variant_id) DO UPDATE SET quantity = EXCLUDED.quantity`,
      [tenantId, kitVariantId, componentVariantId, qty],
    ),
  );
}

export async function removeKitComponent(
  db: Database,
  tenantId: string,
  kitVariantId: string,
  componentVariantId: string,
): Promise<void> {
  assertUuid(kitVariantId, "kitVariantId");
  assertUuid(componentVariantId, "componentVariantId");
  await withTenant(db, tenantId, (tx) =>
    tx.query("DELETE FROM kit_components WHERE kit_variant_id = $1 AND component_variant_id = $2", [
      kitVariantId,
      componentVariantId,
    ]),
  );
}

export interface KitOperationInput {
  kitVariantId: string;
  quantity: string | number;
  /** التجميع: موقع المكونات. التفكيك: موقع الطقم. */
  sourceLocationId: string;
  /** التجميع: موقع الطقم الناتج. التفكيك: موقع المكونات المستعادة. */
  targetLocationId: string;
  reference?: string;
  note?: string;
  idempotencyKey?: string;
  actor?: string;
}

export interface KitOperationResult {
  operationId: string;
  legs: number;
}

async function runOperation(
  db: Database,
  tenantId: string,
  kind: "assembly" | "disassembly",
  input: KitOperationInput,
): Promise<KitOperationResult> {
  assertUuid(input.kitVariantId, "kitVariantId");
  assertUuid(input.sourceLocationId, "sourceLocationId");
  assertUuid(input.targetLocationId, "targetLocationId");
  const qty = normalizeQuantity(input.quantity, "عدد الأطقم");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      "SELECT app.run_kit_operation($1, $2, $3::numeric, $4, $5, $6, $7, $8, $9) AS id",
      [
        kind,
        input.kitVariantId,
        qty,
        input.sourceLocationId,
        input.targetLocationId,
        input.reference ?? null,
        input.note ?? null,
        input.idempotencyKey ?? null,
        input.actor ?? null,
      ],
    );
    const operationId = rows[0]?.id;
    if (!operationId) throw new DomainError("NOT_FOUND", "تعذر تنفيذ العملية");
    const legs = await tx.query<{ n: string }>("SELECT count(*)::text AS n FROM stock_movements WHERE operation_id = $1", [
      operationId,
    ]);
    return { operationId, legs: Number(legs.rows[0]?.n ?? 0) };
  });
}

/** يستهلك المكونات من sourceLocationId وينتج الطقم في targetLocationId — ذرياً. */
export function assembleKit(db: Database, tenantId: string, input: KitOperationInput): Promise<KitOperationResult> {
  return runOperation(db, tenantId, "assembly", input);
}

/** يستهلك الطقم من sourceLocationId ويعيد مكوناته بنسبها إلى targetLocationId — ذرياً. */
export function disassembleKit(db: Database, tenantId: string, input: KitOperationInput): Promise<KitOperationResult> {
  return runOperation(db, tenantId, "disassembly", input);
}
