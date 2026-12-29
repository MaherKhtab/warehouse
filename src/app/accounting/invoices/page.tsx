import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listAccounts } from "@/core/services/accounting/accounts";
import { zonedDay } from "@/core/time";
import { INVOICE_KIND_LABELS, lastPurchasePrices, listInvoices, type InvoiceKind } from "@/core/services/accounting/documents";
import { bestSaleLocation, posCatalog } from "@/core/services/accounting/pos";
import { listParties, listTaxRules } from "@/core/services/accounting/parties";
import { listLocations } from "@/core/services/locations";
import { postInvoiceAction } from "@/server/actions/accounting";
import { accountingGate } from "@/server/accounting-page";
import { requestTime } from "@/server/clock";
import { currencyUnit } from "@/core/accounting/currency";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, DataTable, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { ListFilter } from "@/components/ui/ListFilter";
import { btn, inputClass } from "@/components/ui/styles";
import { InvoiceLines, type InvoiceItem } from "@/components/accounting/InvoiceLines";
import { PaymentFields } from "@/components/accounting/PaymentFields";
import { PLAIN } from "@/core/edition";
import { AccountingTabs, Amount, GateNotice } from "@/components/accounting/shared";

export const metadata: Metadata = { title: "الفواتير" };

type Search = Promise<Record<string, string | string[] | undefined>>;
const KINDS: readonly InvoiceKind[] = ["sale", "purchase", "sale_return", "purchase_return"];

