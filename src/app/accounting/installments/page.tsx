import { PLAIN } from "@/core/edition";
import { count } from "@/lib/arabic";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { installmentReminder, whatsappLink } from "@/core/accounting/whatsapp";
import { dueInstallments, INSTALLMENT_STATE_LABELS, listInstallmentPlans } from "@/core/services/accounting/installments";
import { today } from "@/core/services/accounting/shared";
import { accountingGate } from "@/server/accounting-page";
import { DataTable, Stat, StatStrip, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { AccountingTabs, Amount, GateNotice, StatusPill, WhatsAppLink } from "@/components/accounting/shared";

export const metadata: Metadata = { title: "الأقساط" };

async function InstallmentsContent() {
  const gate = await accountingGate();
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const now = today(settings.timezone);
  const [due, plans] = await Promise.all([dueInstallments(ctx.db, ctx.tenant.id, now, 14), listInstallmentPlans(ctx.db, ctx.tenant.id, now)]);
  const d = settings.decimals;
  const msg = { storeName: ctx.tenant.name, currency: settings.baseCurrency, decimals: d };
  const overdue = due.filter((x) => x.state === "overdue");
  const sum = (xs: readonly { remaining: string }[]) => xs.reduce((s, x) => s + Number(x.remaining), 0);

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/installments" />
      <StatStrip label="ملخص الأقساط">
        <Stat label="متأخرات" value={<Amount value={sum(overdue)} decimals={d} />} icon="shield" tone={overdue.length ? "rose" : "brand"} hint={count(overdue.length, "installment")} />
        <Stat label="تستحق خلال أسبوعين" value={<Amount value={sum(due.filter((x) => x.state !== "overdue"))} decimals={d} />} icon="history" tone="brand" />
        <Stat label="خطط قائمة" value={plans.length} icon="members" />
        <Stat label="المتبقي على كل الخطط" value={<Amount value={plans.reduce((s, p) => s + Number(p.remaining), 0)} decimals={d} />} icon="receipt" tone="emerald" />
      </StatStrip>

      <Card title="للتحصيل الآن" icon="history" description="المتأخر أولاً ثم الأقرب استحقاقاً. التذكير يفتح واتساب برسالة مهذبة جاهزة.">
        {due.length === 0 ? (
          <EmptyState icon="receipt">لا أقساط متأخرة أو قريبة. يُنشأ الجدول من صفحة فاتورة البيع الآجلة.</EmptyState>
        ) : (
          <DataTable head={["العميل", "الفاتورة", "القسط", "الاستحقاق", "المتبقي", "الحالة", ""]} label="الأقساط المستحقة">
            {due.map((x) => (
              <tr key={`${x.planId}-${x.seq}`} className={table.row}>
                <td className={table.td}>
                  <Link href={`/accounting/parties/${x.partyId}`} className="font-medium hover:underline">
                    {x.partyName}
                  </Link>
                </td>
                <td className={table.td}>
                  <Link href={`/accounting/invoices/${x.invoiceId}`} className="ltr-value text-brand-700 hover:underline">
                    {x.invoiceNumber}
                  </Link>
                </td>
                <td className={`${table.td} ltr-value whitespace-nowrap`}>{x.seq}</td>
                <td className={`${table.td} ltr-value whitespace-nowrap ${x.state === "overdue" ? "font-semibold text-rose-700" : ""}`}>{x.dueDate}</td>
                <td className={table.td}>
                  <Amount value={x.remaining} decimals={d} />
                </td>
                <td className={table.td}>
                  <StatusPill tone={x.state === "overdue" ? "rose" : x.state === "due" ? "amber" : "sky"}>{INSTALLMENT_STATE_LABELS[x.state]}</StatusPill>
                </td>
                <td className={table.td}>
                  <WhatsAppLink
                    size="xs"
                    label="تذكير"
                    href={whatsappLink(
                      x.partyPhone,
                      installmentReminder(msg, { partyName: x.partyName, invoiceNumber: x.invoiceNumber, seq: x.seq, dueDate: x.dueDate, remaining: x.remaining, overdue: x.state === "overdue" }),
                    )}
                  />
                </td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>

      {plans.length > 0 ? (
        <Card title="الخطط القائمة" icon="members">
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {plans.map((p) => {
              const pct = Math.min(100, (Number(p.paid) / Number(p.total)) * 100);
              return (
                <li key={p.id}>
                  <Link href={`/accounting/invoices/${p.invoiceId}`} className="block rounded-2xl bg-canvas p-4 ring-1 ring-ink-900/[0.04] transition hover:ring-brand-500/40">
                    <p className="flex items-center justify-between gap-2 text-sm">
                      <span className="font-semibold text-ink-900">{p.partyName}</span>
                      <span className="ltr-value text-xs text-ink-500">{p.invoiceNumber}</span>
                    </p>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-900/5">
                      <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="mt-2 flex justify-between text-xs text-ink-600">
                      <span>
                        مسدَّد <Amount value={p.paid} decimals={d} />
                      </span>
                      <span>
                        متبقٍ <Amount value={p.remaining} decimals={d} />
                      </span>
                    </p>
                    {p.next ? (
                      <p className="mt-1 text-xs text-ink-500">
                        القسط التالي <span className="ltr-value">{p.next.dueDate}</span>
                        {Number(p.overdueAmount) > 0 ? <span className="ms-2 font-medium text-rose-700">متأخر {Number(p.overdueAmount).toLocaleString("en-US")}</span> : null}
                      </p>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}

export default function InstallmentsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon="history"
        title="الأقساط"
        description={PLAIN ? "من عليه أقساط، ومتى يدفع." : "بيع بالتقسيط بلا دفاتر ورقية: جدول لكل فاتورة، حالة كل قسط لحظة بلحظة، وتذكير العميل بواتساب بضغطة."}
      />
      <Suspense fallback={<Loading variant="stats" />}>
        <InstallmentsContent />
      </Suspense>
    </div>
  );
}
