// خدمات المواقع المخزنية الشجرية.
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { resolveForm } from "../customization";
import { applyCustomValuesOnCreate, enforceCoreFields, fieldsOfRecord, loadCustomization } from "./customization";

export type PhysicalLocationKind = "warehouse" | "zone" | "shelf" | "bin" | "container";
export type VirtualLocationKind = "supplier" | "customer" | "adjustment" | "transit" | "production";
export type LocationKind = PhysicalLocationKind | VirtualLocationKind;

export interface StockLocation {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  kind: LocationKind;
  isVirtual: boolean;
  path: string;
  depth: number;
  /** تحت الحجر: لا يُصرف أو يُنقل منه (مفروض في قاعدة البيانات). */
  onHold: boolean;
  holdReason: string | null;
  /** السعة القصوى بالوحدات (null = بلا حد). */
  capacity: string | null;
}

interface LocationRow {
  id: string;
  parent_id: string | null;
  code: string;
  name: string;
  kind: LocationKind;
  is_virtual: boolean;
  path: string;
  depth: number;
  on_hold: boolean;
  hold_reason: string | null;
  capacity: string | null;
}

const COLUMNS = "id, parent_id, code, name, kind, is_virtual, path, depth, on_hold, hold_reason, capacity::text AS capacity";

function toLocation(r: LocationRow): StockLocation {
  return {
    id: r.id,
    parentId: r.parent_id,
    code: r.code,
    name: r.name,
    kind: r.kind,
    isVirtual: r.is_virtual,
    path: r.path,
    depth: r.depth,
    onHold: r.on_hold,
    holdReason: r.hold_reason,
    capacity: r.capacity,
  };
}

export interface CreateLocationInput {
  code: string;
  name: string;
  kind: PhysicalLocationKind;
  parentId?: string;
  /** قيم الخانات المخصصة للمتجر (المفتاح = key الخانة). */
  custom?: Record<string, unknown>;
}

/** المواقع الافتراضية تُنشأ فقط مع المتجر؛ هنا مواقع فيزيائية فقط. */
export async function createLocation(db: Database, tenantId: string, input: CreateLocationInput): Promise<StockLocation> {
  if (!["warehouse", "zone", "shelf", "bin"].includes(input.kind)) {
    throw new DomainError("LOCATION_RULE", "نوع موقع غير مسموح");
  }
  return withTenant(db, tenantId, async (tx) => {
    const c = await loadCustomization(tx, tenantId);
    const core = enforceCoreFields(resolveForm("location", [], c), { parent_id: input.parentId });
    const { rows } = await tx.query<LocationRow>(
      `INSERT INTO stock_locations (tenant_id, parent_id, code, name, kind)
       VALUES ($1, $2, $3, $4, $5) RETURNING ${COLUMNS}`,
      [tenantId, core.parent_id ?? null, input.code, input.name, input.kind],
    );
    const location = toLocation(rows[0] as LocationRow);
    await applyCustomValuesOnCreate(tx, tenantId, "location", location.id, c, input.custom, fieldsOfRecord({ kind: location.kind }));
    return location;
  });
}

export async function listLocations(db: Database, tenantId: string): Promise<StockLocation[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<LocationRow>(`SELECT ${COLUMNS} FROM stock_locations ORDER BY is_virtual, path`);
    return rows.map(toLocation);
  });
}

/** معرّف الموقع الافتراضي من نوعه داخل معاملة قائمة. */
export async function getVirtualLocationId(tx: SqlClient, kind: VirtualLocationKind): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    // ADJUST أولاً: «الإتلاف» (0019) موقع افتراضي من نوع adjustment أيضاً وقد يُنشأ في اللحظة نفسها
    "SELECT id FROM stock_locations WHERE kind = $1 ORDER BY (code = 'ADJUST') DESC, created_at LIMIT 1",
    [kind],
  );
  if (!rows[0]) throw new DomainError("LOCATION_RULE", `الموقع الافتراضي ${kind} غير موجود`);
  return rows[0].id;
}
