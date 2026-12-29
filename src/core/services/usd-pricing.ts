// التسعير بالدولار: أصناف «مربوطة» بسعر دولاري، يُحوَّل لعملة البيع بسعر صرف يحدّثه صاحب المتجر مرة واحدة.
// تحديث السعر يعيد حساب كل الأصناف المربوطة في معاملة واحدة، وكل تغيير سعر يُسجَّل في price_changes (مشغّل 0017)
// بسبب «سعر الصرف …»، وكل سعر صرف يُحفظ في fx_rates للإلحاق فقط. كل شيء تحت RLS للمتجر.
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { convertedPrice, isFxStep, type FxStep, type PriceFx } from "../usd-pricing";
import { currencyUnit } from "../accounting/currency";
import { getAccountingSettings } from "./accounting/settings";

export interface UsdPricingState {
  rate: number | null;
  roundTo: FxStep;
  setAt: Date | null;
  linked: number;
  history: { rate: number; setAt: Date }[];
}

export async function getUsdPricing(db: Database, tenantId: string): Promise<UsdPricingState> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ rate: string; round_to: string; set_at: Date | string }>(
      "SELECT rate::text, round_to::text, set_at FROM fx_rates WHERE currency = 'USD' ORDER BY set_at DESC LIMIT 6",
    );
    const { rows: n } = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM product_variants WHERE price_usd IS NOT NULL AND status = 'active'");
    const last = rows[0];
    const step = last ? Number(last.round_to) : 1;
    return {
      rate: last ? Number(last.rate) : null,
      roundTo: isFxStep(step) ? step : 1,
      setAt: last ? new Date(last.set_at) : null,
      linked: Number(n[0]?.n ?? 0),
      history: rows.map((r) => ({ rate: Number(r.rate), setAt: new Date(r.set_at) })),
    };
  });
}

function assertRate(rate: number): void {
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1e9) throw new DomainError("VALIDATION", "سعر الصرف رقم موجب");
}

/** يحفظ سعر صرف جديداً ويعيد تسعير كل الأصناف المربوطة. يعيد عدد الأسعار التي تغيّرت. */
export async function setUsdRate(db: Database, tenantId: string, input: { rate: number; roundTo: number }): Promise<{ changed: number; linked: number }> {
  assertRate(input.rate);
  if (!isFxStep(input.roundTo)) throw new DomainError("VALIDATION", "خطوة تقريب غير مسموحة");
  const step: FxStep = input.roundTo;
  return withTenant(db, tenantId, async (tx) => {
    await tx.query("INSERT INTO fx_rates (tenant_id, currency, rate, round_to) VALUES ($1, 'USD', $2::numeric, $3::numeric)", [tenantId, String(input.rate), String(step)]);
    await tx.query("SELECT set_config('app.price_reason', $1, true)", [`سعر الصرف ${input.rate} للدولار`]);
    // جملة واحدة لكل الأصناف (نفس قاعدة convertedPrice: أقرب خطوة، ولا يقل عن خطوة متى كان موجباً)
    const { rows } = await tx.query<{ id: string }>(
      `UPDATE product_variants v SET price = x.next, updated_at = now()
         FROM (SELECT p.id, coalesce(p.price, t.base_price) AS old,
                      CASE WHEN p.price_usd > 0 THEN greatest(round(round(p.price_usd * $1::numeric, 2) / $2::numeric) * $2::numeric, $2::numeric) ELSE 0 END AS next
                 FROM product_variants p JOIN product_templates t ON t.tenant_id = p.tenant_id AND t.id = p.template_id
                WHERE p.price_usd IS NOT NULL) x
        WHERE v.id = x.id AND x.next <> x.old RETURNING v.id`,
      [String(input.rate), String(step)],
    );
    const { rows: n } = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM product_variants WHERE price_usd IS NOT NULL");
    return { changed: rows.length, linked: Number(n[0]?.n ?? 0) };
  });
}

const MAX_BATCH = 1000;
function ids(list: readonly string[]): string[] {
  const unique = [...new Set(list)];
  if (unique.length === 0) throw new DomainError("VALIDATION", "حدّد صنفاً واحداً على الأقل");
  if (unique.length > MAX_BATCH) throw new DomainError("VALIDATION", `الحد الأقصى ${MAX_BATCH} صنف في العملية الواحدة`);
  if (!unique.every((id) => /^[0-9a-f-]{36}$/i.test(id))) throw new DomainError("VALIDATION", "معرّف صنف غير صالح");
  return unique;
}

