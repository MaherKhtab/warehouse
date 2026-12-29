// أول تشغيل لتطبيق سطح المكتب: تجربة سبعة أيام بلا بريد، مرة واحدة لكل جهاز. تظهر فوراً في غرفة التحكم.
import { DomainError } from "@/core/db/errors";
import { isAppId } from "@/core/license/app-certificate";
import { whatsappNumber } from "@/core/phone";
import { startAppTrial } from "@/core/services/app-licenses";
import { appRequest, clientOf, grantResponse, isDevice, refuse, tooManyTries } from "@/server/app-api";

export async function POST(request: Request): Promise<Response> {
  try {
    const r = await appRequest(request);
    if (!r.ok) return r.response;
    const app = r.field("app");
    const device = r.field("device");
    const whatsapp = whatsappNumber(r.field("whatsapp"));
    if (!isAppId(app) || !isDevice(device)) return refuse(400, "طلب غير صالح");
    if (!whatsapp) return refuse(400, "اكتب رقم واتساب صحيحاً لنتواصل معك");
    if (tooManyTries(request, "trial")) return refuse(429, "محاولات كثيرة. انتظر ربع ساعة ثم حاول مجدداً.");
    return grantResponse(await startAppTrial(r.admin, { app, device, deviceName: r.field("deviceName"), name: r.field("name"), storeName: r.field("store"), whatsapp, ...clientOf(r.field) }));
  } catch (error) {
    if (error instanceof DomainError && error.code === "VALIDATION") return refuse(400, error.message);
    console.error("app trial failed", error);
    return refuse(500, "تعذر بدء التجربة الآن. حاول بعد قليل.");
  }
}
