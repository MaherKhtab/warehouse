import { PLAIN } from "@/core/edition";
import type { Metadata } from "next";
import { Suspense } from "react";
import { currencyName, currencyUnit } from "@/core/accounting/currency";
import { getAccountingSettings } from "@/core/services/accounting/settings";
import { getUsdPricing, listPriceRows } from "@/core/services/usd-pricing";
import { requireStore } from "@/server/auth/session";
import { hasRole } from "@/core/roles";
import { FxRateForm } from "@/components/pricing/FxRateForm";
import { PriceTable } from "@/components/pricing/PriceTable";
import { Card, EmptyState, Loading, Notice, PageHeader } from "@/components/ui/layout";

export const metadata: Metadata = { title: "سعر الصرف والأسعار" };

const num = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

async function PricingContent() {
  const ctx = await requireStore();
  if (!hasRole(ctx.role, "manager")) return <Notice tone="info" title="للمدير والمالك">تعديل الأسعار وسعر الصرف من صلاحية المدير.</Notice>;
  const [fx, settings, rows] = await Promise.all([
    getUsdPricing(ctx.db, ctx.tenant.id),
    getAccountingSettings(ctx.db, ctx.tenant.id),
    listPriceRows(ctx.db, ctx.tenant.id),
  ]);
  const usdBase = settings.baseCurrency === "USD";
  const currency = currencyName(settings.baseCurrency);
  const when = new Intl.DateTimeFormat("ar-SY-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: settings.timezone });
  return (
    <div className="space-y-6">
      {usdBase ? (
        <Notice tone="info" title="متجرك يبيع بالدولار">عملتك الأساسية هي الدولار، فلا حاجة لسعر صرف في التسعير.</Notice>
      ) : (
        <Card title="سعر صرف الدولار" icon="percent" description="حدّثه عند تغيّر السوق، فتتغير أسعار كل الأصناف المسعَّرة بالدولار مرة واحدة.">
          <FxRateForm key={fx.rate ?? "none"} rate={fx.rate} roundTo={fx.roundTo} currency={currencyUnit(settings.baseCurrency)} full />
          {fx.history.length ? (
            <ul className="flex flex-wrap gap-x-6 gap-y-2 border-t border-ink-900/5 pt-4 text-xs text-ink-500" aria-label="آخر أسعار الصرف">
              {fx.history.map((h) => (
                <li key={h.setAt.toISOString()}>
                  <span className="ltr-value font-semibold text-ink-800">{num.format(h.rate)}</span> · {when.format(h.setAt)}
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      )}
      <Card title="أسعار الأصناف" icon="tag" description="اكتب السعر بالدولار فيتبع سعر الصرف، أو اكتبه بعملتك فيبقى ثابتاً.">
        {rows.length ? (
          <PriceTable rows={rows} fx={fx.rate && !usdBase ? { rate: fx.rate, step: fx.roundTo } : null} currency={currency} />
        ) : (
          <EmptyState icon="tag">لا أصناف بعد. أضف أول صنف من صفحة الأصناف.</EmptyState>
        )}
      </Card>
    </div>
  );
}

export default function PricingPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="percent" title={PLAIN ? "سعر الدولار والأسعار" : "سعر الصرف والأسعار"} description={PLAIN ? undefined : "سعّر أصنافك بالدولار أو بالليرة، وحدّث سعر الصرف من خانة واحدة."} />
      <Suspense fallback={<Loading variant="table" />}>
        <PricingContent />
      </Suspense>
    </div>
  );
}
