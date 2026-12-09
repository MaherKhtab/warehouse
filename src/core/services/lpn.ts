// الطبليات والكراتين (LPN) ووحدات القياس.
// LPN = موقع فيزيائي من نوع container برمز SSCC-18: البضاعة تدخله وتخرج منه بحركات الدفتر كأي موقع،
// ونقل الطبلية كاملة = تغيير موقعها الأب (لا حركات، لأن الأرصدة داخلها لم تتغير) ويُسجَّل في التدقيق.
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import type { Quantity } from "./inventory";
import { nextSscc } from "./outbound";

const num = (v: string | number | null | undefined) => Number(v ?? 0);

export type LpnType = "pallet" | "carton";
const LPN_NAMES: Readonly<Record<LpnType, string>> = { pallet: "طبلية", carton: "كرتونة" };

export async function createLpn(db: Database, tenantId: string, input: { parentLocationId: string; type: LpnType }): Promise<{ id: string; code: string }> {
  return withTenant(db, tenantId, async (tx) => {
    // رقم الامتداد: 1 للطبليات و0 للكراتين (اصطلاح داخلي يميز الحاوية بنظرة)
    const code = await nextSscc(tx, input.type === "pallet" ? 1 : 0);
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO stock_locations (tenant_id, parent_id, code, name, kind) VALUES ($1, $2, $3, $4, 'container') RETURNING id`,
      [tenantId, input.parentLocationId, code, LPN_NAMES[input.type]],
    );
    return { id: (rows[0] as { id: string }).id, code };
  });
}

/** نقل الطبلية كاملة بمسح واحد: يتغير موقعها الأب ومسارها؛ محتواها يبقى في الدفتر كما هو. */
export async function moveLpn(db: Database, tenantId: string, lpnId: string, toLocationId: string): Promise<{ path: string }> {
  return withTenant(db, tenantId, async (tx) => {
    const target = await tx.query<{ kind: string; is_virtual: boolean; on_hold: boolean }>(
      `SELECT kind, is_virtual, on_hold FROM stock_locations WHERE id = $1`,
      [toLocationId],
    );
    const t = target.rows[0];
    if (!t) throw new DomainError("NOT_FOUND", "الموقع الهدف غير موجود");
    if (t.is_virtual || t.kind === "container") throw new DomainError("LOCATION_RULE", "الطبلية تُوضع في موقع فعلي لا في حاوية أخرى");
    const { rows } = await tx.query<{ path: string; on_hold: boolean }>(
      `UPDATE stock_locations SET parent_id = $2 WHERE id = $1 AND kind = 'container' RETURNING path, on_hold`,
      [lpnId, toLocationId],
    );
    if (!rows[0]) throw new DomainError("NOT_FOUND", "الطبلية غير موجودة");
    if (rows[0].on_hold) throw new DomainError("ON_HOLD", "الطبلية محجورة؛ ارفع الحجر قبل نقلها");
    return { path: rows[0].path };
  });
}

export interface Lpn {
  id: string;
  code: string;
  name: string;
  path: string;
  parentPath: string;
  onHold: boolean;
  contents: { sku: string; name: string; lotCode: string | null; expiresOn: string | null; quantity: number }[];
  units: number;
}

export async function listLpns(db: Database, tenantId: string): Promise<Lpn[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; code: string; name: string; path: string; parent_path: string; on_hold: boolean }>(
      `SELECT c.id, c.code, c.name, c.path, p.path AS parent_path, c.on_hold
         FROM stock_locations c JOIN stock_locations p ON p.tenant_id = c.tenant_id AND p.id = c.parent_id
        WHERE c.kind = 'container' ORDER BY c.created_at DESC LIMIT 200`,
    );
    const { rows: items } = await tx.query<{ location_id: string; sku: string; name: string; lot_code: string | null; expires_on: string | null; quantity: string }>(
      `SELECT s.location_id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, s.lot_code, s.expires_on::text AS expires_on, s.quantity::text AS quantity
         FROM stock_items s
         JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id AND l.kind = 'container'
         JOIN product_variants v ON v.tenant_id = s.tenant_id AND v.id = s.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE s.quantity <> 0 ORDER BY v.sku`,
    );
    return rows.map((r) => {
      const contents = items
        .filter((i) => i.location_id === r.id)
        .map((i) => ({ sku: i.sku, name: i.name, lotCode: i.lot_code, expiresOn: i.expires_on, quantity: num(i.quantity) }));
      return { id: r.id, code: r.code, name: r.name, path: r.path, parentPath: r.parent_path, onHold: r.on_hold, contents, units: contents.reduce((n, c) => n + c.quantity, 0) };
    });
  });
}

// ═══════════════ وحدات القياس ═══════════════

export interface VariantUom {
  id: string;
  variantId: string;
  sku: string;
  uom: string;
  label: string;
  factor: number;
  barcode: string | null;
}

export const UOM_PRESETS: readonly { uom: string; label: string }[] = [
  { uom: "inner", label: "علبة" },
  { uom: "case", label: "كرتون" },
  { uom: "pallet", label: "طبلية" },
];

export async function addUom(
  db: Database,
  tenantId: string,
  input: { variantId: string; uom: string; label: string; factor: Quantity; barcode?: string },
): Promise<{ id: string }> {
  if (!(Number(input.factor) > 1)) throw new DomainError("VALIDATION", "معامل التحويل يجب أن يكون أكبر من 1 (الوحدة الأساسية = 1)");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO variant_uoms (tenant_id, variant_id, uom, label, factor, barcode) VALUES ($1, $2, $3, $4, $5::numeric, $6) RETURNING id`,
      [tenantId, input.variantId, input.uom.trim(), input.label.trim(), String(input.factor), input.barcode?.trim() || null],
    );
    return { id: (rows[0] as { id: string }).id };
  });
}

export async function listUoms(db: Database, tenantId: string): Promise<VariantUom[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; variant_id: string; sku: string; uom: string; label: string; factor: string; barcode: string | null }>(
      `SELECT u.id, u.variant_id, v.sku, u.uom, u.label, u.factor::text AS factor, u.barcode
         FROM variant_uoms u JOIN product_variants v ON v.tenant_id = u.tenant_id AND v.id = u.variant_id
        ORDER BY v.sku, u.factor`,
    );
    return rows.map((r) => ({ id: r.id, variantId: r.variant_id, sku: r.sku, uom: r.uom, label: r.label, factor: num(r.factor), barcode: r.barcode }));
  });
}

/** تحويل كمية بوحدة إلى الوحدة الأساسية (التي يسجّلها الدفتر دائماً). */
export function toBaseQuantity(quantity: number, factor: number): number {
  return Math.round(quantity * factor * 10_000) / 10_000;
}

/** تفكيك كمية أساسية إلى أكبر الوحدات (للعرض: «3 كرتون + 4 حبة»). */
export function breakdown(base: number, uoms: readonly { label: string; factor: number }[], baseLabel = "حبة"): string {
  let left = base;
  const parts: string[] = [];
  for (const u of [...uoms].sort((a, b) => b.factor - a.factor)) {
    const n = Math.floor(left / u.factor + 1e-9);
    if (n > 0) {
      parts.push(`${n} ${u.label}`);
      left = Math.round((left - n * u.factor) * 10_000) / 10_000;
    }
  }
  if (left > 0 || parts.length === 0) parts.push(`${left} ${baseLabel}`);
  return parts.join(" + ");
}
