// سياق الطلب الموثّق: المستخدم من جلسة Better Auth (يتحقق منها الخادم من قاعدة البيانات في كل طلب)،
// والمتجر النشط من الجلسة نفسها ثم يُتحقق من العضوية داخل قاعدة البيانات (app.enter_tenant).
// لا يُقبل أي tenantId من مدخلات العميل أو كوكي غير موقّع.
import { getEnabledFeatures, assertFeature } from "@/core/services/features";
import { getTrialState } from "@/core/services/trial";
import { getLicenseState } from "@/core/services/license";
import type { FeatureId } from "@/core/features";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { DESKTOP } from "@/core/edition";
import { DomainError } from "@/core/db/errors";
import { memberDatabase, viewerDatabase } from "@/core/db/tenant-context";
import type { Database } from "@/core/db/types";
import { enterStore, viewStore, hasRole, type MemberRole } from "@/core/services/memberships";
import type { Tenant } from "@/core/services/tenants";
import { getDatabase } from "../db";
import { getAuth, type Auth } from "./index";

export type AuthSession = NonNullable<Awaited<ReturnType<Auth["api"]["getSession"]>>>;
export type AuthUser = AuthSession["user"];

export interface StoreContext {
  user: AuthUser;
  tenant: Tenant;
  role: MemberRole;
  /** قاعدة مربوطة بالعضوية: كل معاملة تتحقق منها في قاعدة البيانات، ولا تقبل متجراً آخر. */
  db: Database;
  /** مالك المنصة يشاهد متجر زبون للقراءة فقط (من غرفة التحكم). */
  viewing: boolean;
}

/** كوكي المشاهدة: معرّف المتجر فقط. لا قيمة له إلا مع جلسة مالك المنصة (يُتحقق منها في كل طلب). */
export const VIEW_COOKIE = "kx_view";

/** الجلسة الحالية أو null (مرة واحدة لكل طلب). */
export const getSession = cache(async (): Promise<AuthSession | null> => {
  const requestHeaders = await headers();
  await connection();
  const auth = await getAuth();
  return auth.api.getSession({ headers: requestHeaders });
});

/** المتجر النشط بعد التحقق من العضوية، أو null. */
export const getStoreContext = cache(async (): Promise<StoreContext | null> => {
  const session = await getSession();
  const viewed = session ? (await cookies()).get(VIEW_COOKIE)?.value : undefined;
  if (session && viewed && (await isPlatformAdmin())) {
    try {
      const db = viewerDatabase(await getDatabase(), viewed);
      const tenant = await viewStore(db, viewed);
      if (tenant) return { user: session.user, tenant, role: "owner", db, viewing: true };
    } catch (error) {
      if (!(error instanceof DomainError && error.code === "VALIDATION")) throw error; // كوكي تالف: كأنه غير موجود
    }
  }
  const tenantId = session?.session.activeTenantId;
  if (!session || !tenantId) return null;
  const base = await getDatabase();
  let membership;
  try {
    membership = await enterStore(base, session.user.id, tenantId);
  } catch (error) {
    if (error instanceof DomainError && error.code === "VALIDATION") return null; // معرّف تالف في الجلسة
    throw error;
  }
  if (!membership) return null; // أُلغيت العضوية: يعود المستخدم لاختيار متجر
  return {
    user: session.user,
    tenant: membership.tenant,
    role: membership.role,
    db: memberDatabase(base, session.user.id, membership.tenant.id),
    viewing: false,
  };
});

export async function requireUser(): Promise<AuthSession> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

/** يشترط مستخدماً موثّقاً ومتجراً نشطاً ودوراً كافياً. */
export async function requireStore(minRole: MemberRole = "staff"): Promise<StoreContext> {
  await requireUser();
  const ctx = await getStoreContext();
  if (!ctx) redirect("/stores");
  // بعد انتهاء المدة لا صفحة ولا عملية، ولو كان الغلاف مفتوحاً في المتصفح من قبل
  if (await getTrialLock()) redirect("/locked");
  if (!hasRole(ctx.role, minRole)) {
    throw new DomainError("FORBIDDEN_ROLE", "صلاحياتك في هذا المتجر لا تسمح بهذه العملية");
  }
  return ctx;
}

/** يضبط المتجر النشط في جلسة الخادم بعد التحقق من العضوية. */
export async function setActiveStore(tenantId: string): Promise<Tenant> {
  const session = await requireUser();
  const membership = await enterStore(await getDatabase(), session.user.id, tenantId);
  if (!membership) throw new DomainError("NOT_A_MEMBER", "لست عضواً في هذا المتجر");
  const auth = await getAuth();
  const ctx = await auth.$context;
  await ctx.internalAdapter.updateSession(session.session.token, { activeTenantId: membership.tenant.id });
  return membership.tenant;
}

// ── ميزات المتجر النشط (مرة واحدة لكل طلب) ──
export const getFeatures = cache(async (): Promise<ReadonlySet<FeatureId>> => {
  const ctx = await getStoreContext();
  if (!ctx) return new Set();
  return getEnabledFeatures(ctx.db, ctx.tenant.id);
});

/** يتطلب متجراً نشطاً ودوراً كافياً وميزة مفعّلة (وإلا خطأ عربي واضح). */
export async function requireFeature(feature: FeatureId, minRole: MemberRole = "staff"): Promise<StoreContext> {
  const ctx = await requireStore(minRole);
  assertFeature(await getFeatures(), feature);
  return ctx;
}

export type StoreLockReason = "trial" | "suspended" | "expired";

/**
 * قفل المتجر النشط → يُغلق الموقع كله للعميل (البيانات محفوظة):
 *   - suspended/expired: أوقف مالك المنصة الاشتراك، أو انتهى الترخيص الشهري دون تجديد.
 *   - trial: متجر تجريبي انتهت مدته (والفرض مفعّل).
 * يعيد اسم المتجر وسبب القفل، أو null. مالك المنصة لا يُقفل عليه أبداً.
 */
export const getTrialLock = cache(async (): Promise<{ tenantName: string; reason: StoreLockReason } | null> => {
  const ctx = await getStoreContext();
  if (!ctx || (await isPlatformAdmin())) return null;
  if (DESKTOP) {
    // على جهاز الزبون: الشهادة والساعة تُفحصان مع كل طلب، لا بما كُتب في القاعدة آخر مرة
    const { desktopState } = await import("../desktop");
    const { verdict } = await desktopState();
    if (!verdict.ok) return { tenantName: ctx.tenant.name, reason: verdict.reason === "expired" ? "expired" : "suspended" };
  }
  const license = await getLicenseState(ctx.db, ctx.tenant.id);
  if (license && !license.active) {
    return { tenantName: ctx.tenant.name, reason: license.status === "suspended" ? "suspended" : "expired" };
  }
  const st = await getTrialState(ctx.db, ctx.tenant.id);
  return st?.expired ? { tenantName: ctx.tenant.name, reason: "trial" } : null;
});

/** مالك المنصة: بريده ضمن PLATFORM_ADMIN_EMAILS (مفصولة بفواصل). يُتحقق منه على الخادم فقط. */
export async function isPlatformAdmin(): Promise<boolean> {
  const session = await getSession();
  return Boolean(session && isPlatformAdminEmail(session.user.email));
}

export function platformAdminEmails(): string[] {
  return (process.env.PLATFORM_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isPlatformAdminEmail(email: string): boolean {
  return platformAdminEmails().includes(email.trim().toLowerCase());
}
