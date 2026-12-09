// GET /api/v1/stock[?sku=X] — الرصيد الفعلي والمحجور والمحجوز والمتاح للبيع (ATP) لكل صنف.
import { getAvailability } from "@/core/services/controls";
import { apiContext, apiFailure } from "@/server/api";

export async function GET(req: Request) {
  const ctx = await apiContext(req, { write: false });
  if (ctx instanceof Response) return ctx;
  try {
    const sku = new URL(req.url).searchParams.get("sku");
    const rows = (await getAvailability(ctx.db, ctx.tenantId)).filter((r) => !sku || r.sku === sku);
    return Response.json({ data: rows.map(({ sku: s, name, onHand, held, reserved, atp }) => ({ sku: s, name, onHand, held, reserved, atp })) });
  } catch (e) {
    return apiFailure(e);
  }
}
