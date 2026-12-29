// واجهة تطبيقات سطح المكتب على الخادم: قراءة الطلب، حد المحاولات، وتوقيع الشهادة. تستعملها ‎/api/app/activate و‎/api/app/refresh.
import { DESKTOP } from "@/core/edition";
import { encodeAppCertificate } from "@/core/license/app-certificate";
import { APP_REFUSAL_TEXT, type AppClient, type AppGrant } from "@/core/services/app-licenses";
import type { Database } from "@/core/db/types";
import { getRuntime } from "./db";
import { signSegment } from "./license-signer";

const HEADERS = { "cache-control": "private, no-store" } as const;
const MAX_BODY = 8_000;

/** إصدار التطبيق ونوع جهازه وما وصله. تطبيق أقدم لا يرسلها. */
export const clientOf = (field: (key: string) => string): AppClient => ({ version: field("version"), platform: field("platform"), applied: Number.parseInt(field("applied"), 10) || 0, hardware: field("hardware") });

export const isDevice = (v: string) => /^[a-f0-9]{64}$/.test(v);
export const refuse = (status: number, message: string) => Response.json({ status: "refused", message }, { status, headers: HEADERS });

/** الجسم كحقول نصية، ومعه قاعدة المالك؛ أو رد خطأ جاهز. */
export async function appRequest(request: Request): Promise<{ ok: true; admin: Database; field: (key: string) => string } | { ok: false; response: Response }> {
  if (DESKTOP) return { ok: false, response: new Response(null, { status: 404 }) };
  const body = await request.text();
  let raw: unknown = null;
  try {
    if (body.length <= MAX_BODY) raw = JSON.parse(body);
  } catch {}
  if (typeof raw !== "object" || raw === null) return { ok: false, response: refuse(400, "طلب غير صالح") };
  const { admin } = await getRuntime();
  if (!admin) return { ok: false, response: refuse(503, "خادم التفعيل غير مهيأ بعد. تواصل مع كايروس.") };
  const fields = raw as Record<string, unknown>;
  return { ok: true, admin, field: (key) => (typeof fields[key] === "string" ? fields[key] : "") };
}

export function grantResponse(grant: AppGrant): Response {
  if (!grant.ok) return Response.json({ status: "refused", reason: grant.reason, message: APP_REFUSAL_TEXT[grant.reason] }, { status: 403, headers: HEADERS });
  return Response.json(
    {
      status: "granted",
      token: signSegment(encodeAppCertificate(grant.cert)),
      serverTime: grant.cert.issuedAt,
      support: (process.env.SUPPORT_WHATSAPP ?? "").replace(/\D/g, "") || null,
      // بعد نقل الموقع إلى عنوان جديد: التطبيقات المثبتة تنتقل إليه عند أول تجديد
      // ميزات هذا التطبيق ورسالته من غرفة التحكم
      control: grant.control,
      server: process.env.APP_LICENSE_SERVER?.trim() || null,
    },
    { headers: HEADERS },
  );
}

// محاولات كلمة المرور: 10 كل ربع ساعة لكل (عنوان + بريد). الذاكرة تكفي: عملية واحدة تخدم المسار.
const WINDOW_MS = 15 * 60_000;
const tries = new Map<string, { count: number; until: number }>();
export function tooManyTries(request: Request, email: string, now = Date.now()): boolean {
  for (const [k, t] of tries) if (t.until <= now) tries.delete(k);
  const count = (key: string) => {
    const t = tries.get(key) ?? { count: 0, until: now + WINDOW_MS };
    t.count += 1;
    tries.set(key, t);
    return t.count;
  };
  // العنوان يكتبه المرسل فلا يُعتمد عليه وحده: للبريد نفسه حد عام من كل العناوين
  const here = count(`${request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? ""}|${email}`) > 10;
  return count(`*|${email}`) > (email === "trial" ? 200 : 40) || here;
}
