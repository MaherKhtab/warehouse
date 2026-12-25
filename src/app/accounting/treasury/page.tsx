import type { Metadata } from "next";
import { Suspense } from "react";
import { COMMON_CURRENCIES } from "@/core/accounting/currency";
import { latestRates, listCashAccounts, listRevaluations } from "@/core/services/accounting/treasury";
import { cashTransferAction, countCashAction, createCashAccountAction, revalueCurrencyAction } from "@/server/actions/accounting";
import { accountingGate } from "@/server/accounting-page";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { DataTable, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { CashCountFields } from "@/components/accounting/CashCountFields";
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
  const drawers = active.filter((b) => b.kind === "cash");
  const totalBase = active.reduce((s, b) => s + Number(b.baseBalance), 0);

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/treasury" />

      <section aria-label="الصناديق والبنوك" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {active.map((b) => (
          <article key={b.accountId} className="lift relative overflow-hidden rounded-3xl bg-paper p-4 shadow-card ring-1 ring-ink-900/[0.05]">
            <p className="flex items-center gap-2 text-xs text-ink-500">
              {b.kind === "bank" ? "بنك" : "صندوق"}
              <span className="ltr-value">{b.code}</span>
              {b.currency ? <StatusPill tone="emerald">{b.currency}</StatusPill> : null}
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
        <Card title="جرد الصندوق" icon="tasks" description="آخر اليوم: عُدَّ ما في الدرج واكتبه. إن اختلف عن الدفتر يُقيَّد الفرق زيادة أو عجزاً بسند واحد.">
          <ActionForm action={countCashAction} submitLabel="اعتماد الجرد">
            <input type="hidden" name="idempotencyKey" value={`count:${crypto.randomUUID()}`} />
            <CashCountFields
              boxes={drawers.map((b) => ({ id: b.accountId, name: b.name, currency: b.currency ?? settings.baseCurrency, book: b.foreignBalance ?? b.baseBalance }))}
            />
          </ActionForm>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card title="تحويل وصرافة" icon="arrow" description="بين صندوقين أو بنكين. بين الليرة والدولار: أدخل المبلغين، ويُشتق سعر الصرف منهما.">
          <ActionForm action={cashTransferAction} submitLabel="ترحيل التحويل">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="من">
                <select name="fromAccountId" required defaultValue="" className={inputClass}>
                  <option value="" disabled>
                    اختر
                  </option>
                  {active.map((b) => (
                    <option key={b.accountId} value={b.accountId}>
                      {b.name} {b.currency ? `(${b.currency})` : `(${settings.baseCurrency})`}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="إلى">
                <select name="toAccountId" required defaultValue="" className={inputClass}>
                  <option value="" disabled>
                    اختر
                  </option>
                  {active.map((b) => (
                    <option key={b.accountId} value={b.accountId}>
                      {b.name} {b.currency ? `(${b.currency})` : `(${settings.baseCurrency})`}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="المبلغ المرسل" hint="بعملة الصندوق المرسل">
                <input name="fromAmount" required inputMode="decimal" className={`${inputClass} ltr-value`} />
              </Field>
              <Field label="المبلغ المستلم" hint="للصرافة بين عملتين فقط">
                <input name="toAmount" inputMode="decimal" className={`${inputClass} ltr-value`} />
              </Field>
              <Field label="التاريخ">
                <input type="date" name="date" className={`${inputClass} ltr-value`} />
              </Field>
              <Field label="البيان">
                <input name="memo" className={inputClass} />
              </Field>
            </div>
          </ActionForm>
        </Card>

        <Card
          title="سعر الصرف اليوم"
          icon="report"
          description="أدخل سعر اليوم فتُعاد قيمة كل صناديق العملة بالليرة، ويُقيَّد الفرق ربحاً أو خسارة صرف. يكفي مرة عند تغيّر السعر."
        >
          {foreign.length === 0 ? (
            <EmptyState icon="receipt">لا صناديق بعملة أجنبية بعد. {isOwner ? "أنشئ صندوق دولار من النموذج أدناه." : "يُنشئها المالك."}</EmptyState>
          ) : (
            <ActionForm action={revalueCurrencyAction} submitLabel="إعادة التقييم">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="العملة">
                  <select name="currency" defaultValue={foreign[0]} className={inputClass}>
                    {foreign.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={`السعر بـ ${settings.baseCurrency}`} hint={rates[foreign[0]!] ? `آخر سعر ${rates[foreign[0]!]}` : undefined}>
                  <input name="rate" required inputMode="decimal" defaultValue={rates[foreign[0]!] ?? ""} className={`${inputClass} ltr-value`} />
                </Field>
                <Field label="التاريخ">
                  <input type="date" name="date" className={`${inputClass} ltr-value`} />
                </Field>
              </div>
            </ActionForm>
          )}
          {history.length > 0 ? (
            <div className="mt-4">
              <DataTable head={["التاريخ", "العملة", "السعر", "قيد"]} label="سجل الأسعار">
                {history.map((h, i) => (
                  <tr key={i} className={table.row}>
                    <td className={`${table.td} ltr-value`}>{h.date}</td>
                    <td className={table.td}>{h.currency}</td>
                    <td className={`${table.td} ltr-value font-medium`}>{h.rate}</td>
                    <td className={table.td}>{h.entryId ? <StatusPill tone="brand">فرق مُقيَّد</StatusPill> : <StatusPill tone="neutral">بلا فرق</StatusPill>}</td>
                  </tr>
                ))}
              </DataTable>
            </div>
          ) : null}
        </Card>
      </div>

      {isOwner ? (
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
                  <option value="">{settings.baseCurrency} (الأساسية)</option>
                  {COMMON_CURRENCIES.filter((c) => c.code !== settings.baseCurrency).map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}

export default function TreasuryPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon="receipt"
        title="الصناديق والعملات"
        description="كل صندوق بعملته: الليرة والدولار جنباً إلى جنب، بالرصيد الحقيقي وقيمته اليوم — مع الصرافة بينهما وإعادة التقييم بسعر السوق."
      />
      <Suspense fallback={<Loading variant="stats" />}>
        <TreasuryContent />
      </Suspense>
    </div>
  );
}
