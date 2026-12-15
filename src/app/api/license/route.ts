// إصدار/تجديد شهادة الأوفلاين (35 يوماً) للمستخدم في متجره النشط. يُستدعى من المتصفح عند كل اتصال ناجح.
//   200 { status: "granted", token, publicKey, serverTime }   — شهادة موقّعة (ES256) تُحفظ في IndexedDB
//   403 { status: "revoked", reason, message }                — متجر موقوف/منتهٍ: يلغي المتصفح الترخيص المحلي فوراً
//   401/409                                                    — بلا جلسة أو بلا متجر نشط: لا يُلغى شيء محلياً
// الهوية والمتجر من الجلسة الموثّقة والعضوية في قاعدة البيانات فقط — لا يُقبل أي معرّف من الطلب.
import { issueLicense } from "@/core/services/license";
import { getSession, getStoreContext } from "@/server/auth/session";
import { licensePublicKey, signLicense } from "@/server/license-signer";

const NO_STORE = { "cache-control": "private, no-store" } as const;

export async function POST() {
  const session = await getSession();
  if (!session) return Response.json({ status: "unauthenticated" }, { status: 401, headers: NO_STORE });
  const ctx = await getStoreContext();
  if (!ctx) return Response.json({ status: "no_store" }, { status: 409, headers: NO_STORE });
  try {
    const now = Date.now();
    const result = await issueLicense(ctx.db, ctx.tenant.id, ctx.user.id, (p) => signLicense(p), now);
    if (!result.granted) {
      return Response.json({ status: "revoked", reason: result.reason, message: result.message }, { status: 403, headers: NO_STORE });
    }
    return Response.json(
      { status: "granted", token: result.token, publicKey: licensePublicKey(), serverTime: now },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error("license issue failed", error);
    return Response.json({ status: "error" }, { status: 500, headers: NO_STORE });
  }
}
