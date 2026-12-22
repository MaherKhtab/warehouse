// ميزات المتجر: القراءة تحت RLS للمتجر نفسه، والتغيير لمالك المنصة فقط (اتصال مالك الجداول).
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import { isSubscriptionStatus, type SubscriptionStatus } from "../license/certificate";
import { FEATURE_IDS, OPT_IN_FEATURES, featureLabel, isFeatureId, type FeatureId } from "../features";
import { TERMS, defaultOnInEdition, inEdition } from "../edition";
import { adminEdit, type AdminActor, type EditMode } from "./customization";

/** هل الميزة مفعّلة حسب أسطر tenant_features؟ العادية: ما لم تُقفل صراحةً. المقفلة افتراضياً: ما فُتحت صراحةً. */
export function isFeatureOn(feature: FeatureId, explicit: ReadonlyMap<string, boolean>): boolean {
  return explicit.get(feature) ?? (!OPT_IN_FEATURES.has(feature) || defaultOnInEdition(feature));
}

/** الميزات المفعّلة للمتجر: ميزات الإصدار الجاري المفتوحة (انظر isFeatureOn). */
export async function getEnabledFeatures(db: Database, tenantId: string): Promise<Set<FeatureId>> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ feature: string; enabled: boolean }>("SELECT feature, enabled FROM tenant_features");
    const explicit = new Map(rows.map((r) => [r.feature, r.enabled]));
    return new Set(FEATURE_IDS.filter((f) => inEdition(f) && isFeatureOn(f, explicit)));
  });
}

/** يرفض العملية بخطأ عربي واضح إن كانت الميزة مقفلة لهذا المتجر. */
export function assertFeature(enabled: ReadonlySet<FeatureId>, feature: FeatureId): void {
  if (!enabled.has(feature)) {
    throw new DomainError("FEATURE_DISABLED", `ميزة «${featureLabel(feature)}» غير مفعّلة ل${TERMS.yourPlace}`);
  }
}

// ── لوحة مالك المنصة (اتصال مالك الجداول؛ دور التطبيق لا يملك الكتابة) ──

export interface TenantFeatureRow {
  id: string;
  name: string;
  slug: string;
  plan: string;
  /** نهاية التجربة (null = دائم/غير تجريبي). */
  trialEndsAt: Date | null;
  /** حالة الاشتراك المخزنة وموعد انتهاء الترخيص الشهري (الحالة الفعلية: effectiveStatus). */
  subscriptionStatus: SubscriptionStatus;
  licenseExpiresAt: Date;
  createdAt: Date;
  members: number;
  disabled: FeatureId[];
  /** بريد مالكي المتجر (للتواصل مع العميل). */
  ownerEmails: string[];
  ownerName: string | null;
  variants: number;
  movements: number;
  /** آخر حركة مخزون (null = لم يستخدمه بعد). */
  lastActivityAt: Date | null;
}

const asDate = (v: Date | string) => (v instanceof Date ? v : new Date(v));

export async function adminListTenants(adminDb: Database): Promise<TenantFeatureRow[]> {
  return adminDb.transaction(async (tx) => {
    const { rows } = await tx.query<{
      id: string; name: string; slug: string; plan: string; trial_ends_at: Date | null; subscription_status: string; license_expires_at: Date | string; created_at: Date; members: number; disabled: string[] | null; enabled: string[] | null;
      owner_emails: string[] | null; owner_name: string | null; variants: number; movements: number; last_activity_at: Date | string | null;
    }>(
      `SELECT t.id, t.name, t.slug, t.plan, t.trial_ends_at, t.subscription_status, t.license_expires_at, t.created_at,
              (SELECT count(*)::int FROM memberships m WHERE m.tenant_id = t.id) AS members,
              (SELECT array_agg(f.feature ORDER BY f.feature) FROM tenant_features f WHERE f.tenant_id = t.id AND NOT f.enabled) AS disabled,
              (SELECT array_agg(f.feature) FROM tenant_features f WHERE f.tenant_id = t.id AND f.enabled) AS enabled,
              (SELECT array_agg(u.email ORDER BY m.created_at) FROM memberships m JOIN auth."user" u ON u.id = m.user_id
                WHERE m.tenant_id = t.id AND m.role = 'owner') AS owner_emails,
              (SELECT u.name FROM memberships m JOIN auth."user" u ON u.id = m.user_id
                WHERE m.tenant_id = t.id AND m.role = 'owner' ORDER BY m.created_at LIMIT 1) AS owner_name,
              (SELECT count(*)::int FROM product_variants v WHERE v.tenant_id = t.id) AS variants,
              (SELECT count(*)::int FROM stock_movements s WHERE s.tenant_id = t.id) AS movements,
              (SELECT max(s.recorded_at) FROM stock_movements s WHERE s.tenant_id = t.id) AS last_activity_at
         FROM tenants t
        ORDER BY t.created_at DESC`,
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      plan: r.plan,
      trialEndsAt: r.trial_ends_at ? (r.trial_ends_at instanceof Date ? r.trial_ends_at : new Date(r.trial_ends_at)) : null,
      subscriptionStatus: isSubscriptionStatus(r.subscription_status) ? r.subscription_status : "suspended",
      licenseExpiresAt: asDate(r.license_expires_at),
      createdAt: r.created_at instanceof Date ? r.created_at : new Date(r.created_at),
      members: Number(r.members),
      // المقفلة افتراضياً تظهر مقفلة ما لم تُفتح صراحةً
      disabled: [
        ...(r.disabled ?? []).filter(isFeatureId),
        ...[...OPT_IN_FEATURES].filter((f) => !defaultOnInEdition(f) && !(r.enabled ?? []).includes(f) && !(r.disabled ?? []).includes(f)),
      ],
      ownerEmails: r.owner_emails ?? [],
      ownerName: r.owner_name,
      variants: Number(r.variants),
      movements: Number(r.movements),
      lastActivityAt: r.last_activity_at ? asDate(r.last_activity_at) : null,
    }));
  });
}

