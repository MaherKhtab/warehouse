// حارس الترخيص المحلي: قرار «مسموح / مقفل» من الشهادة المحفوظة على الجهاز، دون أي اتصال.
// وحدة نقية (لا IndexedDB ولا React) حتى تُختبر مباشرة؛ التخزين في src/lib/license/license-store.ts.
//
// الفحوص بالترتيب:
//   1) وجود شهادة وعدم إلغائها من الخادم.
//   2) عدم إرجاع الساعة: الوقت المصحَّح لا يقل عن آخر وقت مسجَّل (last_seen) ولا عن وقت الإصدار.
//   3) صحة التوقيع الرقمي، وتطابق الشهادة مع المتجر والمستخدم الحاليين.
//   4) عدم تجاوز موعد الانتهاء (35 يوماً أو أقرب).
//
// «الوقت المصحَّح» = ساعة الجهاز + فرقها عن ساعة الخادم المقيس عند آخر تجديد. فمن يُرجع ساعته
// قبل التجديد لا يكسب مدة إضافية: الشهادة تُقاس بزمن الخادم لا بزمن الجهاز.
import { TERMS } from "../edition";
import { DAY_MS, verifyLicenseToken } from "./certificate";

/** سماحية انحراف الساعة (مزامنة NTP، تعدد التبويبات) قبل اعتباره تلاعباً. */
export const CLOCK_SKEW_MS = 5 * 60_000;

export type LockReason = "missing" | "revoked" | "invalid" | "mismatch" | "expired" | "clock_rollback";

/** ما يُحفظ على الجهاز لكل (مستخدم + متجر). */
export interface StoredLicense {
  scope: string;
  /** الشهادة الموقّعة، أو null بعد إلغائها. */
  token: string | null;
  /** المفتاح العام للتحقق (base64url لنقطة P-256 غير مضغوطة) كما أرسله الخادم مع الشهادة. */
  publicKey: string | null;
  /** ساعة الخادم − ساعة الجهاز عند آخر تجديد (ms). */
  offsetMs: number;
  /** أعلى وقت مصحَّح شوهد على هذا الجهاز (لا ينقص أبداً). */
  lastSeen: number;
  /** آخر تجديد ناجح من الخادم (وقت مصحَّح)، أو null. */
  renewedAt: number | null;
  /** قفل محفوظ لا يُرفع إلا بتجديد ناجح من الخادم (إيقاف، انتهاء، تلاعب بالساعة). */
  lock: { reason: LockReason; message: string; at: number } | null;
}

export type LicenseVerdict =
  | { ok: true; expiresAt: number; daysLeft: number; status: "active" | "trial" }
  | { ok: false; reason: LockReason; message?: string };

/** هوية الجلسة الحالية التي يجب أن تطابقها الشهادة. */
export interface LicenseExpectation {
  tenantId: string;
  userId: string;
}

export function correctedNow(record: Pick<StoredLicense, "offsetMs"> | null, deviceNow: number): number {
  return deviceNow + (record?.offsetMs ?? 0);
}

/** الأيام المتبقية بالتقريب لأعلى (يوم جزئي = يوم). */
export function licenseDaysLeft(expiresAt: number, now: number): number {
  return Math.max(0, Math.ceil((expiresAt - now) / DAY_MS));
}

/**
 * يقيّم الشهادة المحفوظة. يعيد القرار، و`lastSeen` الجديد الذي يجب حفظه
 * (لا يتقدم عند اكتشاف إرجاع الساعة حتى يبقى الدليل محفوظاً).
 */
