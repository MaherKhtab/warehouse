import type { Metadata } from "next";
import { Suspense } from "react";
import { ENTRY_SOURCE_LABELS } from "@/core/accounting/types";
import { listAccounts } from "@/core/services/accounting/accounts";
import { listEntries } from "@/core/services/accounting/journal";
import { fiscalYearEnd, listFiscalYearCloses, listPeriods } from "@/core/services/accounting/periods";
import { today } from "@/core/services/accounting/shared";
import { closeFiscalYearAction, closePeriodAction, postManualEntryAction, reopenFiscalYearAction, reopenPeriodAction, reverseEntryAction } from "@/server/actions/accounting";
import { accountingGate } from "@/server/accounting-page";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, DataTable, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { LineEditor } from "@/components/accounting/LineEditor";
import { AccountingTabs, Amount, GateNotice } from "@/components/accounting/shared";

export const metadata: Metadata = { title: "القيود والفترات" };

async function JournalContent() {
  const gate = await accountingGate({ minLevel: "advanced" });
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const [accounts, entries, periods] = await Promise.all([
    listAccounts(ctx.db, ctx.tenant.id),
    listEntries(ctx.db, ctx.tenant.id, { limit: 100 }),
    listPeriods(ctx.db, ctx.tenant.id),
  ]);
  const closes = isOwner ? await listFiscalYearCloses(ctx.db, ctx.tenant.id) : [];
  // آخر سنة مالية منتهية: نهاية السنة التي تسبق السنة الحالية
  const currentEnd = fiscalYearEnd(today(settings.timezone), settings.fiscalYearStartMonth);
  const lastYearEnd = `${Number(currentEnd.slice(0, 4)) - 1}${currentEnd.slice(4)}`.replace(/-02-29$/, "-02-28");
  const postable = accounts.filter((a) => !a.isGroup && a.isActive && a.allowManual);
  const d = settings.decimals;
  const lastMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1)).toISOString().slice(0, 7);

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/journal" />
      <div className="grid gap-6 xl:grid-cols-[1fr_30rem] [&>*]:min-w-0">
        <Card title="آخر القيود" icon="history" description={settings.lockDate ? `الدفاتر مقفلة حتى ${settings.lockDate}` : "لا فترات مقفلة"}>
          {entries.length === 0 ? (
            <EmptyState icon="history">لا قيود.</EmptyState>
          ) : (
            <DataTable head={["رقم", "التاريخ", "المصدر", "البيان", "المبلغ", ""]} label="القيود">
              {entries.map((e) => (
                <tr key={e.id} className={table.row}>
                  <td className={`${table.td} ltr-value`}>{e.number}</td>
                  <td className={`${table.td} ltr-value`}>
                    {e.date}
                    {e.originalDate ? <span className="ms-1"><Badge tone="amber">متأخر من {e.originalDate}</Badge></span> : null}
                  </td>
                  <td className={table.td}>{ENTRY_SOURCE_LABELS[e.source]}</td>
                  <td className={`${table.td} text-ink-600`}>{e.memo}</td>
                  <td className={table.td}>
                    <Amount value={e.total} decimals={d} />
                    {e.currency ? <span className="ms-1 text-xs text-ink-500">({e.currency})</span> : null}
                  </td>
                  <td className={table.td}>
                    {e.reversedByEntryId ? (
                      <Badge>معكوس</Badge>
                    ) : e.source === "manual" ? (
                      <ActionButton action={reverseEntryAction} fields={{ entryId: e.id }} label="عكس" variant="danger" size="xs" confirm={`عكس القيد رقم ${e.number} بقيد مطابق؟`} />
                    ) : null}
                  </td>
                </tr>
              ))}
            </DataTable>
          )}
        </Card>

        <div className="space-y-6">
          <Card title="قيد يدوي" icon="plus" description="المدين يساوي الدائن. الحسابات الرقابية (المخزون والذمم) لا تقبل قيداً يدوياً.">
            <ActionForm action={postManualEntryAction} submitLabel="ترحيل القيد">
              <input type="hidden" name="idempotencyKey" value={`ui:${crypto.randomUUID()}`} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="التاريخ">
                  <input type="date" name="date" className={`${inputClass} ltr-value`} />
                </Field>
                <Field label="المرجع">
                  <input name="reference" className={`${inputClass} ltr-value`} />
                </Field>
              </div>
              <Field label="البيان">
                <input name="memo" required className={inputClass} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="عملة أجنبية (اختياري)" hint={`فارغ = ${settings.baseCurrency}`}>
                  <input name="currency" placeholder="USD" maxLength={3} className={`${inputClass} ltr-value uppercase`} />
                </Field>
                <Field label="سعر الصرف">
                  <input name="exchangeRate" inputMode="decimal" className={`${inputClass} ltr-value`} />
                </Field>
              </div>
              <LineEditor
                columns={[
                  { name: "accountId", label: "الحساب", kind: "pick", placeholder: "اختر حساباً", width: "minmax(0,2fr)", options: postable.map((a) => ({ value: a.id, label: a.name, hint: a.code, codes: [a.code] })) },
                  { name: "debit", label: "مدين", kind: "number", width: "6rem" },
                  { name: "credit", label: "دائن", kind: "number", width: "6rem" },
                ]}
              />
            </ActionForm>
          </Card>

          <Card title="الفترات" icon="shield" description="الإقفال تراكمي: إقفال شهر يقفل كل ما قبله. إعادة الفتح تفتح كل ما بعده، وتُسجَّل.">
            {isOwner ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <ActionForm action={closePeriodAction} submitLabel="إقفال حتى نهاية الشهر" className="space-y-2">
                  <Field label="الشهر">
                    <input type="month" name="month" defaultValue={lastMonth} required className={`${inputClass} ltr-value`} />
                  </Field>
                </ActionForm>
                <ActionForm action={reopenPeriodAction} submitLabel="إعادة فتح من الشهر" className="space-y-2">
                  <Field label="الشهر">
                    <input type="month" name="month" required className={`${inputClass} ltr-value`} />
                  </Field>
                </ActionForm>
              </div>
            ) : null}
            <ul className="divide-y divide-ink-900/5 text-sm">
              {periods.map((p) => (
                <li key={p.startsOn} className="flex items-center justify-between py-2">
                  <span className="ltr-value">{p.startsOn.slice(0, 7)}</span>
                  <span className="text-ink-500">{p.entries} قيد</span>
                  {p.status === "closed" ? <Badge tone="violet">مقفلة</Badge> : <Badge tone="emerald">مفتوحة</Badge>}
                </li>
              ))}
            </ul>
          </Card>

          {isOwner ? (
            <Card title="الإقفال السنوي" icon="shield" description="يرحّل صافي إيرادات ومصروفات السنة المنتهية إلى «الأرباح المحتجزة» ويقفل فتراتها. قائمة الدخل للسنة تبقى كما هي، والتراجع متاح.">
              <ActionForm action={closeFiscalYearAction} submitLabel="إقفال السنة المالية" className="space-y-2">
                <Field label="نهاية السنة المالية" hint={`السنة تبدأ في الشهر ${settings.fiscalYearStartMonth}`}>
                  <input type="date" name="yearEnd" defaultValue={lastYearEnd} required className={`${inputClass} ltr-value`} />
                </Field>
              </ActionForm>
              {closes.length > 0 ? (
                <ul className="divide-y divide-ink-900/5 text-sm">
                  {closes.map((c) => (
                    <li key={c.entryId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="ltr-value">{c.yearEnd}</span>
                      <span>
                        {Number(c.netProfit) >= 0 ? "ربح" : "خسارة"} <Amount value={Math.abs(Number(c.netProfit))} decimals={d} />
                      </span>
                      {c.reversed ? (
                        <Badge>مُلغى</Badge>
                      ) : (
                        <ActionButton action={reopenFiscalYearAction} fields={{ yearEnd: c.yearEnd }} label="إلغاء الإقفال" variant="ghost" size="xs" confirm="إلغاء إقفال هذه السنة وإعادة فتح فترتها؟" />
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function JournalPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="history" title="القيود والإقفال" description="قيود يدوية متوازنة، وعكسها بقيد مطابق، وإقفال الفترات الشهرية والسنة المالية." />
      <Suspense fallback={<Loading variant="split" />}>
        <JournalContent />
      </Suspense>
    </div>
  );
}
