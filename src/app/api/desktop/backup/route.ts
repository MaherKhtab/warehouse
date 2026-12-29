// تنزيل كل بيانات التطبيق في ملف واحد. لصاحب المحل، في نسخة سطح المكتب وحدها.
import { DESKTOP } from "@/core/edition";
import { getStoreContext } from "@/server/auth/session";
import { desktopDatabase } from "@/server/db";

export async function GET(): Promise<Response> {
  const ctx = DESKTOP ? await getStoreContext() : null;
  if (ctx?.role !== "owner") return new Response(null, { status: 404 });
  const file = await desktopDatabase()!.dump();
  const day = new Date().toLocaleDateString("en-CA");
  return new Response(file, { headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="Kairos-Backup-${day}.kairos"`, "cache-control": "no-store" } });
}
