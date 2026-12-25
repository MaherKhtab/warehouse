// الفترة التجريبية: الحالة للمتجر الحالي (تحت RLS)، وإدارتها لمالك المنصة (اتصال مالك الجداول).
// الفرض الفعلي في قاعدة البيانات (app.require_active_trial → W0020)؛ هنا العرض والتحكم فقط.
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";

const toDate = (v: Date | string | null) => (v === null ? null : v instanceof Date ? v : new Date(v));

export interface TrialState {
  plan: "trial" | "pro";
  endsAt: Date | null;
  enforced: boolean;
  expired: boolean;
  /** الأيام المتبقية (تقريب لأعلى)؛ null لغير التجريبي. */
  daysLeft: number | null;
}

export function daysLeft(endsAt: Date | null, now = new Date()): number | null {
  if (!endsAt) return null;
  return Math.max(0, Math.ceil((endsAt.getTime() - now.getTime()) / 86_400_000));
}

export async function getTrialState(db: Database, tenantId: string): Promise<TrialState | null> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ plan: "trial" | "pro"; ends_at: Date | null; enforced: boolean; expired: boolean }>(
      "SELECT plan, ends_at, enforced, expired FROM app.trial_state()",
    );
    const r = rows[0];
    if (!r) return null;
    const endsAt = toDate(r.ends_at);
    return { plan: r.plan, endsAt, enforced: r.enforced, expired: r.expired, daysLeft: r.plan === "trial" ? daysLeft(endsAt) : null };
  });
}

// ═══════════════ مالك المنصة ═══════════════

export type TrialAction = "extend" | "end_now" | "make_permanent" | "back_to_trial";

/** إجراءات التجربة لمتجر: تمديد بعدد أيام التجربة، إنهاء فوري، تفعيل دائم (إلغاء الحد)، أو إعادته للتجربة. */
export async function adminTrialAction(adminDb: Database, tenantId: string, action: TrialAction): Promise<void> {
  await adminDb.transaction((tx) => trialActionTx(tx, tenantId, action));
}

/** إجراء التجربة داخل معاملة قائمة (غرفة التحكم تسجّل الإجراء معه في سجل الزبون). */
export async function trialActionTx(tx: SqlClient, tenantId: string, action: TrialAction): Promise<void> {
  const days = `make_interval(days => coalesce((SELECT (value)::text::int FROM platform_settings WHERE key = 'trial_days'), 10))`;
  // تمديد التجربة لا يتجاوزه ترخيص أقصر (license_expires_at يُمدّ إليها على الأقل)، وحالة الاشتراك
  // تتبع الخطة (trial ↔ active) — إلا الموقوف: يبقى موقوفاً حتى «تجديد» صريح من المالك.
  const extended = `greatest(coalesce(trial_ends_at, now()), now()) + ${days}`;
  const sql: Record<TrialAction, string> = {
    extend: `UPDATE tenants SET plan = 'trial', trial_ends_at = ${extended}, license_expires_at = greatest(license_expires_at, ${extended}) WHERE id = $1`,
    end_now: `UPDATE tenants SET plan = 'trial', trial_ends_at = now() WHERE id = $1`,
    make_permanent: `UPDATE tenants SET plan = 'pro', trial_ends_at = NULL,
                       subscription_status = CASE WHEN subscription_status = 'trial' THEN 'active' ELSE subscription_status END WHERE id = $1`,
    back_to_trial: `UPDATE tenants SET plan = 'trial', trial_ends_at = now() + ${days}, license_expires_at = greatest(license_expires_at, now() + ${days}),
                      subscription_status = CASE WHEN subscription_status = 'active' THEN 'trial' ELSE subscription_status END WHERE id = $1`,
  };
  const { rows } = await tx.query(`${sql[action]} RETURNING id`, [tenantId]);
  if (rows.length === 0) throw new DomainError("NOT_FOUND", "المتجر غير موجود");
}

/**
 * يجعل تجربة المتجر تنتهي في موعد محدد. لمتجر في التجربة فقط: المشترك يُمدَّد ترخيصه (extendLicenseTx)
 * حتى لا يعود إلى التجربة بأمر تمديد.
 */
export async function setTrialEndTx(tx: SqlClient, tenantId: string, end: Date): Promise<void> {
  const { rows } = await tx.query(
    `UPDATE tenants SET trial_ends_at = $2::timestamptz, license_expires_at = greatest(license_expires_at, $2::timestamptz)
      WHERE id = $1 AND plan = 'trial' RETURNING id`,
    [tenantId, end.toISOString()],
  );
  if (rows.length === 0) throw new DomainError("VALIDATION", "الزبون ليس في فترة تجربة");
}

export interface TrialSettings {
  days: number;
  enforced: boolean;
}

export async function adminGetTrialSettings(adminDb: Database): Promise<TrialSettings> {
  return adminDb.transaction(async (tx) => {
    const { rows } = await tx.query<{ key: string; value: unknown }>(`SELECT key, value FROM platform_settings WHERE key IN ('trial_days', 'trial_enforced')`);
    const get = (k: string) => rows.find((r) => r.key === k)?.value;
    return { days: Number(get("trial_days") ?? 10), enforced: get("trial_enforced") !== false };
  });
}

export async function adminSetTrialSettings(adminDb: Database, s: Partial<TrialSettings>): Promise<void> {
  if (s.days !== undefined && !(Number.isInteger(s.days) && s.days >= 1 && s.days <= 365)) throw new DomainError("VALIDATION", "مدة التجربة بين 1 و365 يوماً");
  await adminDb.transaction(async (tx) => {
    if (s.days !== undefined) await tx.query(`UPDATE platform_settings SET value = to_jsonb($1::int), updated_at = now() WHERE key = 'trial_days'`, [s.days]);
    if (s.enforced !== undefined) await tx.query(`UPDATE platform_settings SET value = to_jsonb($1::boolean), updated_at = now() WHERE key = 'trial_enforced'`, [s.enforced]);
  });
}
