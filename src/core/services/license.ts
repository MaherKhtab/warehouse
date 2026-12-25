// الاشتراك الشهري وترخيص الأوفلاين: الحالة للمتجر الحالي (تحت RLS)، إصدار الشهادة، وتحكم مالك المنصة.
// الفرض على الخادم في قاعدة البيانات (app.require_active_trial → W0021 للمتجر الموقوف/المنتهي)؛
// الشهادة تحمي العمل دون اتصال فقط، وتُرفض إعادة إصدارها فور الإيقاف.
import { TERMS } from "../edition";
import { certificateExpiry, LICENSE_DAYS, LICENSE_VERSION, type LicensePayload, type SubscriptionStatus } from "../license/certificate";
import { licenseDaysLeft } from "../license/guard";
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";

const toDate = (v: Date | string) => (v instanceof Date ? v : new Date(v));

export interface LicenseState {
  /** الحالة الفعلية: 'expired' تلقائياً بعد license_expires_at حتى لو كانت المخزنة active/trial. */
  status: SubscriptionStatus;
  expiresAt: Date;
  /** يُسمح بالكتابة وبإصدار شهادة جديدة. */
  active: boolean;
  daysLeft: number;
}

export async function getLicenseState(db: Database, tenantId: string, now = Date.now()): Promise<LicenseState | null> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ status: SubscriptionStatus; expires_at: Date | string; active: boolean }>(
      "SELECT status, expires_at, active FROM app.license_state()",
    );
    const r = rows[0];
    if (!r) return null;
    const expiresAt = toDate(r.expires_at);
    return { status: r.status, expiresAt, active: r.active, daysLeft: r.active ? licenseDaysLeft(expiresAt.getTime(), now) : 0 };
  });
}

export type LicenseRefusal = "suspended" | "expired" | "trial_expired";

export type IssueResult =
  | { granted: true; token: string; payload: LicensePayload }
  | { granted: false; reason: LicenseRefusal; message: string };

const REFUSAL_TEXT: Readonly<Record<LicenseRefusal, string>> = {
  suspended: `أُوقف اشتراك هذا ${TERMS.thePlace} من إدارة المنصة. تواصل مع الدعم لإعادة التفعيل.`,
  expired: `انتهى الاشتراك الشهري لهذا ${TERMS.thePlace}. جدّد الاشتراك لمتابعة العمل.`,
  trial_expired: `انتهت الفترة التجريبية لهذا ${TERMS.thePlace}. تواصل مع الدعم لتفعيل الاشتراك.`,
};

/**
 * يصدر شهادة أوفلاين للمستخدم في المتجر الحالي (عضويته مُتحقق منها عبر قاعدة المتجر المربوطة).
 * الصلاحية = أقرب من: الآن + 35 يوماً، license_expires_at، ونهاية التجربة إن كانت مفروضة.
 * المتجر الموقوف أو المنتهي أو منتهي التجربة يُرفض فوراً.
 */
export async function issueLicense(
  db: Database,
  tenantId: string,
  userId: string,
  signer: (payload: LicensePayload) => string,
  now = Date.now(),
): Promise<IssueResult> {
  const row = await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      status: SubscriptionStatus; expires_at: Date | string; active: boolean; trial_expired: boolean | null; trial_enforced: boolean | null;
      plan: string | null; trial_ends_at: Date | string | null;
    }>(
      `SELECT l.status, l.expires_at, l.active, t.expired AS trial_expired, t.enforced AS trial_enforced, t.plan, t.ends_at AS trial_ends_at
         FROM app.license_state() l LEFT JOIN app.trial_state() t ON true`,
    );
    return rows[0];
  });
  if (!row) throw new DomainError("NOT_FOUND", "المتجر غير موجود");
  if (!row.active) {
    const reason: LicenseRefusal = row.status === "suspended" ? "suspended" : "expired";
    return { granted: false, reason, message: REFUSAL_TEXT[reason] };
  }
  if (row.trial_expired) return { granted: false, reason: "trial_expired", message: REFUSAL_TEXT.trial_expired };

  const trialLimit = row.plan === "trial" && row.trial_enforced && row.trial_ends_at ? toDate(row.trial_ends_at).getTime() : null;
  const payload: LicensePayload = {
    v: LICENSE_VERSION,
    tenantId,
    userId,
    status: row.status === "trial" ? "trial" : "active",
    issuedAt: now,
    expiresAt: certificateExpiry(now, [toDate(row.expires_at).getTime(), trialLimit]),
  };
  return { granted: true, token: signer(payload), payload };
}

// ═══════════════ مالك المنصة (اتصال مالك الجداول) ═══════════════

export type SubscriptionAction = "renew" | "suspend";

/**
 * - renew  : تجديد 35 يوماً. المشترك النشط يُمدَّد من موعد انتهائه (لا يخسر أياماً مدفوعة)،
 *            والموقوف/المنتهي يبدأ 35 يوماً من الآن. التجديد اشتراك مدفوع: الخطة pro وينتهي حد التجربة.
 * - suspend: إيقاف فوري — الكتابة تُرفض في قاعدة البيانات، وإعادة إصدار الشهادة تُرفض عند أول اتصال.
 */
export async function adminSubscriptionAction(adminDb: Database, tenantId: string, action: SubscriptionAction): Promise<void> {
  await adminDb.transaction((tx) => subscriptionActionTx(tx, tenantId, action));
}

/** تجديد أو إيقاف داخل معاملة قائمة (غرفة التحكم تسجّل الإجراء معه في سجل الزبون). */
export async function subscriptionActionTx(tx: SqlClient, tenantId: string, action: SubscriptionAction): Promise<void> {
  const sql: Record<SubscriptionAction, string> = {
    renew: `UPDATE tenants
               SET subscription_status = 'active', plan = 'pro', trial_ends_at = NULL,
                   license_expires_at = CASE WHEN subscription_status IN ('active', 'trial') AND license_expires_at > now()
                                             THEN license_expires_at ELSE now() END + make_interval(days => ${LICENSE_DAYS})
             WHERE id = $1`,
    suspend: `UPDATE tenants SET subscription_status = 'suspended' WHERE id = $1`,
  };
  const { rows } = await tx.query(`${sql[action]} RETURNING id`, [tenantId]);
  if (rows.length === 0) throw new DomainError("NOT_FOUND", "المتجر غير موجود");
}

/** يمدّد ترخيص مشترك حتى موعد محدد (لا يقصّره، ولا يعيد تفعيل موقوف). */
export async function extendLicenseTx(tx: SqlClient, tenantId: string, end: Date): Promise<void> {
  const { rows } = await tx.query(
    `UPDATE tenants SET license_expires_at = greatest(license_expires_at, $2::timestamptz)
      WHERE id = $1 AND plan = 'pro' AND subscription_status <> 'suspended' RETURNING id`,
    [tenantId, end.toISOString()],
  );
  if (rows.length === 0) throw new DomainError("VALIDATION", "اشتراك الزبون موقوف؛ جدّده أولاً");
}

/** الحالة الفعلية لعرضها في لوحة المالك (نفس قاعدة app.license_state). */
export function effectiveStatus(stored: SubscriptionStatus, expiresAt: Date, now: number): SubscriptionStatus {
  return (stored === "active" || stored === "trial") && now >= expiresAt.getTime() ? "expired" : stored;
}

export const SUBSCRIPTION_LABELS: Readonly<Record<SubscriptionStatus, string>> = {
  active: "اشتراك نشط",
  trial: "تجريبي",
  suspended: "موقوف",
  expired: "منتهٍ",
};
