import type { Metadata } from "next";
import { Suspense } from "react";
import { listAccounts } from "@/core/services/accounting/accounts";
import { listInvoices, listVouchers } from "@/core/services/accounting/documents";
import { listParties } from "@/core/services/accounting/parties";
import { today } from "@/core/services/accounting/shared";
import { latestRates } from "@/core/services/accounting/treasury";
import { postVoucherAction } from "@/server/actions/accounting";
import { accountingGate } from "@/server/accounting-page";
import { ActionForm } from "@/components/ui/ActionForm";
import { Badge, DataTable, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { VoucherFields } from "@/components/accounting/VoucherFields";
import { ListFilter } from "@/components/ui/ListFilter";
import { PLAIN } from "@/core/edition";
import { AccountingTabs, Amount, GateNotice } from "@/components/accounting/shared";

export const metadata: Metadata = { title: "القبض والدفع" };

async function VouchersContent() {
  const gate = await accountingGate();
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const [vouchers, parties, accounts, openSales, openPurchases] = await Promise.all([
    listVouchers(ctx.db, ctx.tenant.id, { limit: 200 }),
    listParties(ctx.db, ctx.tenant.id),
    listAccounts(ctx.db, ctx.tenant.id),
    listInvoices(ctx.db, ctx.tenant.id, { kind: "sale", openOnly: true, limit: 300 }),
    listInvoices(ctx.db, ctx.tenant.id, { kind: "purchase", openOnly: true, limit: 300 }),
  ]);
  const rates = await latestRates(ctx.db, ctx.tenant.id);
  const cashAccounts = accounts.filter((a) => a.cashKind && a.isActive);
  // حسابات مقابلة: فرعية نشطة غير رقابية وغير نقدية (مصروفات، إيرادات أخرى، رأس مال…)
  const counters = accounts.filter((a) => !a.isGroup && a.isActive && a.allowManual && !a.cashKind);
  const d = settings.decimals;

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/vouchers" />
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem] [&>*]:min-w-0">
        <Card title={PLAIN ? "ما سُجّل" : "السندات"} icon="receipt">
          {vouchers.length === 0 ? (
            <EmptyState icon="receipt">لا سندات بعد.</EmptyState>
          ) : (
            <ListFilter label="ابحث في السندات" placeholder="الاسم أو البيان أو الرقم" entries={vouchers.map((v) => ({ key: v.id, name: v.counterparty, codes: [v.displayNumber], extra: [v.memo, v.cashAccountName, v.date] }))}>
            <DataTable head={["الرقم", "النوع", "الاسم", "الصندوق", "التاريخ", "المبلغ", "البيان"]} label="السندات">
              {vouchers.map((v) => (
                <tr key={v.id} data-key={v.id} className={table.row}>
                  <td className={`${table.td} ltr-value font-medium`}>{v.displayNumber}</td>
                  <td className={table.td}>{v.kind === "receipt" ? <Badge tone="emerald">قبض</Badge> : <Badge tone="rose">صرف</Badge>}</td>
                  <td className={table.td}>{v.counterparty}</td>
                  <td className={table.td}>{v.cashAccountName}</td>
                  <td className={`${table.td} ltr-value`}>{v.date}</td>
                  <td className={table.td}>
                    <Amount value={v.amount} decimals={d} />
                    {v.currency ? (
                      <span className="block text-xs text-ink-500">
                        <Amount value={v.amountCurrency ?? "0"} decimals={2} currency={v.currency} />
                      </span>
                    ) : null}
                  </td>
                  <td className={`${table.td} text-ink-500`}>{v.memo ?? ""}</td>
                </tr>
              ))}
            </DataTable>
            </ListFilter>
          )}
        </Card>

        <Card title={PLAIN ? "سجّل مالاً دخل أو خرج" : "سند جديد"} icon="plus" description="ما قبضته من عميل أو دفعته لمورد، أو مصروف كالكهرباء والإيجار." className="max-xl:order-first xl:sticky xl:top-20 xl:self-start">
          <ActionForm action={postVoucherAction} submitLabel={PLAIN ? "حفظ" : "حفظ السند"}>
            <input type="hidden" name="idempotencyKey" value={`ui:${crypto.randomUUID()}`} />
            <VoucherFields
              parties={parties.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.name, phone: p.phone, kind: p.kind }))}
              accounts={counters.map((a) => ({ id: a.id, name: a.name, code: a.code }))}
              expenseAccountId={counters.find((a) => a.systemKey === "general_expense")?.id}
              cash={cashAccounts.map((a) => ({ id: a.id, name: a.name, currency: a.currency }))}
              invoices={[
                ...openSales.map((i) => ({ id: i.id, number: i.displayNumber, partyId: i.partyId, kind: "receipt" as const, open: i.openAmount })),
                ...openPurchases.map((i) => ({ id: i.id, number: i.displayNumber, partyId: i.partyId, kind: "payment" as const, open: i.openAmount })),
              ]}
              rates={rates}
              baseCurrency={settings.baseCurrency}
              today={today(settings.timezone)}
            />
          </ActionForm>
        </Card>
      </div>
    </div>
  );
}

export default function VouchersPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="receipt" title="القبض والدفع" description={PLAIN ? undefined : "كل ما يدخل الصندوق أو يخرج منه بسند مرقّم، مرتبط بالعميل أو المورد أو بحساب المصروف."} />
      <Suspense fallback={<Loading variant="split" />}>
        <VouchersContent />
      </Suspense>
    </div>
  );
}
