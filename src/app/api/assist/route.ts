// المساعد: ‏?q=سؤال ← جواب وأشخاص وفواتير؛ وبلا سؤال ← فهرس أصناف المتجر للبحث الفوري في المتصفح.
// مسار GET لا Server Action: طلبات البحث تتلاحق وتُلغى مع كل حرف، ولا يجوز أن تصطف أمام عمليات الحفظ.
// الهوية والمتجر من الجلسة والعضوية فقط. بلا جلسة أو بلا متجر: 401 (لا تحويل لصفحة).
import { assistantItems, assistantQuery } from "@/core/services/assistant";
import { hasRole } from "@/core/services/memberships";
import { getAccountingSettings } from "@/core/services/accounting/settings";
import { today } from "@/core/services/accounting/shared";
import { getUsdPricing } from "@/core/services/usd-pricing";
import { getFeatures, getSession, getStoreContext, getTrialLock } from "@/server/auth/session";

const HEADERS = { "cache-control": "private, no-store" } as const;

export async function GET(request: Request) {
  const ctx = (await getSession()) ? await getStoreContext() : null;
  if (!ctx || (await getTrialLock())) return Response.json({ ok: false }, { status: 401, headers: HEADERS });
  try {
    const q = new URL(request.url).searchParams.get("q");
    const settings = await getAccountingSettings(ctx.db, ctx.tenant.id);
    if (q === null) {
      const [items, fx] = await Promise.all([assistantItems(ctx.db, ctx.tenant.id), getUsdPricing(ctx.db, ctx.tenant.id)]);
      return Response.json({ ok: true, items, usdRate: fx.rate, currency: settings.baseCurrency }, { headers: HEADERS });
    }
    const accounting = (await getFeatures()).has("accounting") && hasRole(ctx.role, "manager");
    const result = await assistantQuery(ctx.db, ctx.tenant.id, q, { accounting, day: today(settings.timezone), currency: settings.baseCurrency });
    // الأصناف عند المتصفح في فهرسه: لا تُعاد مع كل سؤال
    return Response.json({ ok: true, answer: result.answer, parties: result.parties, invoices: result.invoices }, { headers: HEADERS });
  } catch (error) {
    console.error("assist failed", error);
    return Response.json({ ok: false }, { status: 500, headers: HEADERS });
  }
}
