import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { invoiceMessage, whatsappLink } from "@/core/accounting/whatsapp";
import { listAccounts } from "@/core/services/accounting/accounts";
import { getInvoice } from "@/core/services/accounting/documents";
import { listParties } from "@/core/services/accounting/parties";
import { bestSaleLocation, posCatalog, salesOfDay } from "@/core/services/accounting/pos";
import { today } from "@/core/services/accounting/shared";
import { latestRates } from "@/core/services/accounting/treasury";
import { listLocations } from "@/core/services/locations";
import { accountingGate } from "@/server/accounting-page";
import { Stat, StatStrip } from "@/components/ui/kit";
import { Loading, Notice, PageHeader } from "@/components/ui/layout";
import { btn } from "@/components/ui/styles";
import { AccountingTabs, Amount, GateNotice, WhatsAppLink } from "@/components/accounting/shared";
import { PosTerminal } from "@/components/accounting/PosTerminal";

export const metadata: Metadata = { title: "نقطة البيع" };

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
  const lastId = typeof sp.last === "string" ? sp.last : null;
  const locations = (await listLocations(ctx.db, ctx.tenant.id)).filter((l) => !l.isVirtual && l.kind !== "container" && !l.onHold);
  // موقع البيع: المختار في الرابط، وإلا الموقع الذي يحمل أكثر البضاعة
  const wanted = typeof sp.loc === "string" ? sp.loc : await bestSaleLocation(ctx.db, ctx.tenant.id, locations.map((l) => l.id));
  const defaultLocation = locations.find((l) => l.id === wanted) ?? locations.find((l) => l.parentId === null && l.kind === "warehouse") ?? locations[0];
  const now = today(settings.timezone);
  const [items, parties, accounts, day, rates, last] = await Promise.all([
    posCatalog(ctx.db, ctx.tenant.id, defaultLocation?.id ?? null),
    listParties(ctx.db, ctx.tenant.id, { kind: "customer" }),
    listAccounts(ctx.db, ctx.tenant.id),
    salesOfDay(ctx.db, ctx.tenant.id, now, manager ? undefined : ctx.user.id),
    latestRates(ctx.db, ctx.tenant.id),
    lastId ? getInvoice(ctx.db, ctx.tenant.id, lastId).catch(() => null) : null,
  ]);
  const d = settings.decimals;
  const cash = accounts.filter((a) => a.cashKind && a.isActive && !a.currency);
  const usd = rates.USD ? Number(rates.USD) : null;

  return (
    <div className="space-y-5">
      {manager ? <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/pos" /> : null}
      <StatStrip label={manager ? "مبيعات اليوم" : "مبيعاتي اليوم"}>
        <Stat label="فواتير اليوم" value={day.invoices} icon="receipt" />
        <Stat label="مجموع البيع" value={<Amount value={day.total} decimals={d} />} icon="report" tone="brand" hint={settings.baseCurrency} />
        <Stat label="نقداً" value={<Amount value={day.cash} decimals={d} />} icon="receipt" tone="emerald" />
        <Stat label="على الحساب" value={<Amount value={day.credit} decimals={d} />} icon="members" />
      </StatStrip>

      {last ? (
        <div className="pop-in flex flex-wrap items-center gap-3 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-600/20" role="status">
          <span className="font-semibold">
            تم البيع <span className="ltr-value">{last.displayNumber}</span> · <Amount value={last.total} decimals={d} currency={settings.baseCurrency} />
          </span>
          <span className="ms-auto flex flex-wrap gap-2">
            <Link href={`/accounting/invoices/${last.id}`} className={btn("secondary", "xs")}>
              الفاتورة والطباعة
            </Link>
            <WhatsAppLink
              size="xs"
              label="إيصال واتساب"
              href={whatsappLink(
                null,
                invoiceMessage(
                  { storeName: ctx.tenant.name, currency: settings.baseCurrency, decimals: d },
                  { number: last.displayNumber, date: last.date, total: last.total, partyName: last.partyName, lines: last.lines.map((l) => ({ label: l.sku, quantity: l.quantity, total: l.lineTotal })) },
                ),
              )}
            />
          </span>
        </div>
      ) : null}

      {cash.length === 0 || !defaultLocation ? (
        <Notice tone="warning" title="نقطة البيع تحتاج صندوقاً وموقعاً">أضف موقعاً للبضاعة وصندوقاً بالعملة الأساسية أولاً.</Notice>
      ) : (
        <PosTerminal
          key={lastId ?? "new"}
          items={[...items].sort((a, b) => Number(Number(b.onHand) > 0) - Number(Number(a.onHand) > 0))}
          customers={parties.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.name }))}
          cashAccounts={cash.map((a) => ({ id: a.id, name: a.name }))}
          locations={locations.map((l) => ({ id: l.id, label: `${l.path} — ${l.name}` }))}
          defaultLocationId={defaultLocation.id}
          currency={settings.baseCurrency}
          decimals={d}
          usdRate={usd}
        />
      )}
    </div>
  );
}

export default function PosPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <PageHeader icon="cart" title="نقطة البيع" description="بيع في ثوانٍ: امسح الباركود أو اكتب اسم الصنف، والفاتورة والمخزون والصندوق يتحدثون معاً." />
      <Suspense fallback={<Loading variant="split" />}>
        <PosContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