async function InvoicesContent({ searchParams }: { searchParams: Search }) {
  const gate = await accountingGate();
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const sp = await searchParams;
  const kind = KINDS.includes(sp.kind as InvoiceKind) ? (sp.kind as InvoiceKind) : undefined;
  const newKind: "sale" | "purchase" = sp.new === "purchase" ? "purchase" : "sale";
  const asking = sp.new === "sale" || sp.new === "purchase";
  const [invoices, catalog, locations, parties, accounts, taxes, bought] = await Promise.all([
    listInvoices(ctx.db, ctx.tenant.id, { kind, limit: 200 }),
    posCatalog(ctx.db, ctx.tenant.id, null),
    listLocations(ctx.db, ctx.tenant.id),
    listParties(ctx.db, ctx.tenant.id, { kind: newKind === "sale" ? "customer" : "supplier" }),
    listAccounts(ctx.db, ctx.tenant.id),
    listTaxRules(ctx.db, ctx.tenant.id),
    newKind === "purchase" ? lastPurchasePrices(ctx.db, ctx.tenant.id) : null,
  ]);
  const places = locations.filter((l) => !l.isVirtual && l.kind !== "container" && !l.onHold);
  const cashAccounts = accounts.filter((a) => a.cashKind && a.isActive && !a.currency); // الفاتورة بالعملة الأساسية: صندوق الدولار له السندات
  const scope = newKind === "sale" ? "sales" : "purchase";
  const d = settings.decimals;
  const shelf = (await bestSaleLocation(ctx.db, ctx.tenant.id, places.map((l) => l.id))) ?? places[0]?.id ?? "";
  const items: InvoiceItem[] = catalog.map((v) => ({
    value: v.id,
    label: v.fullName,
    hint: newKind === "sale" ? `${v.sku} · متوفر ${Number(v.onHand)}` : v.sku,
    codes: [v.sku, v.barcode],
    price: bought ? (bought.get(v.id) ?? "") : v.price,
    onHand: Number(v.onHand),
    trackSerial: v.trackSerial,
    serials: v.serials,
  }));

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/invoices" />
      {PLAIN && !asking ? (
        <div className="grid grid-cols-2 gap-3">
          <Link href="/accounting/invoices?new=sale" className={`${btn("primary", "md")} min-h-14`}>فاتورة بيع</Link>
          <Link href="/accounting/invoices?new=purchase" className={`${btn("secondary", "md")} min-h-14`}>فاتورة شراء</Link>
        </div>
      ) : null}
      <div className={`grid gap-6 [&>*]:min-w-0 ${PLAIN ? "" : "min-[1700px]:grid-cols-[1fr_38rem]"}`}>
        <Card
          title="الفواتير"
          icon="receipt"
          action={PLAIN ? undefined :
            <a href="#new-invoice" className={`${btn("primary", "sm")} min-[1700px]:hidden`}>
              {newKind === "sale" ? "فاتورة بيع جديدة" : "فاتورة شراء جديدة"}
            </a>
          }
        >
          <nav className="flex flex-wrap gap-1 text-sm" aria-label="نوع الفاتورة">
            <Link href="/accounting/invoices" className={`rounded-lg px-2.5 py-1 ${!kind ? "bg-ink-900/5 font-semibold" : "text-ink-600"}`}>
              الكل
            </Link>
            {KINDS.map((k) => (
              <Link key={k} href={`/accounting/invoices?kind=${k}`} className={`rounded-lg px-2.5 py-1 ${kind === k ? "bg-ink-900/5 font-semibold" : "text-ink-600"}`}>
                {INVOICE_KIND_LABELS[k]}
              </Link>
            ))}
          </nav>
          {invoices.length === 0 ? (
            <EmptyState icon="receipt">لا فواتير.</EmptyState>
          ) : (
            <ListFilter
              label="ابحث في الفواتير"
              placeholder="رقم الفاتورة أو اسم الزبون"
              entries={invoices.map((i) => ({ key: i.id, name: i.partyName ?? "زبون نقدي", codes: [i.displayNumber, i.displayNumber.replace(/\D/g, "")], extra: [INVOICE_KIND_LABELS[i.kind], i.date] }))}
            >
            <DataTable head={["الرقم", "النوع", "الاسم", "التاريخ", "الاستحقاق", "المبلغ", "المتبقي"]} label="الفواتير">
              {invoices.map((i) => (
                <tr key={i.id} data-key={i.id} className={table.row}>
                  <td className={table.td}>
                    <Link href={`/accounting/invoices/${i.id}`} className="ltr-value font-medium text-brand-700 hover:underline">
                      {i.displayNumber}
                    </Link>
                  </td>
                  <td className={table.td}>{INVOICE_KIND_LABELS[i.kind]}</td>
                  <td className={table.td}>{i.partyName ?? "—"}</td>
                  <td className={`${table.td} ltr-value`}>{i.date}</td>
                  <td className={`${table.td} ltr-value`}>{i.dueDate ?? "—"}</td>
                  <td className={table.td}>
                    <Amount value={i.total} decimals={d} />
                  </td>
                  <td className={table.td}>
                    {i.paymentMode === "cash" ? (
                      <Badge>نقدي</Badge>
                    ) : Number(i.openAmount) > 0 ? (
                      <Badge tone="amber">{Number(i.openAmount).toLocaleString("en-US")}</Badge>
                    ) : (
                      <Badge tone="emerald">مسدَّدة</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </DataTable>
            </ListFilter>
          )}
        </Card>

        {PLAIN && !asking ? null : <Card
          title={newKind === "sale" ? "فاتورة بيع جديدة" : "فاتورة شراء جديدة"}
          icon="plus"
          description={PLAIN ? undefined : "تُحفظ فوراً: تتحرك البضاعة وتُسجَّل قيمتها. وتصحيحها بمرتجع من صفحتها."}
          id="new-invoice"
          className={PLAIN ? "order-first" : "min-[1700px]:sticky min-[1700px]:top-20 min-[1700px]:self-start"}
          action={
            <Link href={`/accounting/invoices?new=${newKind === "sale" ? "purchase" : "sale"}`} className="text-sm text-brand-700 hover:underline">
              {newKind === "sale" ? "شراء بدلاً من ذلك" : "بيع بدلاً من ذلك"}
            </Link>
          }
        >
          <ActionForm action={postInvoiceAction} submitLabel="حفظ الفاتورة">
            <input type="hidden" name="kind" value={newKind} />
            <input type="hidden" name="idempotencyKey" value={`ui:${crypto.randomUUID()}`} />
            <div className="grid gap-3 sm:grid-cols-2">
              <PaymentFields
                cashAccounts={cashAccounts.map((a) => ({ id: a.id, name: a.name }))}
                parties={parties.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.name, phone: p.phone }))}
                partyLabel={newKind === "sale" ? "العميل" : "المورد"}
                anonymous={newKind === "sale" ? "زبون نقدي" : "بلا اسم"}
              />
              {places.length === 1 && places[0] ? <input type="hidden" name="locationId" value={places[0].id} /> : (
              <Field label={newKind === "sale" ? "يخرج من" : "يدخل إلى"}>
                <select name="locationId" required defaultValue={shelf} className={inputClass}>
                  {places.map((l) => (
                    <option key={l.id} value={l.id}>
                      {PLAIN ? l.name : `${l.path} — ${l.name}`}
                    </option>
                  ))}
                </select>
              </Field>
              )}
              <Field label="التاريخ">
                <input type="date" name="date" defaultValue={zonedDay(new Date(requestTime()))} className={`${inputClass} ltr-value`} />
              </Field>
            </div>
            <InvoiceLines
              items={items}
              taxes={taxes.filter((t) => t.isActive && t.scope === scope).map((t) => ({ id: t.id, name: t.name, rate: t.rate, priceIncludesTax: t.priceIncludesTax }))}
              mode={newKind}
              decimals={d}
              currency={currencyUnit(settings.baseCurrency)}
            />
            <Field label="ملاحظات">
              <input name="notes" className={inputClass} />
            </Field>
          </ActionForm>
        </Card>}
      </div>
    </div>
  );
}

export default function InvoicesPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <PageHeader icon="receipt" title="الفواتير" description={PLAIN ? undefined : "بيع وشراء ومرتجعات، نقداً أو آجلاً — كل فاتورة تحرّك المخزون وتقيّد قيمتها في معاملة واحدة."} />
      <Suspense fallback={<Loading variant="split" />}>
        <InvoicesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
