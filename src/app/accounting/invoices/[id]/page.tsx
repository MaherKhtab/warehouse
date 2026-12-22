import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { listAccounts } from "@/core/services/accounting/accounts";
import { getInvoice, INVOICE_KIND_LABELS } from "@/core/services/accounting/documents";
import { getEntry } from "@/core/services/accounting/journal";
import { getInvoicePlan } from "@/core/services/accounting/installments";
import { getParty } from "@/core/services/accounting/parties";
import { today } from "@/core/services/accounting/shared";
import { invoiceMessage, whatsappLink } from "@/core/accounting/whatsapp";
import { postReturnAction } from "@/server/actions/accounting";
import { accountingGate, levelAllows } from "@/server/accounting-page";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Code, DataTable, table } from "@/components/ui/kit";
import { Card, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { PrintPageButton } from "@/components/reports/PrintPageButton";
import { AccountingTabs, Amount, GateNotice, WhatsAppLink } from "@/components/accounting/shared";
import { InstallmentsPanel } from "@/components/accounting/InstallmentsPanel";

export const metadata: Metadata = { title: "فاتورة" };

async function InvoiceContent({ params }: { params: Promise<{ id: string }> }) {
  const gate = await accountingGate();
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const { id } = await params;
  const inv = await getInvoice(ctx.db, ctx.tenant.id, id).catch(() => null);
  if (!inv) notFound();
  const d = settings.decimals;
  const showEntry = levelAllows(settings.uiLevel, "standard");
  const now = today(settings.timezone);
  const installable = inv.kind === "sale" && inv.paymentMode === "credit" && inv.partyId;
  const [entry, accounts, party, plan] = await Promise.all([
    showEntry && inv.journalEntryId ? getEntry(ctx.db, ctx.tenant.id, inv.journalEntryId) : null,
    listAccounts(ctx.db, ctx.tenant.id),
    inv.partyId ? getParty(ctx.db, ctx.tenant.id, inv.partyId) : null,
    installable ? getInvoicePlan(ctx.db, ctx.tenant.id, inv.id, now) : null,
  ]);
  const share = whatsappLink(
    party?.phone,
    invoiceMessage(
      { storeName: ctx.tenant.name, currency: settings.baseCurrency, decimals: d },
      {
        number: inv.displayNumber,
        date: inv.date,
        total: inv.total,
        openAmount: inv.paymentMode === "credit" ? inv.openAmount : undefined,
        partyName: inv.partyName,
        lines: inv.lines.map((l) => ({ label: l.sku, quantity: l.quantity, total: l.lineTotal })),
      },
    ),
  );
  const returnable = inv.kind === "sale" || inv.kind === "purchase";
  const cashAccounts = accounts.filter((a) => a.cashKind && a.isActive && !a.currency);

  return (
    <div className="space-y-6">
      <div className="no-print">
        <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/invoices" />
      </div>
      <Card
        title={`${INVOICE_KIND_LABELS[inv.kind]} ${inv.displayNumber}`}
        icon="receipt"
        description={`${inv.partyName ?? "زبون نقدي"} · ${inv.date}${inv.dueDate ? ` · الاستحقاق ${inv.dueDate}` : ""} · ${inv.paymentMode === "cash" ? "نقدي" : "آجل"}`}
        action={
          <span className="no-print flex flex-wrap items-center gap-2">
            {inv.kind === "sale" || inv.kind === "sale_return" ? <WhatsAppLink href={share} label="إرسال للعميل" /> : null}
            <PrintPageButton label="طباعة" />
          </span>
        }
      >
        <DataTable head={["#", "الصنف", "الكمية", "السعر", "الخصم", "الصافي", "الضريبة", "المجموع"]} label="سطور الفاتورة">
          {inv.lines.map((l) => (
            <tr key={l.id} className={table.row}>
              <td className={table.td}>{l.lineNo}</td>
              <td className={table.td}>
                <Code>{l.sku}</Code>
              </td>
              <td className={`${table.td} ltr-value`}>{Number(l.quantity)}</td>
              <td className={table.td}>
                <Amount value={l.unitPrice} decimals={d} />
              </td>
              <td className={table.td}>
                <Amount value={l.discount} decimals={d} />
              </td>
              <td className={table.td}>
                <Amount value={l.netAmount} decimals={d} />
              </td>
              <td className={table.td}>
                <Amount value={l.taxAmount} decimals={d} />
                {Number(l.taxRate) > 0 ? <span className="ms-1 text-xs text-ink-500">({Number(l.taxRate)}%)</span> : null}
              </td>
              <td className={`${table.td} font-semibold`}>
                <Amount value={l.lineTotal} decimals={d} />
              </td>
            </tr>
          ))}
        </DataTable>
        <dl className="ms-auto grid max-w-xs grid-cols-2 gap-x-6 gap-y-1 text-sm">
          <dt className="text-ink-500">الإجمالي</dt>
          <dd className="text-end"><Amount value={inv.grossTotal} decimals={d} /></dd>
          <dt className="text-ink-500">الخصم</dt>
          <dd className="text-end"><Amount value={inv.discountTotal} decimals={d} /></dd>
          <dt className="text-ink-500">الضريبة</dt>
          <dd className="text-end"><Amount value={inv.taxTotal} decimals={d} /></dd>
          <dt className="font-semibold">المستحق</dt>
          <dd className="text-end font-bold"><Amount value={inv.total} decimals={d} currency={settings.baseCurrency} /></dd>
          {inv.paymentMode === "credit" ? (
            <>
              <dt className="text-ink-500">المتبقي</dt>
              <dd className="text-end"><Amount value={inv.openAmount} decimals={d} /></dd>
            </>
          ) : null}
        </dl>
        {inv.originalInvoiceId ? (
          <p className="text-sm">
            مرتجع من <Link href={`/accounting/invoices/${inv.originalInvoiceId}`} className="text-brand-700 hover:underline">الفاتورة الأصلية</Link>
          </p>
        ) : null}
      </Card>

      {installable ? (
        <InstallmentsPanel
          invoiceId={inv.id}
          partyId={inv.partyId!}
          openAmount={inv.openAmount}
          plan={plan}
          today={now}
          decimals={d}
          currency={settings.baseCurrency}
          storeName={ctx.tenant.name}
          cashAccounts={cashAccounts.filter((a) => !a.currency).map((a) => ({ id: a.id, name: a.name }))}
        />
      ) : null}

      {entry ? (
        <Card title={`القيد رقم ${entry.number}`} icon="history" description={entry.memo ?? undefined} className="no-print">
          <DataTable head={["الحساب", "مدين", "دائن"]} label="القيد">
            {entry.lines.map((l) => (
              <tr key={l.lineNo} className={table.row}>
                <td className={table.td}>
                  <Link href={`/accounting/accounts/${l.accountId}`} className="hover:underline">
                    <span className="ltr-value text-ink-500">{l.accountCode}</span> {l.accountName}
                  </Link>
                </td>
                <td className={table.td}>{Number(l.debit) ? <Amount value={l.debit} decimals={d} /> : ""}</td>
                <td className={table.td}>{Number(l.credit) ? <Amount value={l.credit} decimals={d} /> : ""}</td>
              </tr>
            ))}
          </DataTable>
          <p className="text-xs text-ink-500">قيد تكلفة البضاعة يُرحَّل منفصلاً مع كل حركة مخزون.</p>
        </Card>
      ) : null}

      {returnable ? (
        <Card title={inv.kind === "sale" ? "مرتجع بيع من هذه الفاتورة" : "مرتجع شراء من هذه الفاتورة"} icon="history" className="no-print" description="السعر والخصم والضريبة تُؤخذ من الفاتورة بالتناسب، ولا يُرتجع أكثر من المتبقي.">
          <ActionForm action={postReturnAction} submitLabel="ترحيل المرتجع">
            <input type="hidden" name="kind" value={inv.kind === "sale" ? "sale_return" : "purchase_return"} />
            <input type="hidden" name="originalInvoiceId" value={inv.id} />
            <input type="hidden" name="locationId" value={inv.locationId ?? ""} />
            <input type="hidden" name="idempotencyKey" value={`ui:${crypto.randomUUID()}`} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="طريقة التسوية">
                <select name="paymentMode" defaultValue={inv.paymentMode} className={inputClass}>
                  <option value="cash">نقداً من/إلى الصندوق</option>
                  {inv.partyId ? <option value="credit">على حساب الطرف</option> : null}
                </select>
              </Field>
              <Field label="الصندوق أو البنك">
                <select name="cashAccountId" defaultValue={inv.cashAccountId ?? cashAccounts[0]?.id ?? ""} className={inputClass}>
                  {cashAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="space-y-2">
              {inv.lines.map((l) => (
                <div key={l.id} className="grid grid-cols-[1fr_7rem] items-center gap-3">
                  <input type="hidden" name="originalLineId" value={l.id} />
                  <span className="text-sm">
                    <Code>{l.sku}</Code> <span className="text-ink-500">(من {Number(l.quantity)})</span>
                  </span>
                  <input name="quantity" inputMode="decimal" placeholder="0" aria-label={`الكمية المرتجعة ${l.sku}`} className={`${inputClass} ltr-value`} />
                </div>
              ))}
            </div>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}

export default function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="space-y-6">
      <div className="no-print">
        <PageHeader icon="receipt" title="الفاتورة" />
      </div>
      <Suspense fallback={<Loading variant="split" />}>
        <InvoiceContent params={params} />
      </Suspense>
    </div>
  );
}