/** عدد الحسابات المسجلة (كل عميل سجّل، حتى من لم ينشئ متجراً بعد) ومن سجّل خلال آخر 7 أيام. */
export async function adminCountUsers(adminDb: Database): Promise<{ total: number; lastWeek: number }> {
  return adminDb.transaction(async (tx) => {
    const { rows } = await tx.query<{ total: number; last_week: number }>(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE "createdAt" > now() - interval '7 days')::int AS last_week FROM auth."user"`,
    );
    return { total: Number(rows[0]?.total ?? 0), lastWeek: Number(rows[0]?.last_week ?? 0) };
  });
}

export interface CustomerRow {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
  /** آخر دخول (آخر جلسة أُنشئت أو جُددت). */
  lastSeenAt: Date | null;
  stores: Array<{ name: string; role: string; plan: string }>;
}

/** كل الحسابات المسجلة على المنصة مع متاجرها، الأحدث أولاً. */
export async function adminListCustomers(adminDb: Database, limit = 200): Promise<CustomerRow[]> {
  return adminDb.transaction(async (tx) => {
    const { rows } = await tx.query<{
      id: string; name: string; email: string; created_at: Date | string; last_seen_at: Date | string | null;
      stores: Array<{ name: string; role: string; plan: string }> | null;
    }>(
      `SELECT u.id, u.name, u.email, u."createdAt" AS created_at,
              (SELECT max(s."updatedAt") FROM auth."session" s WHERE s."userId" = u.id) AS last_seen_at,
              (SELECT json_agg(json_build_object('name', t.name, 'role', m.role, 'plan', t.plan) ORDER BY m.created_at)
                 FROM memberships m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = u.id) AS stores
         FROM auth."user" u
        ORDER BY u."createdAt" DESC
        LIMIT $1`,
      [limit],
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      createdAt: asDate(r.created_at),
      lastSeenAt: r.last_seen_at ? asDate(r.last_seen_at) : null,
      stores: r.stores ?? [],
    }));
  });
}

/** يفتح أو يقفل ميزة لمتجر. يُسجَّل في سجل التدقيق تلقائياً (مشغّل). */
export async function adminSetFeature(
  adminDb: Database,
  tenantId: string,
  feature: string,
  enabled: boolean,
  actor?: AdminActor,
  mode: EditMode = "live",
  confirmToken?: string,
): Promise<void> {
  if (!isFeatureId(feature)) throw new DomainError("VALIDATION", "ميزة غير معروفة");
  // يُسجَّل في سجل تغييرات تخصيص المتجر (قبل/بعد) ليمكن التراجع عنه؛ أو يُحفظ في المسودة (mode=auto)
  await adminEdit(adminDb, tenantId, actor, "feature", async (tx) => {
    await tx.query(
      `INSERT INTO tenant_features (tenant_id, feature, enabled) VALUES ($1, $2, $3)
       ON CONFLICT (tenant_id, feature) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now()`,
      [tenantId, feature, enabled],
    );
  }, { mode, confirmToken });
}

/** الميزات المقفلة لمتجر واحد (لوحة تخصيص المتجر). */
export async function adminTenantDisabledFeatures(adminDb: Database, tenantId: string): Promise<FeatureId[]> {
  return adminDb.transaction(async (tx) => {
    const { rows } = await tx.query<{ feature: string }>(
      "SELECT feature FROM tenant_features WHERE tenant_id = $1 AND NOT enabled ORDER BY feature",
      [tenantId],
    );
    return rows.map((r) => r.feature).filter(isFeatureId);
  });
}
