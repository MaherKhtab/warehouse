// شريط سعر الصرف أعلى الأصناف: المدير يحدّثه في مكانه، والموظف يراه فقط.
import { count } from "@/lib/arabic";
import Link from "next/link";
import { currencyUnit } from "@/core/accounting/currency";
import { hasRole } from "@/core/roles";
import { getAccountingSettings } from "@/core/services/accounting/settings";
import { getUsdPricing } from "@/core/services/usd-pricing";
import { requireStore } from "@/server/auth/session";
import { btn } from "@/components/ui/styles";
import { FxRateForm } from "./FxRateForm";

export async function FxRateBar() {
  const ctx = await requireStore();
  const [fx, settings] = await Promise.all([getUsdPricing(ctx.db, ctx.tenant.id), getAccountingSettings(ctx.db, ctx.tenant.id)]);
  if (settings.baseCurrency === "USD") return null; // يبيع بالدولار أصلاً
  const currency = currencyUnit(settings.baseCurrency);
  const manager = hasRole(ctx.role, "manager");
  if (!manager && !fx.rate) return null;
  return (
    <section aria-label="سعر الصرف" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl bg-paper px-5 py-4 shadow-card">
      {manager ? (
        <FxRateForm key={fx.rate ?? "none"} rate={fx.rate} roundTo={fx.roundTo} currency={currency} />
      ) : (
        <p className="text-sm text-ink-900">
          1 دولار = <span className="ltr-value font-bold">{fx.rate}</span> {currency}
        </p>
      )}
      {manager ? (
        <div className="flex flex-wrap items-center gap-3 text-xs text-ink-500">
          <span>{fx.linked ? `مسعَّر بالدولار: ${count(fx.linked, "item")}` : "لا أصناف مسعَّرة بالدولار بعد"}</span>
          <Link href="/catalog/pricing" className={btn("secondary", "sm")}>
            سعّر الأصناف
          </Link>
        </div>
      ) : null}
    </section>
  );
}
