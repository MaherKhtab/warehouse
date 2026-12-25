import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listAccounts } from "@/core/services/accounting/accounts";
import { INVOICE_KIND_LABELS, listInvoices, type InvoiceKind } from "@/core/services/accounting/documents";
import { listParties, listTaxRules } from "@/core/services/accounting/parties";
import { listStockableVariants } from "@/core/services/catalog";
import { listLocations } from "@/core/services/locations";
import { postInvoiceAction } from "@/server/actions/accounting";
import { accountingGate } from "@/server/accounting-page";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, DataTable, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { btn, inputClass } from "@/components/ui/styles";
import { LineEditor } from "@/components/accounting/LineEditor";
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
  const [invoices, variants, locations, parties, accounts, taxes] = await Promise.all([
    listInvoices(ctx.db, ctx.tenant.id, { kind, limit: 200 }),
    listStockableVariants(ctx.db, ctx.tenant.id),
    listLocations(ctx.db, ctx.tenant.id),
    listParties(ctx.db, ctx.tenant.id, { kind: newKind === "sale" ? "customer" : "supplier" }),
    listAccounts(ctx.db, ctx.tenant.id),
    listTaxRules(ctx.db, ctx.tenant.id),
  ]);
  const places = locations.filter((l) => !l.isVirtual && l.kind !== "container" && !l.onHold);
  const cashAccounts = accounts.filter((a) => a.cashKind && a.isActive);
  const scope = newKind === "sale" ? "sales" : "purchase";
  const d = settings.decimals;

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/invoices" />
      <div className="grid gap-6 min-[1700px]:grid-cols-[1fr_38rem] [&>*]:min-w-0">
        <Card
          title="الفواتير"
          icon="receipt"
          action={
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
            <DataTable head={["الرقم", "النوع", "الطرف", "التاريخ", "الاستحقاق", "المبلغ", "المتبقي"]} label="الفواتير">
              {invoices.map((i) => (
                <tr key={i.id} className={table.row}>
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
          )}
        </Card>

        <Card
          title={newKind === "sale" ? "فاتورة بيع جديدة" : "فاتورة شراء جديدة"}
          icon="plus"
          description="تُرحَّل فوراً: تتحرك البضاعة، وتُقيَّد التكلفة والإيراد والضريبة. التصحيح بمرتجع من صفحة الفاتورة."
          id="new-invoice"
          className="min-[1700px]:sticky min-[1700px]:top-20 min-[1700px]:self-start"
          action={
            <Link href={`/accounting/invoices?new=${newKind === "sale" ? "purchase" : "sale"}`} className="text-sm text-brand-700 hover:underline">
              {newKind === "sale" ? "شراء بدلاً من ذلك" : "بيع بدلاً من ذلك"}
            </Link>
          }
        >
          <ActionForm action={postInvoiceAction} submitLabel="ترحيل الفاتورة">
            <input type="hidden" name="kind" value={newKind} />
            <input type="hidden" name="idempotencyKey" value={`ui:${crypto.randomUUID()}`} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="طريقة الدفع">
                <select name="paymentMode" defaultValue="cash" className={inputClass}>
                  <option value="cash">نقدي</option>
                  <option value="credit">آجل</option>
                </select>
              </Field>
              <Field label={newKind === "sale" ? "العميل" : "المورد"} hint="إلزامي للآجل">
                <select name="partyId" defaultValue="" className={inputClass}>
                  <option value="">{newKind === "sale" ? "زبون نقدي" : "—"}</option>
                  {parties.filter((p) => p.isActive).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="الصندوق أو البنك" hint="للنقدي">
                <select name="cashAccountId" defaultValue={cashAccounts[0]?.id ?? ""} className={inputClass}>
                  {cashAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={newKind === "sale" ? "يخرج من" : "يدخل إلى"}>
                <select name="locationId" required defaultValue={places[0]?.id ?? ""} className={inputClass}>
                  {places.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.path} — {l.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="التاريخ">
                <input type="date" name="date" className={`${inputClass} ltr-value`} />
              </Field>
              <Field label="خصم على الفاتورة">
                <input name="discount" inputMode="decimal" placeholder="0" className={`${inputClass} ltr-value`} />
              </Field>
            </div>
            <LineEditor
              columns={[
                { name: "variantId", label: "الصنف", kind: "select", placeholder: "اختر صنفاً", width: "minmax(0,2fr)", options: variants.map((v) => ({ value: v.id, label: `${v.sku} — ${v.label}` })) },
                { name: "quantity", label: "الكمية", kind: "number", width: "5rem" },
                { name: "unitPrice", label: newKind === "sale" ? "سعر البيع" : "سعر الشراء", kind: "number", width: "6rem" },
                { name: "discount", label: "خصم", kind: "number", width: "5rem" },
                {
                  name: "taxRuleId",
                  label: "ضريبة",
                  kind: "select",
                  placeholder: "بلا",
                  width: "6rem",
                  options: taxes.filter((t) => t.isActive && t.scope === scope).map((t) => ({ value: t.id, label: `${t.name}` })),
                },
                ...(variants.some((v) => v.trackSerial) ? [{ name: "serialNumber", label: "الرقم التسلسلي", kind: "text" as const, width: "7rem" }] : []),
              ]}
            />
            <Field label="ملاحظات">
              <input name="notes" className={inputClass} />
            </Field>
          </ActionForm>
        </Card>
      </div>
    </div>
  );
}

export default function InvoicesPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <PageHeader icon="receipt" title="الفواتير" description="بيع وشراء ومرتجعات، نقداً أو آجلاً — كل فاتورة تحرّك المخزون وتقيّد قيمتها في معاملة واحدة." />
      <Suspense fallback={<Loading variant="split" />}>
        <InvoicesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