export async function evaluateLicense(
  record: StoredLicense | null,
  expect: LicenseExpectation,
  deviceNow: number,
): Promise<{ verdict: LicenseVerdict; lastSeen: number }> {
  const lastSeen = record?.lastSeen ?? 0;
  if (!record) return { verdict: { ok: false, reason: "missing" }, lastSeen };
  if (record.lock) return { verdict: { ok: false, reason: record.lock.reason, message: record.lock.message }, lastSeen };
  if (!record.token || !record.publicKey) return { verdict: { ok: false, reason: "missing" }, lastSeen };

  const now = correctedNow(record, deviceNow);
  if (now < lastSeen - CLOCK_SKEW_MS) return { verdict: { ok: false, reason: "clock_rollback" }, lastSeen };

  const payload = await verifyLicenseToken(record.token, record.publicKey);
  if (!payload) return { verdict: { ok: false, reason: "invalid" }, lastSeen };
  if (payload.tenantId !== expect.tenantId || payload.userId !== expect.userId) {
    return { verdict: { ok: false, reason: "mismatch" }, lastSeen };
  }
  if (now < payload.issuedAt - CLOCK_SKEW_MS) return { verdict: { ok: false, reason: "clock_rollback" }, lastSeen };

  const seen = Math.max(lastSeen, now);
  if (now > payload.expiresAt) return { verdict: { ok: false, reason: "expired" }, lastSeen: seen };
  return {
    verdict: { ok: true, expiresAt: payload.expiresAt, daysLeft: licenseDaysLeft(payload.expiresAt, now), status: payload.status },
    lastSeen: seen,
  };
}

/** أقفال تُحفظ حتى تجديد ناجح (لا يكفي تصحيح الساعة أو انتظار الوقت). */
export function isStickyLock(reason: LockReason): boolean {
  return reason === "clock_rollback" || reason === "revoked" || reason === "invalid" || reason === "mismatch";
}

/** ما يعرفه المتصفح لحظة القرار: نتيجة الفحص المحلي، والاتصال، وهل انتهت أول محاولة تجديد. */
export interface LockSituation {
  checked: boolean;
  verdict: LicenseVerdict | null;
  online: boolean;
  /** انتهت أول محاولة تجديد منذ فتح الصفحة (بأي نتيجة). */
  settled: boolean;
}

/**
 * هل تُعرض شاشة القفل الآن؟ الشهادة تخص العمل دون اتصال وحده؛ المتصل يحكمه الخادم في كل طلب:
 *   - جهاز جديد بلا شهادة بعد: القفل فقط إن كان دون اتصال (المتصل فتح الصفحة بجلسة قبلها الخادم).
 *   - شهادة منتهية أو تالفة والجهاز متصل: ننتظر رد التجديد قبل القفل، فلا تومض الشاشة لمشترك سليم.
 */
export function shouldLock(s: LockSituation): boolean {
  if (!s.checked || !s.verdict || s.verdict.ok) return false;
  if (!s.online) return true;
  return s.settled && s.verdict.reason !== "missing";
}

/** عنوان ونص عربي لشاشة القفل. */
export const LOCK_TEXT: Readonly<Record<LockReason, { title: string; body: string }>> = {
  missing: {
    title: "يلزم الاتصال بالإنترنت لتفعيل الترخيص",
    body: "لا يوجد ترخيص عمل دون اتصال على هذا الجهاز بعد. اتصل بالإنترنت مرة واحدة ليُفعَّل تلقائياً لمدة 35 يوماً.",
  },
  revoked: {
    title: `اشتراك ${TERMS.thePlace} موقوف`,
    body: `أوقفت إدارة المنصة اشتراك هذا ${TERMS.thePlace} أو انتهى. جدّد الاشتراك الشهري ثم اتصل بالإنترنت لمتابعة العمل.`,
  },
  invalid: {
    title: "ترخيص غير صالح على هذا الجهاز",
    body: "تعذر التحقق من التوقيع الرقمي لترخيص الجهاز. اتصل بالإنترنت ليُصدَر ترخيص جديد.",
  },
  mismatch: {
    title: "الترخيص لا يخص هذا الحساب",
    body: `الترخيص المحفوظ صادر لمستخدم أو ${TERMS.place} آخر. اتصل بالإنترنت ليُصدَر ترخيص لحسابك.`,
  },
  expired: {
    title: "انتهت مدة العمل دون اتصال (35 يوماً)",
    body: "مضى 35 يوماً دون تجديد الترخيص. اتصل بالإنترنت لتجديد اشتراكك الشهري وسيعود كل شيء فوراً.",
  },
  clock_rollback: {
    title: "تغيّرت ساعة الجهاز إلى الخلف",
    body: "اكتُشف إرجاع تاريخ أو وقت الجهاز. اضبط الساعة على الوقت التلقائي ثم اتصل بالإنترنت لإعادة التحقق من الترخيص.",
  },
};
