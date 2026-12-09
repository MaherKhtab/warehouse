// POST /api/v1/orders — طلب بيع من المتجر الإلكتروني/ERP: يحجز الكميات (ATP) ويُنشئ قائمة تجهيز اختيارياً.
// {orderRef, customer?, lines:[{sku, quantity}], pick?: "fefo" | "fifo"}
import { inSingleTransaction } from "@/core/db/tenant-context";
import { getVariantBySku } from "@/core/services/catalog";
import { createReservation } from "@/core/services/controls";
import { createPickList } from "@/core/services/operations";
import { apiContext, apiError, apiFailure, readJson, str } from "@/server/api";

export async function POST(req: Request) {
  const ctx = await apiContext(req, { write: true });
  if (ctx instanceof Response) return ctx;
  try {
    const b = await readJson(req);
    const orderRef = str(b?.orderRef);
    const lines = Array.isArray(b?.lines) ? (b.lines as { sku?: unknown; quantity?: unknown }[]) : [];
    if (!orderRef || lines.length === 0) return apiError(422, "VALIDATION", "orderRef وlines مطلوبة");
    const resolved: { variantId: string; quantity: string }[] = [];
    for (const l of lines) {
      const v = await getVariantBySku(ctx.db, ctx.tenantId, str(l.sku) ?? "");
      if (!v) return apiError(404, "NOT_FOUND", `SKU غير معروف: ${String(l.sku)}`);
      resolved.push({ variantId: v.id, quantity: String(l.quantity ?? "") });
    }
    const policy = b?.pick === "fifo" ? "fifo" : b?.pick === "fefo" ? "fefo" : null;
    // الطلب كله أو لا شيء: الحجوزات وقائمة التجهيز في معاملة واحدة
    const pick = await inSingleTransaction(ctx.db, async (tx) => {
      for (const r of resolved) await createReservation(tx, ctx.tenantId, { variantId: r.variantId, quantity: r.quantity, orderRef, customer: str(b?.customer) });
      return policy ? createPickList(tx, ctx.tenantId, { reference: `API-${orderRef}`, orderRef, policy, lines: resolved }) : null;
    });
    return Response.json({ data: { orderRef, reserved: resolved.length, pickListId: pick?.id ?? null } }, { status: 201 });
  } catch (e) {
    return apiFailure(e);
  }
}
