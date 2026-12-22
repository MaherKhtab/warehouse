import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { quoteMessage, whatsappLink } from "@/core/accounting/whatsapp";
import { listAccounts } from "@/core/services/accounting/accounts";
import { listParties, listTaxRules } from "@/core/services/accounting/parties";
import { getQuote, QUOTE_STATUS_LABELS } from "@/core/services/accounting/quotes";
import { listStockableVariants } from "@/core/services/catalog";
import { listLocations } from "@/core/services/locations";
import { convertQuoteAction, setQuoteStatusAction } from "@/server/actions/accounting";
import { accountingGate } from "@/server/accounting-page";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Code, DataTable, table } from "@/components/ui/kit";
import { Card, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { PrintPageButton } from "@/components/reports/PrintPageButton";
import { AccountingTabs, Amount, GateNotice, StatusPill, WhatsAppLink } from "@/components/accounting/shared";
import { QUOTE_TONE, QuoteForm } from "@/components/accounting/QuoteForm";

export const metadata: Metadata = { title: "عرض سعر" };

async function QuoteContent({ params }: { params: Promise<{ id: string }> }) {
  const gate = await accountingGate();
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const { id } = await params;
  const q = await getQuote(ctx.db, ctx.tenant.id, id).catch(() => null);
  if (!q) notFound();
  const open = q.status === "draft" || q.status === "sent";
  const [accounts, parties, variants, taxes, locations] = open
    ? await Promise.all([
        listAccounts(ctx.db, ctx.tenant.id),
        listParties(ctx.db, ctx.tenant.id, { kind: "customer" }),
        listStockableVariants(ctx.db, ctx.tenant.id),
        listTaxRules(ctx.db, ctx.tenant.id),
        listLocations(ctx.db, ctx.tenant.id),
      ])
    : [[], [], [], [], []];
  const d = settings.decimals;
  const cash = accounts.filter((a) => a.cashKind && a.isActive && !a.currency);
  const places = locations.filter((l) => !l.isVirtual && l.kind !== "container" && !l.onHold);
  const share = whatsappLink(
    q.customerPhone,
    quoteMessage(
      { storeName: ctx.tenant.name, currency: settings.baseCurrency, decimals: d },
      { number: q.displayNumber, customerName: q.customerName, total: q.total, validUntil: q.validUntil, lines: q.lines.map((l) => ({ label: l.label, quantity: l.quantity, total: l.lineTotal })) },
    ),
  );

  return (
    <div className="space-y-6">
      <div className="no-print">
        <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/quotes" />
      </div>
      <Card
        title={`عرض سعر ${q.displayNumber}`}
        icon="receipt"
        description={`${q.customerName ?? "—"} · ${q.date}${q.validUntil ? ` · صالح حتى ${q.validUntil}` : ""}`}
        action={
          <span className="no-print flex flex-wrap items-center gap-2">
            <StatusPill tone={QUOTE_TONE[q.status]}>{QUOTE_STATUS_LABELS[q.status]}</StatusPill>
            <WhatsAppLink href={share} label="إرسال للعميل" />
            <PrintPageButton label="طباعة" />
          </span>
        }
      >
        <DataTable head={["#", "الصنف", "الكمية", "السعر", "الخصم", "المجموع"]} label="سطور العرض">
          {q.lines.map((l) => (
            <tr key={l.lineNo} className={table.row}>
              <td className={table.td}>{l.lineNo}</td>
              <td className={table.td}>
                {l.label} <Code muted>{l.sku}</Code>
              </td>
              <td className={`${table.td} ltr-value`}>{Number(l.quantity)}</td>
              <td className={table.td}>
                <Amount value={l.unitPrice} decimals={d} />
              </td>
              <td className={table.td}>{Number(l.discount) ? <Amount value={l.discount} decimals={d} /> : ""}</td>
              <td className={`${table.td} font-semibold`}>
                <Amount value={l.lineTotal} decimals={d} />
              </td>
            </tr>
          ))}
        </DataTable>
        <dl className="ms-auto grid max-w-xs grid-cols-2 gap-x-6 gap-y-1 text-sm">
          <dt className="text-ink-500">الإجمالي</dt>
          <dd className="text-end"><Amount value={q.grossTotal} decimals={d} /></dd>
          <dt className="text-ink-500">الخصم</dt>
          <dd className="text-end"><Amount value={q.discountTotal} decimals={d} /></dd>
          <dt className="text-ink-500">الضريبة</dt>
          <dd className="text-end"><Amount value={q.taxTotal} decimals={d} /></dd>
          <dt className="font-semibold">المجموع</dt>
          <dd className="text-end font-bold"><Amount value={q.total} decimals={d} currency={settings.baseCurrency} /></dd>
        </dl>
        {q.notes ? <p className="whitespace-pre-line text-sm text-ink-600">{q.notes}</p> : null}
        {q.invoiceId ? (
          <p className="text-sm">
            تحوّل إلى <Link href={`/accounting/invoices/${q.invoiceId}`} className="text-brand-700 hover:underline">فاتورة البيع</Link>
          </p>
        ) : null}
      </Card>

      {open ? (
        <div className="no-print grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
          <Card title="وافق العميل؟ حوّله إلى فاتورة" icon="check" description="تُرحَّل فاتورة بيع بالأصناف والأسعار نفسها: تخرج البضاعة وتُقيَّد القيمة. مرة واحدة فقط.">
            <ActionForm action={convertQuoteAction} submitLabel="تحويل إلى فاتورة">
              <input type="hidden" name="id" value={q.id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="طريقة الدفع">
                  <select name="paymentMode" defaultValue="cash" className={inputClass}>
                    <option value="cash">نقدي</option>
                    <option value="credit">آجل</option>
                  </select>
                </Field>
                <Field label="الصندوق" hint="للنقدي">
                  <select name="cashAccountId" defaultValue={cash[0]?.id ?? ""} className={inputClass}>
                    {cash.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </Field>
                {!q.partyId ? (
                  <Field label="العميل" hint="إلزامي للآجل">
                    <select name="partyId" defaultValue="" className={inputClass}>
                      <option value="">—</option>
                      {parties.filter((p) => p.isActive).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : null}
                <Field label="التاريخ">
                  <input type="date" name="date" className={`${inputClass} ltr-value`} />
                </Field>
              </div>
            </ActionForm>
            <div className="flex flex-wrap gap-2 border-t border-ink-900/5 pt-3">
              {q.status === "draft" ? <ActionButton action={setQuoteStatusAction} fields={{ id: q.id, status: "sent" }} label="تعليم كمُرسل" size="xs" /> : null}
              <ActionButton action={setQuoteStatusAction} fields={{ id: q.id, status: "cancelled" }} label="إلغاء العرض" variant="ghost" size="xs" confirm="إلغاء عرض السعر نهائياً؟" />
            </div>
          </Card>
          <Card title="تعديل العرض" icon="plus">
            <QuoteForm
              quote={q}
              parties={parties.filter((p) => p.isActive)}
              variants={variants}
              taxes={taxes.filter((t) => t.isActive && t.scope === "sales")}
              places={places}
            />
          </Card>
        </div>
      ) : null}
    </div>
  );
}

export default function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="space-y-6">
      <div className="no-print">
        <PageHeader icon="receipt" title="عرض السعر" />
      </div>
      <Suspense fallback={<Loading variant="split" />}>
        <QuoteContent params={params} />
      </Suspense>
    </div>
  );
}
