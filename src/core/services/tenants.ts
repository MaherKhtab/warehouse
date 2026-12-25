// خدمات المستأجر (المتجر).
import { DomainError } from "../db/errors";
import { withTenant, withUser, withoutTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { isPlan, type Plan } from "../plans";
import { isSectorId, type SectorId } from "../presets";

export interface Tenant {
  id: string;
  slug: string;
  name: string;
  sectors: SectorId[];
  primarySector: SectorId;
  /** خطة المتجر؛ لا يغيّرها التطبيق (الإدارة/الفوترة فقط). */
  plan: Plan;
}

interface TenantRow {
  id: string;
  slug: string;
  name: string;
  sectors: string[];
  primary_sector: string;
  plan: string;
}

function toTenant(row: TenantRow): Tenant {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    sectors: row.sectors.filter(isSectorId),
    primarySector: isSectorId(row.primary_sector) ? row.primary_sector : "clothes",
    plan: isPlan(row.plan) ? row.plan : "trial",
  };
}

function assertSectors(sectors: readonly string[], primary: string): void {
  if (sectors.length === 0) throw new DomainError("VALIDATION", "يجب تفعيل قطاع واحد على الأقل");
  const unknown = sectors.filter((s) => !isSectorId(s));
  if (unknown.length > 0) throw new DomainError("VALIDATION", `قطاعات غير معروفة: ${unknown.join(", ")}`);
  if (!sectors.includes(primary)) throw new DomainError("VALIDATION", "القطاع الأساسي يجب أن يكون ضمن القطاعات المفعّلة");
}

export interface CreateTenantInput {
  slug: string;
  name: string;
  sectors: readonly SectorId[];
  primarySector?: SectorId;
  /** المستخدم الموثّق الذي يصبح مالك المتجر (membership بدور owner في نفس المعاملة). */
  ownerUserId?: string;
  /** قسم المتجر حين تعمل الأقسام على خدمة واحدة (settings.section)، ليُفصل لاحقاً إلى موقعه. */
  section?: string;
}

async function markSection(tx: SqlClient, id: string, section: string): Promise<{ rowCount: number }> {
  const { rows } = await tx.query("UPDATE tenants SET settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('section', $2::text) WHERE id = $1 RETURNING id", [id, section]);
  return { rowCount: rows.length };
}

/** ينشئ متجراً مع مواقعه الافتراضية (موردون/عملاء/تسويات/عبور)، ومالكه إن مُرّر. */
export async function createTenant(db: Database, input: CreateTenantInput): Promise<Tenant> {
  const primary = input.primarySector ?? input.sectors[0];
  assertSectors(input.sectors, primary ?? "");
  const inContext = <T>(fn: Parameters<typeof withoutTenant<T>>[1]) =>
    input.ownerUserId ? withUser(db, input.ownerUserId, fn) : withoutTenant(db, fn);
  return inContext(async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      "SELECT app.create_tenant($1, $2, $3::text[], $4) AS id",
      [input.slug, input.name, [...input.sectors], primary],
    );
    const id = rows[0]?.id;
    if (!id) throw new DomainError("NOT_FOUND", "تعذر إنشاء المتجر");
    // سياق المستأجر الجديد مضبوط داخل app.create_tenant لهذه المعاملة.
    if (input.section) {
      const { rowCount } = await markSection(tx, id, input.section);
      if (rowCount !== 1) throw new DomainError("NOT_FOUND", "تعذر حفظ قسم المتجر");
    }
    const res = await tx.query<TenantRow>(
      "SELECT id, slug, name, sectors, primary_sector, plan FROM tenants WHERE id = $1",
      [id],
    );
    const row = res.rows[0];
    if (!row) throw new DomainError("NOT_FOUND", "تعذر قراءة المتجر");
    return toTenant(row);
  });
}

export async function getTenant(db: Database, tenantId: string): Promise<Tenant | null> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<TenantRow>("SELECT id, slug, name, sectors, primary_sector, plan FROM tenants");
    return rows[0] ? toTenant(rows[0]) : null;
  });
}

/** تبديل/دمج القطاعات للمتجر — النواة ذاتها، تغيّر الإعداد فقط. */
export async function updateTenantSectors(
  db: Database,
  tenantId: string,
  sectors: readonly SectorId[],
  primarySector: SectorId,
): Promise<Tenant> {
  assertSectors(sectors, primarySector);
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<TenantRow>(
      `UPDATE tenants SET sectors = $1::text[], primary_sector = $2
        WHERE id = $3 RETURNING id, slug, name, sectors, primary_sector, plan`,
      [[...sectors], primarySector, tenantId],
    );
    if (!rows[0]) throw new DomainError("NOT_FOUND", "المتجر غير موجود");
    return toTenant(rows[0]);
  });
}
