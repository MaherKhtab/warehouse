import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ENTRY_SOURCE_LABELS } from "@/core/accounting/types";
import { accountLedger } from "@/core/services/accounting/reports";
import { accountingGate } from "@/server/accounting-page";
import { Field } from "@/components/ui/form";
import { DataTable, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { btn, inputClass } from "@/components/ui/styles";
import { PrintPageButton } from "@/components/reports/PrintPageButton";
import { AccountingTabs, Amount, GateNotice } from "@/components/accounting/shared";

export const metadata: Metadata = { title: "دفتر الأستاذ" };

type Search = Promise<Record<string, string | string[] | undefined>>;
const iso = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

async function LedgerContent({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const gate = await accountingGate({ minLevel: "standard" });
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const ledger = await accountLedger(ctx.db, ctx.tenant.id, id, { from: iso(sp.from), to: iso(sp.to) }).catch(() => null);
  if (!ledger) notFound();
  const d = settings.decimals;

  return (
    <div className="space-y-6">
      <div className="no-print space-y-4">
        <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/accounts" />
        <form className="flex flex-wrap items-end gap-3" method="get">
          <Field label="من">
            <input type="date" name="from" defaultValue={ledger.from ?? ""} className={`${inputClass} ltr-value`} />
          </Field>
          <Field label="إلى">
            <input type="date" name="to" defaultValue={ledger.to ?? ""} className={`${inputClass} ltr-value`} />
          </Field>
          <button type="submit" className={btn("secondary")}>عرض</button>
          <PrintPageButton />
        </form>
      </div>
      <Card
        title={`${ledger.account.code} — ${ledger.account.name}`}
        icon="history"
        description={<>رصيد أول الفترة <Amount value={ledger.openingBalance} decimals={d} /> · آخرها <Amount value={ledger.closingBalance} decimals={d} currency={settings.baseCurrency} /></>}
      >
        {ledger.lines.length === 0 ? (
          <EmptyState icon="history">لا حركات في الفترة.</EmptyState>
        ) : (
          <DataTable head={["التاريخ", "القيد", "المصدر", "البيان", "مدين", "دائن", "الرصيد"]} label="دفتر الأستاذ">
            {ledger.lines.map((l, i) => (
              <tr key={`${l.entryId}-${i}`} className={table.row}>
                <td className={`${table.td} ltr-value`}>{l.date}</td>
                <td className={`${table.td} ltr-value`}>{l.number}</td>
                <td className={table.td}>
                  {ENTRY_SOURCE_LABELS[l.source]} <span className="ltr-value text-ink-500">{l.reference}</span>
                </td>
                <td className={`${table.td} text-ink-600`}>{l.memo}</td>
                <td className={table.td}>{Number(l.debit) ? <Amount value={l.debit} decimals={d} /> : ""}</td>
                <td className={table.td}>{Number(l.credit) ? <Amount value={l.credit} decimals={d} /> : ""}</td>
                <td className={`${table.td} font-semibold`}><Amount value={l.balance} decimals={d} tone="auto" /></td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
    </div>
  );
}

export default function LedgerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  return (
    <div className="space-y-6">
      <div className="no-print">
        <PageHeader icon="history" title="دفتر الأستاذ" />
      </div>
      <Suspense fallback={<Loading variant="table" />}>
        <LedgerContent params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
