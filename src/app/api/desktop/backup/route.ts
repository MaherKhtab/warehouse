// تنزيل كل بيانات التطبيق في ملف واحد. لصاحب المحل، في نسخة سطح المكتب وحدها.
// «مركز الهادي»: الملف مشفّر بكلمة مرور يختارها: POST يودعها ويعيد عنوان التنزيل، وGET يسلّم الملف.
import { ALHADI_NAME } from "@/core/alhadi";
import { ALHADI, DESKTOP } from "@/core/edition";
import { getStoreContext } from "@/server/auth/session";
import { BACKUP_PASSWORD_MIN, backupTicket, sealBackup, ticketPassword } from "@/server/backup-seal";
import { desktopDatabase } from "@/server/db";

const isOwner = async () => DESKTOP && (await getStoreContext())?.role === "owner";

export async function GET(request: Request): Promise<Response> {
  if (!(await isOwner())) return new Response(null, { status: 404 });
  const day = new Date().toLocaleDateString("en-CA");
  const headers = (name: string) => ({ "content-type": "application/octet-stream", "content-disposition": `attachment; ${name}`, "cache-control": "no-store" });
  if (!ALHADI) return new Response(await desktopDatabase()!.dump(), { headers: headers(`filename="Kairos-Backup-${day}.kairos"`) });
  const password = ticketPassword(new URL(request.url).searchParams.get("t") ?? "");
  if (password === null) return Response.json({ message: "انتهت صلاحية التنزيل. احفظ النسخة من جديد." }, { status: 400 });
  // وضع المتصفح لا يقبل العربية في filename: الاسم العربي في filename*
  const file = await sealBackup(new Uint8Array(await (await desktopDatabase()!.dump()).arrayBuffer()), password);
  return new Response(new Uint8Array(file), { headers: headers(`filename="AlHadi-Backup-${day}.hadi"; filename*=UTF-8''${encodeURIComponent(`${ALHADI_NAME} ${day}.hadi`)}`) });
}

export async function POST(request: Request): Promise<Response> {
  if (!ALHADI || !(await isOwner())) return new Response(null, { status: 404 });
  const body = (await request.json().catch(() => null)) as { password?: unknown } | null;
  const password = typeof body?.password === "string" ? body.password : "";
  if (password.length < BACKUP_PASSWORD_MIN || password.length > 200) return Response.json({ message: `كلمة المرور ${BACKUP_PASSWORD_MIN} أحرف على الأقل` }, { status: 400 });
  return Response.json({ url: `/api/desktop/backup?t=${backupTicket(password)}` });
}
