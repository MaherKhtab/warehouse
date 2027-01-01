import { ALHADI } from "@/core/edition";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ENTRY_SOURCE_LABELS, type EntrySource } from "@/core/accounting/types";
import { listInvoices, partyStatement } from "@/core/services/accounting/documents";
import { getParty } from "@/core/services/accounting/parties";
import { today } from "@/core/services/accounting/shared";
import { statementMessage, whatsappLink } from "@/core/accounting/whatsapp";
import { accountingGate } from "@/server/accounting-page";
import { Badge, DataTable, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { getPaper } from "@/core/services/paper";
import { PrintBrand } from "@/components/ui/PrintBrand";
import { PrintPageButton } from "@/components/reports/PrintPageButton";
import { AccountingTabs, Amount, GateNotice, PartyBalance, WhatsAppLink } from "@/components/accounting/shared";

export const metadata: Metadata = { title: "كشف حساب" };

async function StatementContent({ params }: { params: Promise<{ id: string }> }) {
  const gate = await accountingGate();
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const { id } = await params;
  const party = await getParty(ctx.db, ctx.tenant.id, id).catch(() => null);
  if (!party) notFound();
  const [st, open] = await Promise.all([
    partyStatement(ctx.db, ctx.tenant.id, id),
    listInvoices(ctx.db, ctx.tenant.id, { partyId: id, openOnly: true }),
  ]);
  const d = settings.decimals;
  const share = whatsappLink(
    party.phone,
    statementMessage(
      { storeName: ctx.tenant.name, currency: settings.baseCurrency, decimals: d },
      {
        partyName: party.name,
        balance: party.balance,
        asOf: today(settings.timezone),
        lastLines: st.lines.map((l) => ({ date: l.date, text: l.reference ?? ENTRY_SOURCE_LABELS[l.source as EntrySource] ?? "", amount: Number(l.debit) ? l.debit : `-${l.credit}` })),
      },
    ),
  );

  return (
    <div className="space-y-6">
      <PrintBrand paper={ALHADI ? await getPaper(ctx.db, ctx.tenant.id) : null} />
      <div className="no-print">
        <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/parties" />
      </div>
      <Card
        title={`كشف حساب: ${party.name}`}
        icon="members"
        description={<>الرصيد الحالي: <PartyBalance value={party.balance} decimals={d} currency={settings.baseCurrency} /></>}
        action={
          <span className="no-print flex flex-wrap items-center gap-2">
            <WhatsAppLink href={share} label="إرسال الكشف" />
            <PrintPageButton label="طباعة الكشف" />
          </span>
        }
      >
        {st.lines.length === 0 ? (
          <EmptyState icon="history">لا حركات على هذا الحساب.</EmptyState>
        ) : (
          <DataTable head={["التاريخ", "المستند", "البيان", "عليه", "له", "الرصيد"]} label="كشف الحساب">
            {st.lines.map((l, i) => (
              <tr key={`${l.entryId}-${i}`} className={table.row}>
                <td className={`${table.td} ltr-value`}>{l.date}</td>
                <td className={table.td}>
                  {ENTRY_SOURCE_LABELS[l.source as EntrySource] ?? l.source} <span className="ltr-value text-ink-500">{l.reference}</span>
                </td>
                <td className={`${table.td} text-ink-600`}>{l.memo}</td>
                <td className={table.td}>{Number(l.debit) ? <Amount value={l.debit} decimals={d} /> : ""}</td>
                <td className={table.td}>{Number(l.credit) ? <Amount value={l.credit} decimals={d} /> : ""}</td>
                <td className={`${table.td} font-semibold`}>
                  <PartyBalance value={l.balance} decimals={d} />
                </td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>

      <Card title="الفواتير المفتوحة" icon="receipt" className="no-print">
        {open.length === 0 ? (
          <EmptyState icon="receipt">لا فواتير آجلة مفتوحة.</EmptyState>
        ) : (
          <DataTable head={["الرقم", "التاريخ", "الاستحقاق", "المبلغ", "المتبقي"]} label="الفواتير المفتوحة">
            {open.map((i) => (
              <tr key={i.id} className={table.row}>
                <td className={table.td}>
                  <Link href={`/accounting/invoices/${i.id}`} className="ltr-value text-brand-700 hover:underline">
                    {i.displayNumber}
                  </Link>
                </td>
                <td className={`${table.td} ltr-value`}>{i.date}</td>
                <td className={`${table.td} ltr-value`}>
                  {i.dueDate}
                  {i.dueDate && i.dueDate < today(settings.timezone) ? <Badge tone="rose">متأخرة</Badge> : null}
                </td>
                <td className={table.td}>
                  <Amount value={i.total} decimals={d} />
                </td>
                <td className={`${table.td} font-semibold`}>
                  <Amount value={i.openAmount} decimals={d} />
                </td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
    </div>
  );
}

export default function PartyPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="space-y-6">
      <div className="no-print">
        <PageHeader icon="members" title="كشف حساب" />
      </div>
      <Suspense fallback={<Loading variant="table" />}>
        <StatementContent params={params} />
      </Suspense>
    </div>
  );
}
