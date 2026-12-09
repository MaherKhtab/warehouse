// GET /api/v1/shipments?orderRef=X — حالة الشحن ورقم التتبع والكراتين (SSCC) لطلب.
import { listOutboundShipments } from "@/core/services/outbound";
import { apiContext, apiFailure } from "@/server/api";

export async function GET(req: Request) {
  const ctx = await apiContext(req, { write: false });
  if (ctx instanceof Response) return ctx;
  try {
    const orderRef = new URL(req.url).searchParams.get("orderRef") ?? undefined;
    const rows = await listOutboundShipments(ctx.db, ctx.tenantId, { orderRef });
    return Response.json({
      data: rows.map((s) => ({
        reference: s.reference, orderRef: s.orderRef, status: s.status, carrier: s.carrierCode, trackingNumber: s.trackingNumber,
        trackingUrl: s.trackingUrl, packages: s.packages.map((p) => p.sscc), dispatchedAt: s.dispatchedAt,
      })),
    });
  } catch (e) {
    return apiFailure(e);
  }
}
