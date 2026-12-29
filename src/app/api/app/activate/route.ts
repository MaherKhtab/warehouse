// أول تشغيل لتطبيق سطح المكتب: بريد وكلمة مرور أنشأهما مالك المنصة ← شهادة موقّعة لهذا الجهاز وحده.
import { isAppId } from "@/core/license/app-certificate";
import { activateApp } from "@/core/services/app-licenses";
import { appRequest, clientOf, grantResponse, isDevice, refuse, tooManyTries } from "@/server/app-api";

export async function POST(request: Request): Promise<Response> {
  try {
    const r = await appRequest(request);
    if (!r.ok) return r.response;
    const app = r.field("app");
    const email = r.field("email").trim().toLowerCase();
    const password = r.field("password").trim();
    const device = r.field("device");
    if (!isAppId(app) || !email || !password || password.length > 128 || !isDevice(device)) return refuse(400, "طلب غير صالح");
    if (tooManyTries(request, email)) return refuse(429, "محاولات كثيرة. انتظر ربع ساعة ثم حاول مجدداً.");
    return grantResponse(await activateApp(r.admin, { app, email, password, device, deviceName: r.field("deviceName"), ...clientOf(r.field) }));
  } catch (error) {
    console.error("app activation failed", error);
    return refuse(500, "تعذر التفعيل الآن. حاول بعد قليل.");
  }
}
