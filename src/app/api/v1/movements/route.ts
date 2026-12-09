// POST /api/v1/movements — تسجيل حركة (receipt | issue | transfer) بالقيد المزدوج.
// ترويسة Idempotency-Key إلزامية: إعادة الإرسال بنفس المفتاح لا تكرر الأثر (تعيد الحركة الأصلية).
import { recordMovement } from "@/core/services/inventory";
import { listLocations } from "@/core/services/locations";
import { getVariantBySku } from "@/core/services/catalog";
import { withTenant } from "@/core/db/tenant-context";
import { apiContext, apiError, apiFailure, readJson, str } from "@/server/api";

const TYPES = new Set(["receipt", "issue", "transfer"]);

export async function POST(req: Request) {
  const ctx = await apiContext(req, { write: true });
  if (ctx instanceof Response) return ctx;
  try {
    const key = req.headers.get("idempotency-key")?.trim();
    if (!key || key.length > 100) return apiError(400, "IDEMPOTENCY_KEY_REQUIRED", "أرسل ترويسة Idempotency-Key (حتى 100 حرف)");
    const b = await readJson(req);
    const type = str(b?.type);
    if (!b || !type || !TYPES.has(type)) return apiError(422, "VALIDATION", "type: receipt | issue | transfer");
    const variant = await getVariantBySku(ctx.db, ctx.tenantId, str(b.sku) ?? "");
    if (!variant) return apiError(404, "NOT_FOUND", "SKU غير معروف");
    const locations = await listLocations(ctx.db, ctx.tenantId);
    const byCode = (code: string | undefined) => locations.find((l) => l.code === code && !l.isVirtual);
    const virtual = async (kind: "supplier" | "customer") =>
      withTenant(ctx.db, ctx.tenantId, async (tx) => (await tx.query<{ id: string }>("SELECT id FROM stock_locations WHERE kind = $1 LIMIT 1", [kind])).rows[0]?.id);
    const at = byCode(str(b.location));
    const to = byCode(str(b.toLocation));
    let from: string | undefined;
    let dest: string | undefined;
    if (type === "receipt") [from, dest] = [await virtual("supplier"), at?.id];
    else if (type === "issue") [from, dest] = [at?.id, await virtual("customer")];
    else [from, dest] = [at?.id, to?.id];
    if (!from || !dest) return apiError(404, "NOT_FOUND", "رمز الموقع غير معروف (location / toLocation)");
    const result = await recordMovement(ctx.db, ctx.tenantId, {
      type: type as "receipt" | "issue" | "transfer",
      variantId: variant.id,
      fromLocationId: from,
      toLocationId: dest,
      quantity: String(b.quantity ?? ""),
      lotCode: str(b.lot),
      serialNumber: str(b.serial),
      expiresOn: str(b.expiresOn),
      reference: str(b.reference),
      idempotencyKey: `api:${ctx.principal.keyId}:${key}`,
      actor: `api_${ctx.principal.prefix}`,
    });
    return Response.json(
      { data: { id: result.movement.id, duplicate: result.duplicate, balances: result.balances } },
      { status: result.duplicate ? 200 : 201 },
    );
  } catch (e) {
    return apiFailure(e);
  }
}
