// POST /api/v1/asn — إشعار شحن مسبق يصبح أمر استلام.
// Content-Type: application/json ({reference, supplier?, expectedOn?, lines:[{sku|barcode, quantity}]})
//             أو application/edi-x12 / text/plain (X12 856)، أو text/csv مع ?reference=...
import { importAsn, parseAsn } from "@/core/services/integrations";
import { apiContext, apiFailure } from "@/server/api";

export async function POST(req: Request) {
  const ctx = await apiContext(req, { write: true });
  if (ctx instanceof Response) return ctx;
  try {
    const url = new URL(req.url);
    const body = await req.text();
    const asn = parseAsn(body.slice(0, 1_000_000), {
      reference: url.searchParams.get("reference") ?? undefined,
      supplier: url.searchParams.get("supplier") ?? undefined,
      expectedOn: url.searchParams.get("expectedOn") ?? undefined,
    });
    const r = await importAsn(ctx.db, ctx.tenantId, asn);
    return Response.json({ data: { receivingOrderId: r.id, reference: asn.reference, lines: r.lines } }, { status: 201 });
  } catch (e) {
    return apiFailure(e);
  }
}
