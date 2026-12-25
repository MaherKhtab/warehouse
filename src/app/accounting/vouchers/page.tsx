import type { Metadata } from "next";
import { Suspense } from "react";
import { listAccounts } from "@/core/services/accounting/accounts";
import { listInvoices, listVouchers } from "@/core/services/accounting/documents";
import { listParties } from "@/core/services/accounting/parties";
import { latestRates } from "@/core/services/accounting/treasury";
import { postVoucherAction } from "@/server/actions/accounting";
import { accountingGate } from "@/server/accounting-page";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, DataTable, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { VoiceVoucher } from "@/components/voice/VoiceParties";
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
  const hasForeign = accounts.some((a) => a.cashKind && a.currency);
  const cashAccounts = accounts.filter((a) => a.cashKind && a.isActive);
  // حسابات مقابلة: فرعية نشطة غير رقابية وغير نقدية (مصروفات، إيرادات أخرى، رأس مال…)
  const counters = accounts.filter((a) => !a.isGroup && a.isActive && a.allowManual && !a.cashKind);
  const d = settings.decimals;

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/vouchers" />
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem] [&>*]:min-w-0">
        <Card title="السندات" icon="receipt">
          {vouchers.length === 0 ? (
            <EmptyState icon="receipt">لا سندات بعد.</EmptyState>
          ) : (
            <DataTable head={["الرقم", "النوع", "الجهة", "الصندوق", "التاريخ", "المبلغ", "البيان"]} label="السندات">
              {vouchers.map((v) => (
                <tr key={v.id} className={table.row}>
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
          )}
        </Card>

        <Card title="سند جديد" icon="plus" description="قبض من عميل أو صرف لمورد، أو مصروف وإيراد مباشر. خصّصه لفاتورة لتُعرف المتبقيات." className="xl:sticky xl:top-20 xl:self-start">
          <ActionForm action={postVoucherAction} submitLabel="ترحيل السند">
            <input type="hidden" name="idempotencyKey" value={`ui:${crypto.randomUUID()}`} />
            <VoiceVoucher
              parties={parties.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.name }))}
              accounts={counters.map((a) => ({ id: a.id, name: a.name }))}
              expenseAccountId={counters.find((a) => a.systemKey === "general_expense")?.id}
              cash={cashAccounts.map((a) => ({ id: a.id, name: a.name, currency: a.currency }))}
              currency={settings.baseCurrency}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="النوع">
                <select name="kind" defaultValue="receipt" className={inputClass}>
                  <option value="receipt">سند قبض (دخل للصندوق)</option>
                  <option value="payment">سند صرف (خرج من الصندوق)</option>
                </select>
              </Field>
              <Field label="الصندوق أو البنك">
                <select name="cashAccountId" required defaultValue={cashAccounts[0]?.id ?? ""} className={inputClass}>
                  {cashAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.currency ? ` (${a.currency})` : ""}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="من / إلى">
              <select name="target" required defaultValue="" className={inputClass}>
                <option value="" disabled>
                  اختر عميلاً أو مورداً أو حساباً
                </option>
                <optgroup label="العملاء والموردون">
                  {parties.filter((p) => p.isActive).map((p) => (
                    <option key={p.id} value={`party:${p.id}`}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="حسابات (مصروف، إيراد، رأس مال…)">
                  {counters.map((a) => (
                    <option key={a.id} value={`account:${a.id}`}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="المبلغ" hint={hasForeign ? "بعملة الصندوق المختار" : undefined}>
                <input name="amount" required inputMode="decimal" className={`${inputClass} ltr-value`} />
              </Field>
              {hasForeign ? (
                <Field label={`سعر الصرف (للصندوق الأجنبي) بـ ${settings.baseCurrency}`} hint={Object.entries(rates).map(([c, r]) => `${c}: ${r}`).join(" · ") || undefined}>
                  <input name="exchangeRate" inputMode="decimal" defaultValue={rates.USD ?? ""} className={`${inputClass} ltr-value`} />
                </Field>
              ) : null}
              <Field label="التاريخ">
                <input type="date" name="date" className={`${inputClass} ltr-value`} />
              </Field>
            </div>
            <Field label="تخصيص لفاتورة (اختياري)" hint="فاتورة آجلة مفتوحة للطرف نفسه">
              <select name="invoiceId" defaultValue="" className={inputClass}>
                <option value="">بلا تخصيص</option>
                <optgroup label="فواتير بيع مفتوحة">
                  {openSales.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.displayNumber} — {i.partyName} — متبقٍ {Number(i.openAmount).toLocaleString("en-US")}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="فواتير شراء مفتوحة">
                  {openPurchases.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.displayNumber} — {i.partyName} — متبقٍ {Number(i.openAmount).toLocaleString("en-US")}
                    </option>
                  ))}
                </optgroup>
              </select>
            </Field>
            <Field label="البيان">
              <input name="memo" className={inputClass} />
            </Field>
          </ActionForm>
        </Card>
      </div>
    </div>
  );
}

export default function VouchersPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="receipt" title="القبض والدفع" description="كل ما يدخل الصندوق أو يخرج منه بسند مرقّم، مرتبط بالعميل أو المورد أو بحساب المصروف." />
      <Suspense fallback={<Loading variant="split" />}>
        <VouchersContent />
      </Suspense>
    </div>
  );
}
