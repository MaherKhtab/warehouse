// موقّع شهادات الأوفلاين (الخادم فقط). المفتاح الخاص P-256 يُشتق حتمياً من سرّ البيئة،
// فيبقى ثابتاً عبر إعادة التشغيل وتعدد الخوادم دون ملف مفاتيح؛ وتدويره = تغيير السر
// (تُرفض الشهادات القديمة على الأجهزة، فتُجدَّد تلقائياً عند أول اتصال).
//   LICENSE_SIGNING_SECRET (مفضّل)، وإلا BETTER_AUTH_SECRET. في الإنتاج أحدهما إلزامي.
import { createECDH, createHash, createPrivateKey, sign, type KeyObject } from "node:crypto";
import { encodePayload, toBase64Url, type LicensePayload } from "@/core/license/certificate";

interface SigningKey {
  privateKey: KeyObject;
  /** نقطة P-256 غير مضغوطة (65 بايت) بصيغة base64url — تُرسل للمتصفح للتحقق. */
  publicKey: string;
}

const DEV_SECRET = "warehouse-dev-only-license-secret";
const cache = new Map<string, SigningKey>();

function signingSecret(): string {
  const secret = process.env.LICENSE_SIGNING_SECRET || process.env.BETTER_AUTH_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("LICENSE_SIGNING_SECRET (or BETTER_AUTH_SECRET, 16+ chars) is required to sign offline licenses");
  }
  return DEV_SECRET;
}

/** يشتق زوج مفاتيح P-256 من سرّ نصي (فصل مجال بالبادئة، وعدّاد لحالة d ≥ n النادرة جداً). */
export function deriveSigningKey(secret: string): SigningKey {
  const hit = cache.get(secret);
  if (hit) return hit;
  for (let counter = 0; counter < 16; counter++) {
    const d = createHash("sha256").update(`warehouse-offline-license:v1:${counter}\0${secret}`).digest();
    const ecdh = createECDH("prime256v1");
    try {
      ecdh.setPrivateKey(d);
    } catch {
      continue; // مفتاح خارج نطاق المنحنى (احتمال ~2^-32)
    }
    const point = ecdh.getPublicKey(); // 0x04 || x || y
    const privateKey = createPrivateKey({
      format: "jwk",
      key: {
        kty: "EC",
        crv: "P-256",
        d: toBase64Url(d),
        x: toBase64Url(point.subarray(1, 33)),
        y: toBase64Url(point.subarray(33, 65)),
      },
    });
    const key = { privateKey, publicKey: toBase64Url(point) };
    cache.set(secret, key);
    return key;
  }
  throw new Error("could not derive a license signing key");
}

export function licensePublicKey(): string {
  return deriveSigningKey(signingSecret()).publicKey;
}

/** يوقّع الحمولة ويعيد الشهادة المضغوطة "payload.signature". */
export function signLicense(payload: LicensePayload, secret: string = signingSecret()): string {
  return signSegment(encodePayload(payload), secret);
}

/** يوقّع مقطعاً مُرمَّزاً (base64url) بالمفتاح نفسه. */
export function signSegment(signed: string, secret: string = signingSecret()): string {
  const signature = sign("sha256", Buffer.from(signed), { key: deriveSigningKey(secret).privateKey, dsaEncoding: "ieee-p1363" });
  return `${signed}.${toBase64Url(signature)}`;
}
