// POST /api/v1/webhooks/dispatch — يرسل إشعارات المتجر المعلّقة (لجدولة دورية من خادم المتجر أو cron).
import { dispatchWebhooks } from "@/core/services/integrations";
import { apiContext, apiFailure } from "@/server/api";

export async function POST(req: Request) {
  const ctx = await apiContext(req, { write: true });
  if (ctx instanceof Response) return ctx;
  try {
    return Response.json({ data: await dispatchWebhooks(ctx.db, ctx.tenantId, fetch) });
  } catch (e) {
    return apiFailure(e);
  }
}
