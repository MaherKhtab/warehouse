// تجديد شهادة تطبيق مفعّل: التطبيق يرسل شهادته الحالية، فيعود الموعد الجديد بعد التجديد، أو رفض بعد الإيقاف.
import { verifyAppCertificate } from "@/core/license/app-certificate";
import { refreshApp } from "@/core/services/app-licenses";
import { appRequest, clientOf, grantResponse, refuse } from "@/server/app-api";
import { licensePublicKey } from "@/server/license-signer";

export async function POST(request: Request): Promise<Response> {
  try {
    const r = await appRequest(request);
    if (!r.ok) return r.response;
    const cert = await verifyAppCertificate(r.field("token"), licensePublicKey());
    if (!cert) return refuse(401, "شهادة التفعيل غير صالحة");
    return grantResponse(await refreshApp(r.admin, cert, Date.now(), clientOf(r.field)));
  } catch (error) {
    console.error("app refresh failed", error);
    return refuse(500, "تعذر التحقق الآن. حاول بعد قليل.");
  }
}
