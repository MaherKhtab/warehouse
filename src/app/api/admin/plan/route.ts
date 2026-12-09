// تفعيل/إلغاء باقة Pro لمتجر (لفريق المبيعات بعد الدفع). معطّل تماماً ما لم يُضبط ADMIN_TOKEN (32 حرفاً فأكثر).
// POST {"slug":"my-store","plan":"pro"} مع Authorization: Bearer <ADMIN_TOKEN>
import { timingSafeEqual } from "node:crypto";
import { setTenantPlanBySlug } from "@/core/services/billing";
import { isPlan } from "@/core/plans";
import { getRuntime } from "@/server/db";

function authorized(req: Request): boolean {
  const token = process.env.ADMIN_TOKEN;
  if (!token || token.length < 32) return false;
  const given = Buffer.from(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "");
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(req: Request) {
  if (!authorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { slug?: unknown; plan?: unknown } | null;
  const slug = typeof body?.slug === "string" ? body.slug : "";
  if (!slug || !isPlan(body?.plan)) return Response.json({ error: "slug and plan (trial|pro) required" }, { status: 400 });
  const { admin } = await getRuntime();
  if (!admin) return Response.json({ error: "admin database not configured" }, { status: 503 });
  const found = await setTenantPlanBySlug(admin, slug, body.plan);
  return found ? Response.json({ slug, plan: body.plan }) : Response.json({ error: "store not found" }, { status: 404 });
}
