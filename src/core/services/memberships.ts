// العضوية: ربط المستخدم (من Better Auth) بالمتاجر وأدواره فيها.
// كل القواعد مفروضة في قاعدة البيانات (RLS + app.enter_tenant + دوال المالك)؛
// هذه الطبقة تترجمها فقط وتوفر فحص الصلاحيات المبكر للواجهة.
import { DomainError } from "../db/errors";
import { assertUserId, assertUuid, withTenant, withUser } from "../db/tenant-context";
import type { Database } from "../db/types";
import { inThisSection, storeSection } from "../edition";
import { isPlan } from "../plans";
import { isSectorId, type SectorId } from "../presets";
import type { Tenant } from "./tenants";

export { MEMBER_ROLES, ROLE_LABELS, hasRole, isMemberRole, type MemberRole } from "../roles";
import { isMemberRole, type MemberRole } from "../roles";

interface StoreRow {
  id: string;
  slug: string;
  name: string;
  sectors: string[];
  primary_sector: string;
  plan: string;
  section: string | null;
  role: string;
}

const visible = (r: StoreRow) => inThisSection(storeSection(r.section, r.primary_sector));

export interface Membership {
  tenant: Tenant;
  role: MemberRole;
}

function toMembership(r: StoreRow): Membership {
  const sectors = r.sectors.filter(isSectorId);
  return {
    tenant: {
      id: r.id,
      slug: r.slug,
      name: r.name,
      sectors,
      primarySector: isSectorId(r.primary_sector) ? r.primary_sector : (sectors[0] ?? ("clothes" as SectorId)),
      plan: isPlan(r.plan) ? r.plan : "trial",
    },
    role: isMemberRole(r.role) ? r.role : "staff",
  };
}

const STORE_COLUMNS = "t.id, t.slug, t.name, t.sectors, t.primary_sector, t.plan, t.settings->>'section' AS section, m.role";

/** متاجر المستخدم (RLS: عضوياته فقط). */
export async function listUserStores(db: Database, userId: string): Promise<Membership[]> {
  return withUser(db, userId, async (tx) => {
    const { rows } = await tx.query<StoreRow>(
      `SELECT ${STORE_COLUMNS}
         FROM memberships m JOIN tenants t ON t.id = m.tenant_id
        WHERE m.user_id = app.current_user_id()
        ORDER BY t.name`,
    );
    return rows.filter(visible).map(toMembership);
  });
}

/**
 * يتحقق من العضوية داخل قاعدة البيانات (app.enter_tenant) ويعيد المتجر والدور،
 * أو null إن لم يكن المستخدم عضواً (أو أُلغيت عضويته).
 */
export async function enterStore(db: Database, userId: string, tenantId: string): Promise<Membership | null> {
  assertUserId(userId);
  assertUuid(tenantId, "tenantId");
  try {
    return await withUser(db, userId, async (tx) => {
      await tx.query("SELECT app.enter_tenant($1::uuid, $2)", [tenantId, userId]);
      const { rows } = await tx.query<StoreRow>(
        `SELECT ${STORE_COLUMNS}
           FROM tenants t JOIN memberships m ON m.tenant_id = t.id AND m.user_id = app.current_user_id()
          WHERE t.id = app.current_tenant_id()`,
      );
      return rows[0] && visible(rows[0]) ? toMembership(rows[0]) : null;
    });
  } catch (error) {
    if (error instanceof DomainError && error.code === "NOT_A_MEMBER") return null;
    throw error;
  }
}

/** المتجر كما يراه مالك المنصة على قاعدة مشاهدة (viewerDatabase): بلا عضوية، وبرؤية المالك. null = لا متجر بهذا المعرّف. */
export async function viewStore(viewer: Database, tenantId: string): Promise<Tenant | null> {
  return withTenant(viewer, tenantId, async (tx) => {
    const { rows } = await tx.query<StoreRow>("SELECT id, slug, name, sectors, primary_sector, plan, settings->>'section' AS section, 'owner' AS role FROM tenants WHERE id = app.current_tenant_id()");
    return rows[0] && visible(rows[0]) ? toMembership(rows[0]).tenant : null;
  });
}

export interface Member {
  userId: string;
  name: string;
  email: string;
  role: MemberRole;
  joinedAt: Date;
}

/** أعضاء المتجر الحالي مع الاسم والبريد (عبر دالة آمنة؛ دور التطبيق لا يقرأ مخطط auth). */
export async function listMembers(db: Database, tenantId: string): Promise<Member[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      user_id: string;
      name: string;
      email: string;
      role: string;
      created_at: Date | string;
    }>("SELECT user_id, name, email, role, created_at FROM app.member_directory()");
    return rows.map((r) => ({
      userId: r.user_id,
      name: r.name,
      email: r.email,
      role: isMemberRole(r.role) ? r.role : "staff",
      joinedAt: r.created_at instanceof Date ? r.created_at : new Date(r.created_at),
    }));
  });
}

/** يضيف مستخدماً مسجلاً مسبقاً بالبريد (للمالك فقط — مفروض في قاعدة البيانات). */
export async function addMemberByEmail(db: Database, tenantId: string, email: string, role: MemberRole): Promise<string> {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new DomainError("VALIDATION", "البريد الإلكتروني غير صالح");
  if (!isMemberRole(role)) throw new DomainError("VALIDATION", "الدور غير صالح");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>("SELECT app.add_member_by_email($1, $2) AS id", [normalized, role]);
    const id = rows[0]?.id;
    if (!id) throw new DomainError("USER_NOT_FOUND", "المستخدم غير موجود");
    return id;
  });
}

export async function updateMemberRole(db: Database, tenantId: string, userId: string, role: MemberRole): Promise<void> {
  assertUserId(userId);
  if (!isMemberRole(role)) throw new DomainError("VALIDATION", "الدور غير صالح");
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query("UPDATE memberships SET role = $1 WHERE user_id = $2 RETURNING user_id", [role, userId]);
    // RLS: غير المالك لا يرى صفوفاً قابلة للتعديل
    if (rows.length === 0) throw new DomainError("FORBIDDEN_ROLE", "تعديل الأدوار للمالك فقط");
  });
}

export async function removeMember(db: Database, tenantId: string, userId: string): Promise<void> {
  assertUserId(userId);
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query("DELETE FROM memberships WHERE user_id = $1 RETURNING user_id", [userId]);
    if (rows.length === 0) throw new DomainError("FORBIDDEN_ROLE", "إزالة الأعضاء للمالك فقط");
  });
}