/**
 * يربط الأصناف المحددة بالدولار: سعرها الدولاري = سعرها الحالي ÷ سعر الصرف الحالي (لا يتغير سعر البيع الآن،
 * ويتبع سعر الصرف من بعد). أو بسعر دولاري صريح إن مُرِّر usd (فيُعاد حساب سعر البيع فوراً).
 */
export async function linkUsd(db: Database, tenantId: string, input: { variantIds: readonly string[]; usd?: number }): Promise<{ linked: number }> {
  const list = ids(input.variantIds);
  if (input.usd !== undefined && (!Number.isFinite(input.usd) || input.usd < 0)) throw new DomainError("VALIDATION", "السعر بالدولار رقم موجب");
  return withTenant(db, tenantId, async (tx) => {
    const { rows: fx } = await tx.query<{ rate: string; round_to: string }>("SELECT rate::text, round_to::text FROM fx_rates WHERE currency = 'USD' ORDER BY set_at DESC LIMIT 1");
    const rate = fx[0] ? Number(fx[0].rate) : null;
    if (!rate) throw new DomainError("VALIDATION", "حدّد سعر صرف الدولار أولاً");
    const step = Number(fx[0]!.round_to);
    const { rows } = await tx.query<{ id: string; price: string }>(
      `SELECT v.id, coalesce(v.price, t.base_price)::text AS price
         FROM product_variants v JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE v.id = ANY ($1::uuid[]) FOR UPDATE OF v`,
      [list],
    );
    if (rows.length !== list.length) throw new DomainError("NOT_FOUND", "بعض الأصناف المحددة غير موجودة في هذا المتجر");
    if (input.usd !== undefined) await tx.query("SELECT set_config('app.price_reason', $1, true)", [`تسعير بالدولار ${input.usd}`]);
    for (const r of rows) {
      if (input.usd !== undefined) {
        const next = convertedPrice(input.usd, rate, isFxStep(step) ? step : 1);
        await tx.query("UPDATE product_variants SET price_usd = $2::numeric, price = $3::numeric, updated_at = now() WHERE id = $1", [r.id, String(input.usd), next.toFixed(2)]);
      } else {
        // أربع خانات: القطع الرخيصة (سنتات) لا تفقد قيمتها بالتقريب
        const usd = Math.round((Number(r.price) / rate) * 10_000) / 10_000;
        await tx.query("UPDATE product_variants SET price_usd = $2::numeric, updated_at = now() WHERE id = $1", [r.id, usd.toFixed(4)]);
      }
    }
    return { linked: rows.length };
  });
}

/** يفك ربط الأصناف بالدولار: يبقى سعر البيع الحالي ثابتاً. */
export async function unlinkUsd(db: Database, tenantId: string, input: { variantIds: readonly string[] }): Promise<{ unlinked: number }> {
  const list = ids(input.variantIds);
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>("UPDATE product_variants SET price_usd = NULL, updated_at = now() WHERE id = ANY ($1::uuid[]) AND price_usd IS NOT NULL RETURNING id", [list]);
    return { unlinked: rows.length };
  });
}

/** سعر الصرف الحالي داخل معاملة قائمة (لإنشاء صنف بسعر دولاري). */
export async function currentUsdRate(tx: SqlClient): Promise<{ rate: number; step: FxStep } | null> {
  const { rows } = await tx.query<{ rate: string; round_to: string }>("SELECT rate::text, round_to::text FROM fx_rates WHERE currency = 'USD' ORDER BY set_at DESC LIMIT 1");
  if (!rows[0]) return null;
  const step = Number(rows[0].round_to);
  return { rate: Number(rows[0].rate), step: isFxStep(step) ? step : 1 };
}

