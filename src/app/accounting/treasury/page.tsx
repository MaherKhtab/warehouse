import type { Metadata } from "next";
import { Suspense } from "react";
import { COMMON_CURRENCIES, currencyName } from "@/core/accounting/currency";
import { today } from "@/core/services/accounting/shared";
import { latestRates, listCashAccounts, listRevaluations } from "@/core/services/accounting/treasury";
import { cashTransferAction, countCashAction, createCashAccountAction, revalueCurrencyAction } from "@/server/actions/accounting";
import { accountingGate } from "@/server/accounting-page";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { DataTable, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { RateFields, TransferFields } from "@/components/accounting/TreasuryFields";
import { CashCountFields } from "@/components/accounting/CashCountFields";
import { PLAIN } from "@/core/edition";
import { More } from "@/components/ui/More";
import { AccountingTabs, Amount, GateNotice, StatusPill } from "@/components/accounting/shared";

export const metadata: Metadata = { title: "الصناديق والعملات" };

async function TreasuryContent() {
  const gate = await accountingGate();
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const [boxes, rates, history] = await Promise.all([
    listCashAccounts(ctx.db, ctx.tenant.id),
    latestRates(ctx.db, ctx.tenant.id),
    listRevaluations(ctx.db, ctx.tenant.id, 12),
  ]);
  const active = boxes.filter((b) => b.isActive);
  const foreign = [...new Set(active.filter((b) => b.currency).map((b) => b.currency as string))];
  const d = settings.decimals;
  const now = today(settings.timezone);
  const drawers = active.filter((b) => b.kind === "cash");
  const totalBase = active.reduce((s, b) => s + Number(b.baseBalance), 0);

  const revalue = (
        <Card
          title="سعر الصرف اليوم"
          icon="report"
          description="أدخل سعر اليوم فتُعاد قيمة كل صناديق العملة بالليرة، ويُقيَّد الفرق ربحاً أو خسارة صرف. يكفي مرة عند تغيّر السعر."
        >
          {foreign.length === 0 ? (
            <EmptyState icon="receipt">لا صناديق بعملة أجنبية بعد. {isOwner ? "أنشئ صندوق دولار من النموذج أدناه." : "يُنشئها المالك."}</EmptyState>
          ) : (
            <ActionForm action={revalueCurrencyAction} submitLabel="إعادة التقييم">
              <RateFields currencies={foreign} rates={rates} baseCurrency={settings.baseCurrency} today={now} />
            </ActionForm>
          )}
          {history.length > 0 ? (
            <div className="mt-4">
              <DataTable head={["التاريخ", "العملة", "السعر", "قيد"]} label="سجل الأسعار">
                {history.map((h, i) => (
                  <tr key={i} className={table.row}>
                    <td className={`${table.td} ltr-value`}>{h.date}</td>
                    <td className={table.td}>{currencyName(h.currency)}</td>
                    <td className={`${table.td} ltr-value font-medium`}>{h.rate}</td>
                    <td className={table.td}>{h.entryId ? <StatusPill tone="brand">فرق مُقيَّد</StatusPill> : <StatusPill tone="neutral">بلا فرق</StatusPill>}</td>
                  </tr>
                ))}
              </DataTable>
            </div>
          ) : null}
        </Card>
  );
  const newBox = isOwner ? (
        <Card title="صندوق أو بنك جديد" icon="plus" description="بالعملة الأساسية أو بعملة أجنبية (صندوق دولار مثلاً). الرمز يُعطى تلقائياً، والعملة ثابتة بعد الإنشاء.">
          <ActionForm action={createCashAccountAction} submitLabel="إنشاء">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="الاسم">
                <input name="name" required placeholder="صندوق الدولار" className={inputClass} />
              </Field>
              <Field label="النوع">
                <select name="kind" defaultValue="cash" className={inputClass}>
                  <option value="cash">صندوق</option>
                  <option value="bank">بنك أو محفظة</option>
                </select>
              </Field>
              <Field label="العملة">
                <select name="currency" defaultValue="" className={inputClass}>
                  <option value="">{currencyName(settings.baseCurrency)} (الأساسية)</option>
                  {COMMON_CURRENCIES.filter((c) => c.code !== settings.baseCurrency).map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </ActionForm>
        </Card>
      ) : null;

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/treasury" />

      <section aria-label="الصناديق والبنوك" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {active.map((b) => (
          <article key={b.accountId} className="lift relative overflow-hidden rounded-3xl bg-paper p-4 shadow-card ring-1 ring-ink-900/[0.05]">
            <p className="flex items-center gap-2 text-xs text-ink-500">
              {b.kind === "bank" ? "بنك" : "صندوق"}
              <span className="ltr-value">{b.code}</span>
              {b.currency ? <StatusPill tone="emerald">{currencyName(b.currency)}</StatusPill> : null}
            </p>
            <h3 className="mt-1 truncate font-semibold text-ink-900">{b.name}</h3>
            {b.currency ? (
              <>
                <p className="mt-2 text-2xl font-bold tabular-nums text-ink-900">
                  <Amount value={b.foreignBalance ?? "0"} decimals={2} currency={b.currency} />
                </p>
                <p className="mt-1 text-xs text-ink-500">
                  قيمته الدفترية <Amount value={b.baseBalance} decimals={d} currency={settings.baseCurrency} />
                  {b.bookRate ? (
                    <>
                      {" "}· متوسط <span className="ltr-value">{b.bookRate}</span>
                    </>
                  ) : null}
                </p>
              </>
            ) : (
              <p className="mt-2 text-2xl font-bold tabular-nums text-ink-900">
                <Amount value={b.baseBalance} decimals={d} currency={settings.baseCurrency} />
              </p>
            )}
          </article>
        ))}
      </section>
      <p className="text-sm text-ink-600">
        مجموع النقد بالعملة الأساسية: <Amount value={totalBase} decimals={d} currency={settings.baseCurrency} />
      </p>

      {drawers.length ? (
        <Card title={PLAIN ? "عدّ الصندوق آخر اليوم" : "جرد الصندوق"} icon="tasks" description={PLAIN ? "عُدَّ ما في الدرج واكتبه. إن اختلف عن البرنامج يُسجَّل الفرق زيادة أو نقصاً." : "آخر اليوم: عُدَّ ما في الدرج واكتبه. إن اختلف عن الدفتر يُقيَّد الفرق زيادة أو عجزاً بسند واحد."}>
          <ActionForm action={countCashAction} submitLabel={PLAIN ? "تسجيل" : "اعتماد الجرد"}>
            <input type="hidden" name="idempotencyKey" value={`count:${crypto.randomUUID()}`} />
            <CashCountFields
              boxes={drawers.map((b) => ({ id: b.accountId, name: b.name, currency: b.currency ?? settings.baseCurrency, book: b.foreignBalance ?? b.baseBalance }))}
            />
          </ActionForm>
        </Card>
      ) : null}

      <div className={`grid gap-6 [&>*]:min-w-0 ${PLAIN ? "" : "lg:grid-cols-2"}`}>
        {active.length < 2 ? null : <Card title="تحويل وصرافة" icon="arrow" description="بين صندوقين أو بنكين. بين عملتين تكتب المبلغين، ويُحسب سعر الصرف منهما.">
          <ActionForm action={cashTransferAction} submitLabel={PLAIN ? "تسجيل" : "ترحيل التحويل"}>
            <TransferFields boxes={active.map((b) => ({ id: b.accountId, name: b.name, currency: b.currency }))} baseCurrency={settings.baseCurrency} today={now} />
          </ActionForm>
        </Card>}

        {PLAIN ? null : revalue}
      </div>

      {PLAIN ? (
        <More card label="صندوق جديد، وسعر الدولار في الصناديق" hint="نادراً ما تحتاجه">
          {newBox}
          {foreign.length ? revalue : null}
        </More>
      ) : newBox}
    </div>
  );
}

export default function TreasuryPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon="receipt"
        title={PLAIN ? "الصناديق" : "الصناديق والعملات"}
        description={PLAIN ? undefined : "كل صندوق بعملته: الليرة والدولار جنباً إلى جنب، بالرصيد الحقيقي وقيمته اليوم — مع الصرافة بينهما وإعادة التقييم بسعر السوق."}
      />
      <Suspense fallback={<Loading variant="stats" />}>
        <TreasuryContent />
      </Suspense>
    </div>
  );
}
