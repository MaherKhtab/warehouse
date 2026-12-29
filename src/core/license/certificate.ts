// شهادة ترخيص الأوفلاين: صيغتها والتحقق من توقيعها. وحدة نقية تعمل في المتصفح وNode (WebCrypto فقط).
//
// لماذا ECDSA P-256 + SHA-256 (ES256) لا HMAC-SHA256؟ التحقق من HMAC يتطلب المفتاح السري نفسه،
// ووضعه في المتصفح يسمح لأي مستخدم بتزوير شهادة. هنا يوقّع الخادم بمفتاح خاص لا يغادره، ويتحقق
// المتصفح بالمفتاح العام فقط — فلا يمكن صنع شهادة صالحة على الجهاز.
//
// الصيغة: base64url(JSON الحمولة) + "." + base64url(التوقيع بصيغة IEEE P1363 = r||s).
// التوقيع على نص المقطع الأول كما هو (لا إعادة تسلسل) — فلا التباس في ترتيب المفاتيح.

export const LICENSE_VERSION = 1;
export const LICENSE_DAYS = 35;
export const DAY_MS = 86_400_000;

/** حالات الاشتراك المخزنة في tenants.subscription_status. */
export const SUBSCRIPTION_STATUSES = ["active", "trial", "suspended", "expired"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export function isSubscriptionStatus(v: unknown): v is SubscriptionStatus {
  return typeof v === "string" && (SUBSCRIPTION_STATUSES as readonly string[]).includes(v);
}

export interface LicensePayload {
  v: typeof LICENSE_VERSION;
  tenantId: string;
  userId: string;
  /** حالة الاشتراك وقت الإصدار (شهادة تصدر فقط لاشتراك نشط أو تجريبي). */
  status: "active" | "trial";
  /** وقت الخادم عند الإصدار (ms) — يُستخدم أيضاً لمعايرة ساعة الجهاز. */
  issuedAt: number;
  /** نهاية الصلاحية (ms) = أقرب من (الإصدار + 35 يوماً) و license_expires_at ونهاية التجربة. */
  expiresAt: number;
}

// ── base64url (بلا Buffer: تعمل في المتصفح) ──
export function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4));
    const out = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

const encoder = new TextEncoder();

/** المقطع الأول من الشهادة (ما يُوقَّع). */
export function encodePayload(payload: LicensePayload): string {
  return toBase64Url(encoder.encode(JSON.stringify(payload)));
}

/** قراءة صارمة للحمولة؛ أي حقل ناقص أو بنوع خاطئ = شهادة مرفوضة. */
export function parsePayload(segment: string): LicensePayload | null {
  const bytes = fromBase64Url(segment);
  if (!bytes) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const p = raw as Record<string, unknown>;
  const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (
    p.v !== LICENSE_VERSION ||
    typeof p.tenantId !== "string" ||
    typeof p.userId !== "string" ||
    (p.status !== "active" && p.status !== "trial") ||
    !finite(p.issuedAt) ||
    !finite(p.expiresAt) ||
    p.expiresAt <= p.issuedAt
  ) {
    return null;
  }
  return { v: LICENSE_VERSION, tenantId: p.tenantId, userId: p.userId, status: p.status, issuedAt: p.issuedAt, expiresAt: p.expiresAt };
}

/** يفصل الشهادة إلى (المقطع الموقَّع، التوقيع). */
export function splitToken(token: string): { signed: string; signature: Uint8Array<ArrayBuffer> } | null {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const signature = fromBase64Url(parts[1]);
  return signature && signature.length === 64 ? { signed: parts[0], signature } : null;
}

/**
 * يتحقق من توقيع الشهادة بالمفتاح العام (نقطة P-256 غير مضغوطة، 65 بايت، base64url).
 * يعيد الحمولة إن كان التوقيع صحيحاً، وإلا null. لا يفحص الصلاحية الزمنية (انظر guard.ts).
 */
export async function verifyLicenseToken(token: string, publicKey: string): Promise<LicensePayload | null> {
  const signed = await verifySignedSegment(token, publicKey);
  return signed === null ? null : parsePayload(signed);
}

/** يتحقق من التوقيع وحده ويعيد المقطع الموقَّع، أو null. */
export async function verifySignedSegment(token: string, publicKey: string): Promise<string | null> {
  const parts = splitToken(token);
  const raw = fromBase64Url(publicKey);
  if (!parts || !raw || raw.length !== 65) return null;
  try {
    const key = await crypto.subtle.importKey("raw", raw, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, parts.signature, encoder.encode(parts.signed));
    return ok ? parts.signed : null;
  } catch {
    return null;
  }
}

/** موعد انتهاء الشهادة: 35 يوماً من الإصدار، أو أقرب حدّ من الخادم (انتهاء الترخيص/التجربة). */
export function certificateExpiry(issuedAt: number, limits: readonly (number | null | undefined)[]): number {
  return Math.min(issuedAt + LICENSE_DAYS * DAY_MS, ...limits.filter((l): l is number => typeof l === "number"));
}