/** خانات السعر بالدولار لنماذج الأصناف. null = المتجر يبيع بالدولار أصلاً، فخانة سعر واحدة تكفي. */
export async function getPriceFx(db: Database, tenantId: string): Promise<PriceFx | null> {
  const [fx, settings] = await Promise.all([getUsdPricing(db, tenantId), getAccountingSettings(db, tenantId)]);
  return settings.baseCurrency === "USD" ? null : { rate: fx.rate, step: fx.roundTo, unit: currencyUnit(settings.baseCurrency) };
}

/**
 * سعر البيع من سعر دولاري داخل معاملة قائمة. أول سعر صرف في المتجر يُقبل من النموذج نفسه (firstRate) ويُحفظ؛
 * وبعده لا يغيّره إلا صفحة الأسعار، لأن تغييره يعيد تسعير كل الأصناف.
 */
export async function priceFromUsd(tx: SqlClient, tenantId: string, usd: number, firstRate?: number): Promise<number> {
  if (!Number.isFinite(usd) || usd < 0 || usd > 1e9) throw new DomainError("VALIDATION", "السعر بالدولار رقم موجب", [{ key: "priceUsd", message: "رقم موجب" }]);
  let fx = await currentUsdRate(tx);
  if (!fx) {
    if (firstRate === undefined) throw new DomainError("VALIDATION", "حدّد سعر صرف الدولار أولاً", [{ key: "usdRate", message: "مطلوب" }]);
    assertRate(firstRate);
    await tx.query("INSERT INTO fx_rates (tenant_id, currency, rate, round_to) VALUES ($1, 'USD', $2::numeric, 1)", [tenantId, String(firstRate)]);
    fx = { rate: firstRate, step: 1 };
  }
  return convertedPrice(usd, fx.rate, fx.step);
}

export interface PriceRow {
  variantId: string;
  sku: string;
  name: string;
  /** بعملة البيع. */
  price: number;
  priceUsd: number | null;
}

/** كل الأصناف النشطة بسعريها، لصفحة التسعير. */
export async function listPriceRows(db: Database, tenantId: string): Promise<PriceRow[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; sku: string; name: string; price: string; usd: string | null }>(
      `SELECT v.id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, coalesce(v.price, t.base_price)::text AS price, v.price_usd::text AS usd
         FROM product_variants v JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE v.status = 'active' AND t.status = 'active' ORDER BY name, v.sku`,
    );
    return rows.map((r) => ({ variantId: r.id, sku: r.sku, name: r.name, price: Number(r.price), priceUsd: r.usd === null ? null : Number(r.usd) }));
  });
}

export interface PriceEdit {
  variantId: string;
  /** سعر دولاري يتبع الصرف، أو null لسعر ثابت بعملة البيع (price). */
  usd: number | null;
  price: number | null;
}

/** يحفظ أسعار عدة أصناف معاً: الدولاري يُحوَّل بالسعر الحالي ويتبعه، والثابت يُفك ربطه. كلها أو لا شيء. */
export async function savePrices(db: Database, tenantId: string, edits: readonly PriceEdit[]): Promise<{ saved: number }> {
  const list = ids(edits.map((e) => e.variantId));
  if (list.length !== edits.length) throw new DomainError("VALIDATION", "صنف مكرر في التعديل");
  for (const e of edits) {
    const v = e.usd ?? e.price;
    if (v === null || !Number.isFinite(v) || v < 0 || v > 1e9) throw new DomainError("VALIDATION", "كل سعر رقم موجب أو صفر");
  }
  return withTenant(db, tenantId, async (tx) => {
    const fx = await currentUsdRate(tx);
    if (!fx && edits.some((e) => e.usd !== null)) throw new DomainError("VALIDATION", "حدّد سعر صرف الدولار أولاً");
    await tx.query("SELECT set_config('app.price_reason', 'صفحة التسعير', true)");
    for (const e of edits) {
      const price = e.usd !== null ? convertedPrice(e.usd, fx!.rate, fx!.step) : e.price!;
      const { rows } = await tx.query<{ id: string }>(
        "UPDATE product_variants SET price = $2::numeric, price_usd = $3::numeric, updated_at = now() WHERE id = $1 RETURNING id",
        [e.variantId, String(price), e.usd === null ? null : String(e.usd)],
      );
      if (!rows[0]) throw new DomainError("NOT_FOUND", "بعض الأصناف غير موجودة في هذا المتجر");
    }
    return { saved: edits.length };
  });
}
