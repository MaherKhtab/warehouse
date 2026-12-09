// نقاط Better Auth (/api/auth/*): تسجيل الدخول/الخروج والجلسة. الحماية من CSRF وتحديد المعدل من Better Auth.
import { getAuth } from "@/server/auth";

async function handle(request: Request): Promise<Response> {
  return (await getAuth()).handler(request);
}

export { handle as GET, handle as POST };
