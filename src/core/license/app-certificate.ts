// شهادة تطبيق سطح المكتب: يوقّعها خادم كايروس عند التفعيل والتجديد، ويتحقق منها الجهاز بلا إنترنت.
// التوقيع نفسه (ES256) المستعمل في شهادة المتصفح، بحمولة مختلفة لا تُقبل إحداهما مكان الأخرى.
import { ALHADI_NAME } from "../alhadi";
import type { AppControl } from "./app-control";
import { fromBase64Url, toBase64Url, verifySignedSegment } from "./certificate";

export const APP_IDS = ["warehouse", "accounting", "alhadi"] as const;
export type AppId = (typeof APP_IDS)[number];
export const APP_NAMES: Readonly<Record<AppId, string>> = { warehouse: "تطبيق المستودع", accounting: "تطبيق كايروس للمحاسبة", alhadi: ALHADI_NAME };
/** مدة النسخة المجانية، من أول تفعيل. */
export const APP_TRIAL_DAYS = 7;
/** فرق مسموح بين ساعة الجهاز وساعة الخادم، وبين تشغيلين. */
export const APP_CLOCK_SKEW_MS = 10 * 60_000;

export function isAppId(v: unknown): v is AppId {
  return typeof v === "string" && (APP_IDS as readonly string[]).includes(v);
}

export interface AppCertificate {
  kind: "app";
  license: string;
  app: AppId;
  device: string;
  /** فارغ في التجربة: لم ينشئ له مالك المنصة دخولاً بعد. */
  email: string;
  name: string;
  store: string;
  plan: "trial" | "pro";
  /** فتح له مالك المنصة قوالب المهن. غيابه = مخفية (وهو حال كل شهادة سابقة). */
  templates?: true;
  issuedAt: number;
  expiresAt: number;
}

export function encodeAppCertificate(c: AppCertificate): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(c)));
}

export async function verifyAppCertificate(token: string, publicKey: string): Promise<AppCertificate | null> {
  const signed = await verifySignedSegment(token, publicKey);
  const bytes = signed === null ? null : fromBase64Url(signed);
  if (!bytes) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const c = raw as Record<string, unknown>;
  const texts = [c.license, c.device, c.name, c.store].every((v) => typeof v === "string" && v !== "") && typeof c.email === "string";
  const times = [c.issuedAt, c.expiresAt].every((v) => typeof v === "number" && Number.isFinite(v));
  if (c.kind !== "app" || !isAppId(c.app) || (c.plan !== "trial" && c.plan !== "pro") || !texts || !times) return null;
  return raw as AppCertificate;
}

/** نسخة دائمة: موعدها هذا التاريخ. */
export const FOREVER = Date.UTC(9999, 11, 31);
export const isForever = (expiresAt: number) => expiresAt >= Date.UTC(9000, 0, 1);

/** ما يُحفظ على جهاز الزبون. */
export interface AppLicenseRecord {
  token: string;
  /** أعلى وقت شوهد على هذا الجهاز؛ لا ينقص إلا بعد تحقق من الخادم. */
  lastSeen: number;
  /** رسالة الخادم حين يوقف النسخة، أو null. */
  revoked: string | null;
  /** واتساب الدعم كما أرسله الخادم. */
  support: string | null;
  /** عنوان الخادم إن انتقل عن العنوان المبني في التطبيق. */
  server: string | null;
  /** ميزات هذا التطبيق ورسالته من غرفة التحكم، كما وصلت آخر مرة. */
  control?: AppControl | null;
}

export type AppLockReason = "missing" | "revoked" | "invalid" | "device" | "clock" | "expired";
export type AppVerdict = { ok: true; cert: AppCertificate } | { ok: false; reason: AppLockReason; cert: AppCertificate | null };

/** القرار بلا اتصال: توقيع خادم كايروس (بمفتاحه المبني في التطبيق، لا بمفتاح محفوظ مع الشهادة)، لهذا التطبيق وهذا الجهاز، والساعة لم ترجع، والمدة لم تنته. */
export async function evaluateAppLicense(record: AppLicenseRecord | null, expect: { app: string; device: string; publicKey: string }, now: number): Promise<AppVerdict> {
  if (!record) return { ok: false, reason: "missing", cert: null };
  const cert = await verifyAppCertificate(record.token, expect.publicKey);
  if (!cert || cert.app !== expect.app) return { ok: false, reason: "invalid", cert: null };
  if (cert.device !== expect.device) return { ok: false, reason: "device", cert };
  if (record.revoked !== null) return { ok: false, reason: "revoked", cert };
  if (now < Math.max(record.lastSeen, cert.issuedAt) - APP_CLOCK_SKEW_MS) return { ok: false, reason: "clock", cert };
  if (now >= cert.expiresAt) return { ok: false, reason: "expired", cert };
  return { ok: true, cert };
}

export const APP_LOCK_TEXT: Readonly<Record<AppLockReason, { title: string; body: string }>> = {
  missing: { title: "النسخة غير مفعّلة", body: "أدخل البريد وكلمة المرور اللذين أرسلتهما لك كايروس." },
  revoked: { title: "أُوقفت هذه النسخة", body: "تواصل مع كايروس لإعادة تفعيلها. بياناتك محفوظة على هذا الجهاز." },
  invalid: { title: "ملف التفعيل تالف", body: "فعّل النسخة من جديد بكلمة المرور التي أرسلتها لك كايروس. بياناتك محفوظة على هذا الجهاز." },
  device: { title: "التفعيل يخص جهازاً آخر", body: "كل نسخة تعمل على جهاز واحد. اطلب من كايروس كلمة مرور جديدة لهذا الجهاز، وبياناتك باقية كما هي." },
  clock: { title: "ساعة الجهاز رجعت إلى الوراء", body: "اضبط التاريخ والوقت، ثم اتصل بالإنترنت واضغط «تحقق الآن»." },
  expired: { title: "انتهت مدة النسخة", body: "بياناتك محفوظة على هذا الجهاز وتعود كما هي فور التجديد. بعد أن تجدد مع كايروس، اتصل بالإنترنت واضغط «تحقق الآن»." },
};
/** انتهت التجربة: لا يفتحها إلا بريد وكلمة مرور من كايروس. */
export const TRIAL_OVER_TEXT = { title: "انتهت تجربتك المجانية", body: "كل ما سجلته محفوظ على هذا الجهاز. تواصل مع كايروس لتفتح لك النسخة ببريد وكلمة مرور، ثم أدخلهما هنا وتكمل من حيث توقفت." };
