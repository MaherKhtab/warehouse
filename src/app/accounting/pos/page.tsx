import type { Metadata } from "next";
import { Suspense } from "react";
import { currencyShort, currencyUnit } from "@/core/accounting/currency";
import { listAccounts } from "@/core/services/accounting/accounts";
import { listParties } from "@/core/services/accounting/parties";
import { bestSaleLocation, posCatalog, salesOfDay, type PosItem } from "@/core/services/accounting/pos";
import { today } from "@/core/services/accounting/shared";
import { getPriceFx } from "@/core/services/usd-pricing";
import { latestRates } from "@/core/services/accounting/treasury";
import { listLocations } from "@/core/services/locations";
import { accountingGate } from "@/server/accounting-page";
import { Stat, StatStrip } from "@/components/ui/kit";
import { Loading, Notice, PageHeader } from "@/components/ui/layout";
import { PLAIN } from "@/core/edition";
import { AccountingTabs, Amount, GateNotice } from "@/components/accounting/shared";
import { PosTerminal } from "@/components/accounting/PosTerminal";

export const metadata: Metadata = { title: "نقطة البيع" };

/** ما يُباع الآن يظهر أولاً: المتوفر، وما لم تُدخل كميته. */
const sellable = (i: PosItem) => Number(i.onHand) > 0 || !i.counted;

type Search = Promise<Record<string, string | string[] | undefined>>;

async function PosContent({ searchParams }: { searchParams: Search }) {
  const gate = await accountingGate({ minRole: "staff" });
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const manager = ctx.role === "owner" || ctx.role === "manager";
  if (!manager && !settings.cashierStaff) {
    return (
      <Notice tone="info" title="وضع الكاشير غير مفعّل">
        نقطة البيع للموظفين تعمل حين يفعّل المالك «وضع الكاشير» من إعدادات المحاسبة.
      </Notice>
    );
  }
  const sp = await searchParams;
  const locations = (await listLocations(ctx.db, ctx.tenant.id)).filter((l) => !l.isVirtual && l.kind !== "container" && !l.onHold);
  // موقع البيع: المختار في الرابط، وإلا الموقع الذي يحمل أكثر البضاعة
  const wanted = typeof sp.loc === "string" ? sp.loc : await bestSaleLocation(ctx.db, ctx.tenant.id, locations.map((l) => l.id));
  const defaultLocation = locations.find((l) => l.id === wanted) ?? locations.find((l) => l.parentId === null && l.kind === "warehouse") ?? locations[0];
  const now = today(settings.timezone);
  const [items, parties, accounts, day, rates, fx] = await Promise.all([
    posCatalog(ctx.db, ctx.tenant.id, defaultLocation?.id ?? null),
    listParties(ctx.db, ctx.tenant.id, { kind: "customer" }),
    listAccounts(ctx.db, ctx.tenant.id),
    salesOfDay(ctx.db, ctx.tenant.id, now, manager ? undefined : ctx.user.id),
    latestRates(ctx.db, ctx.tenant.id),
    getPriceFx(ctx.db, ctx.tenant.id),
  ]);
  const d = settings.decimals;
  const cash = accounts.filter((a) => a.cashKind && a.isActive && !a.currency);
  const usd = rates.USD ? Number(rates.USD) : null;

  return (
    <div className="flex flex-col gap-5">
      {manager ? <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/pos" /> : null}
      <div className="max-lg:order-last">
      <StatStrip label={manager ? "مبيعات اليوم" : "مبيعاتي اليوم"}>
        <Stat label="فواتير اليوم" value={day.invoices} icon="receipt" />
        <Stat label="مجموع البيع" value={<Amount value={day.total} decimals={d} />} icon="report" tone="brand" hint={currencyUnit(settings.baseCurrency)} />
        <Stat label="نقداً" value={<Amount value={day.cash} decimals={d} />} icon="receipt" tone="emerald" />
        <Stat label="على الحساب" value={<Amount value={day.credit} decimals={d} />} icon="members" />
      </StatStrip>
      </div>

      {cash.length === 0 ? (
        <Notice tone="warning" title="نقطة البيع تحتاج صندوقاً">أضف صندوقاً بالعملة الأساسية من «الصناديق والعملات» أولاً.</Notice>
      ) : (
        <PosTerminal
          items={[...items].sort((a, b) => Number(sellable(b)) - Number(sellable(a)))}
          customers={parties.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.name, phone: p.phone }))}
          cashAccounts={cash.map((a) => ({ id: a.id, name: a.name }))}
          locations={locations.map((l) => ({ id: l.id, label: locations.filter((x) => x.name === l.name).length > 1 ? `${l.name} (${l.code})` : l.name }))}
          defaultLocationId={defaultLocation?.id ?? ""}
          fx={fx}
          currency={currencyShort(settings.baseCurrency)}
          decimals={d}
          usdRate={usd}
          currencyWord={currencyUnit(settings.baseCurrency)}
          userId={ctx.user.id}
          tenantId={ctx.tenant.id}
          storeName={ctx.tenant.name}
        />
      )}
    </div>
  );
}

export default function PosPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <PageHeader icon="cart" title={PLAIN ? "بيع" : "نقطة البيع"} description={PLAIN ? undefined : "بيع في ثوانٍ: امسح الباركود أو اكتب اسم الصنف وسعره، والفاتورة والمخزون والصندوق يتحدثون معاً."} />
      <Suspense fallback={<Loading variant="split" />}>
        <PosContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
