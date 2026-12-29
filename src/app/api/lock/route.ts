// هل المتجر النشط مقفل الآن؟ تسأله الصفحات المفتوحة (ExpiryWatch) فلا تبقى معروضة بعد انتهاء المدة.
import { getTrialLock } from "@/server/auth/session";

export async function GET(): Promise<Response> {
  return Response.json({ locked: (await getTrialLock()) !== null }, { headers: { "cache-control": "no-store" } });
}
