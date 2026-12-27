import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listParties, listTaxRules } from "@/core/services/accounting/parties";
import { listQuotes, QUOTE_STATUS_LABELS } from "@/core/services/accounting/quotes";
import { posCatalog } from "@/core/services/accounting/pos";
import { listLocations } from "@/core/services/locations";
import { accountingGate } from "@/server/accounting-page";
import { DataTable, table } from "@/components/ui/kit";
import { ListFilter } from "@/components/ui/ListFilter";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { AccountingTabs, Amount, GateNotice, StatusPill } from "@/components/accounting/shared";
import { QUOTE_TONE, QuoteForm } from "@/components/accounting/QuoteForm";

export const metadata: Metadata = { title: "عروض الأسعار" };

async function QuotesContent() {
  const gate = await accountingGate();
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const [quotes, parties, catalog, taxes, locations] = await Promise.all([
    listQuotes(ctx.db, ctx.tenant.id),
    listParties(ctx.db, ctx.tenant.id, { kind: "customer" }),
    posCatalog(ctx.db, ctx.tenant.id, null),
    listTaxRules(ctx.db, ctx.tenant.id),
    listLocations(ctx.db, ctx.tenant.id),
  ]);
  const d = settings.decimals;
  const places = locations.filter((l) => !l.isVirtual && l.kind !== "container" && !l.onHold);

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/quotes" />
      <div className="grid gap-6 xl:grid-cols-[1fr_32rem] [&>*]:min-w-0">
        <Card title="العروض" icon="receipt">
          {quotes.length === 0 ? (
            <EmptyState icon="receipt">لا عروض أسعار بعد. العرض لا يحرّك المخزون ولا الحسابات حتى يتحول إلى فاتورة.</EmptyState>
          ) : (
            <ListFilter label="ابحث في العروض" placeholder="اسم الزبون أو رقم العرض" entries={quotes.map((q) => ({ key: q.id, name: q.customer, codes: [q.displayNumber], extra: [q.date, QUOTE_STATUS_LABELS[q.status]] }))}>
            <DataTable head={["الرقم", "العميل", "التاريخ", "صالح حتى", "الإجمالي", "الحالة"]} label="عروض الأسعار">
              {quotes.map((q) => (
                <tr key={q.id} data-key={q.id} className={table.row}>
                  <td className={table.td}>
                    <Link href={`/accounting/quotes/${q.id}`} className="ltr-value font-medium text-brand-700 hover:underline">
                      {q.displayNumber}
                    </Link>
                  </td>
                  <td className={table.td}>{q.customer}</td>
                  <td className={`${table.td} ltr-value whitespace-nowrap`}>{q.date}</td>
                  <td className={`${table.td} ltr-value whitespace-nowrap`}>{q.validUntil ?? "—"}</td>
                  <td className={table.td}>
                    <Amount value={q.total} decimals={d} />
                  </td>
                  <td className={table.td}>
                    <StatusPill tone={QUOTE_TONE[q.status]}>{QUOTE_STATUS_LABELS[q.status]}</StatusPill>
                  </td>
                </tr>
              ))}
            </DataTable>
            </ListFilter>
          )}
        </Card>
        <Card title="عرض سعر جديد" icon="plus" description="يُحسب بقواعد الفاتورة نفسها (الخصم والضريبة)، فيطابقها حين يتحول." className="xl:sticky xl:top-20 xl:self-start">
          <QuoteForm
            parties={parties.filter((p) => p.isActive)}
            catalog={catalog}
            taxes={taxes.filter((t) => t.isActive && t.scope === "sales")}
            places={places}
            decimals={d}
            currency={settings.baseCurrency}
          />
        </Card>
      </div>
    </div>
  );
}

export default function QuotesPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="receipt" title="عروض الأسعار" description="عرض مرتب يُطبع أو يُرسل بواتساب في ثوانٍ، ويتحول إلى فاتورة بضغطة حين يوافق العميل." />
      <Suspense fallback={<Loading variant="split" />}>
        <QuotesContent />
      </Suspense>
    </div>
  );
}
