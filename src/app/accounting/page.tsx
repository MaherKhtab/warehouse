import { count } from "@/lib/arabic";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { COMMON_CURRENCIES, currencyName, currencyShort } from "@/core/accounting/currency";
import { UI_LEVEL_LABELS, UI_LEVELS } from "@/core/accounting/types";
import { listAccounts } from "@/core/services/accounting/accounts";
import { INVOICE_KIND_LABELS, listInvoices } from "@/core/services/accounting/documents";
import { incomeStatement, monthlyPerformance } from "@/core/services/accounting/statements";
import { chequeSummary } from "@/core/services/accounting/cheques";
import { dueInstallments } from "@/core/services/accounting/installments";
import { today } from "@/core/services/accounting/shared";
import { listCashAccounts } from "@/core/services/accounting/treasury";
import { listLocations } from "@/core/services/locations";
import { SeedDemoCard } from "@/components/dashboard/SeedDemoCard";
import { MonthBars } from "@/components/charts/MonthBars";
import { LiveFlow } from "@/components/flow/LiveFlow";
import { isolate, moneyFlow } from "@/core/flow/models";
import { saveAccountingSettingsAction } from "@/server/actions/accounting";
import { accountingGate } from "@/server/accounting-page";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, DataTable, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, Notice, PageHeader } from "@/components/ui/layout";
import { btn, inputClass } from "@/components/ui/styles";
import { ALHADI, PLAIN } from "@/core/edition";
import { listLowStock } from "@/core/services/inventory";
import { AlHadiHome } from "@/components/alhadi/Home";
import { LowStockAlert } from "@/components/stock/LowStockAlert";
import { More } from "@/components/ui/More";
import { AccountingTabs, Amount, GateNotice } from "@/components/accounting/shared";

export const metadata: Metadata = { title: "المحاسبة" };

async function Overview() {
  const gate = await accountingGate();
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const now = today(settings.timezone);
  const monthStart = now.slice(0, 8) + "01";
  const [accounts, month, recent, perf, cheques, due, boxes, locations, low] = await Promise.all([
    listAccounts(ctx.db, ctx.tenant.id),
    incomeStatement(ctx.db, ctx.tenant.id, { from: monthStart }),
    listInvoices(ctx.db, ctx.tenant.id, { limit: 8 }),
    monthlyPerformance(ctx.db, ctx.tenant.id, 12, now),
    chequeSummary(ctx.db, ctx.tenant.id, now),
    dueInstallments(ctx.db, ctx.tenant.id, now, 7),
    listCashAccounts(ctx.db, ctx.tenant.id),
    listLocations(ctx.db, ctx.tenant.id),
    ALHADI ? listLowStock(ctx.db, ctx.tenant.id) : [],
  ]);
  const overdueInst = due.filter((x) => x.state === "overdue");
  const alerts: { tone: "rose" | "amber" | "sky"; text: string; href: string }[] = [
    ...(overdueInst.length ? [{ tone: "rose" as const, text: `أقساط متأخرة: ${count(overdueInst.length, "installment")} بمبلغ ${overdueInst.reduce((x, i) => x + Number(i.remaining), 0).toLocaleString("en-US")}`, href: "/accounting/installments" }] : []),
    ...(cheques.overdue ? [{ tone: "rose" as const, text: `شيكات تجاوزت استحقاقها ولم تُحسم: ${count(cheques.overdue, "cheque")}`, href: "/accounting/cheques" }] : []),
    ...(cheques.dueThisWeek ? [{ tone: "amber" as const, text: `شيكات تستحق خلال أسبوع: ${count(cheques.dueThisWeek, "cheque")}`, href: "/accounting/cheques" }] : []),
    ...(due.length - overdueInst.length > 0 ? [{ tone: "sky" as const, text: `أقساط تستحق خلال أسبوع: ${count(due.length - overdueInst.length, "installment")}`, href: "/accounting/installments" }] : []),
  ];
  const byKey = (k: string) => accounts.find((a) => a.systemKey === k)?.balance ?? "0";
  const cash = accounts.filter((a) => a.cashKind).reduce((x, a) => x + Number(a.balance), 0);
  const d = settings.decimals;

  const flow = (
    <section aria-label="ملخص الحسابات" className="rounded-[var(--radius-4xl)] bg-night p-4 shadow-card sm:p-8">
          <LiveFlow
            model={moneyFlow({
              currency: currencyShort(settings.baseCurrency),
              decimals: d,
              cash,
              netSales: Number(month.netSales),
              receivable: Number(byKey("receivable")),
              chequesIn: Number(cheques.inPortfolio.amount),
              costOfSales: Number(month.costOfSales),
              expenses: Number(month.totalExpenses) - Number(month.costOfSales),
              payable: Number(byKey("payable")) || 0,
              months: perf.map((m) => Number(m.sales)),
            })}
            className="mx-auto max-w-[46rem]"
            caption="مال المحل: ما يدخل وما يخرج وما في الصناديق"
            stamp={[
              `${Number(month.netProfit) < 0 ? "خسارة" : "ربح"} هذا الشهر ${isolate(`${Math.abs(Number(month.netProfit)).toLocaleString("en-US", { maximumFractionDigits: d })} ${currencyShort(settings.baseCurrency)}`)}`,
              ...boxes.filter((b) => b.isActive && b.currency && Number(b.foreignBalance) !== 0).map((b) => `في ${b.name} ${isolate(`${Number(b.foreignBalance).toLocaleString("en-US")} ${currencyShort(b.currency!)}`)}`),
            ].join(" · ")}
          />
        </section>
  );

  // متجر لم يبدأ: زر واحد، لا أصفار ولا إعدادات
  if (PLAIN && isOwner && recent.length === 0 && locations.every((l) => l.isVirtual)) {
    return (
      <div className="space-y-5">
        <section className="space-y-4 rounded-[var(--radius-4xl)] bg-night p-6 shadow-card sm:p-10">
          <h2 className="text-2xl font-bold text-ink-900">أهلاً بك في {ctx.tenant.name}</h2>
          <p className="max-w-xl leading-relaxed text-ink-700">لا يوجد شيء تجهّزه. اكتب اسم ما تبيعه وسعره وبِعه، ويحفظ البرنامج الصنف والفاتورة والحساب وحده.</p>
          <Link href="/accounting/pos" className={`${btn("primary", "md")} min-h-14 w-full text-lg sm:w-auto sm:px-10`}>ابدأ البيع الآن</Link>
        </section>
        {settings.activatedAt || ALHADI ? null : (
          <More card label={`عملة المحل: ${currencyName(settings.baseCurrency)}`} hint="اضغط لتغييرها">
            <ActionForm action={saveAccountingSettingsAction} submitLabel="حفظ العملة">
              <input type="hidden" name="activate" value="1" />
              <Field label="العملة التي تبيع بها" hint="لا تتغير بعد أول فاتورة">
                <select name="baseCurrency" defaultValue={settings.baseCurrency} className={inputClass}>
                  {COMMON_CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                </select>
              </Field>
            </ActionForm>
          </More>
        )}
        {ALHADI ? null : <More card label="أريد التجربة على بيانات جاهزة" hint="للتعلم فقط">
          <SeedDemoCard db={ctx.db} tenantId={ctx.tenant.id} />
        </More>}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting" />

      {isOwner && locations.every((l) => l.isVirtual) ? (
        // متجر جديد: لا بيع بلا مكان تخرج منه البضاعة
        <div className="space-y-3">
          <SeedDemoCard db={ctx.db} tenantId={ctx.tenant.id} />
          <p className="text-sm text-ink-600">
            تريد البدء ببضاعتك أنت؟ <Link href="/accounting/pos" className="font-medium text-ink-900 underline">بِع الآن بالاسم والسعر</Link>، ويُحفظ كل صنف تبيعه وحده.
          </p>
        </div>
      ) : null}

      {!settings.activatedAt && !PLAIN ? (
        isOwner ? (
          <Card title="تفعيل المحاسبة" icon="receipt" description="دفاترك تعمل منذ البداية: كل حركة مخزون قُيّدت بقيمتها. اختر العملة الأساسية والمستوى ثم فعّل.">
            <ActionForm action={saveAccountingSettingsAction} submitLabel="تفعيل">
              <input type="hidden" name="activate" value="1" />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="العملة الأساسية" hint="تُثبَّت بعد أول فاتورة أو قيد يدوي">
                  <select name="baseCurrency" defaultValue={settings.baseCurrency} className={inputClass}>
                    {COMMON_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="مستوى الواجهة" hint="بسيط: فواتير وقبض ودفع وكشوف. متوسط: + الحسابات. متقدم: + القيود والإقفال">
                  <select name="uiLevel" defaultValue={settings.uiLevel} className={inputClass}>
                    {UI_LEVELS.map((l) => (
                      <option key={l} value={l}>
                        {UI_LEVEL_LABELS[l]}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </ActionForm>
          </Card>
        ) : (
          <Notice tone="info" title="بانتظار تفعيل المالك">
            يمكنك استخدام المحاسبة الآن؛ يؤكد المالك العملة الأساسية ({currencyName(settings.baseCurrency)}) عند التفعيل.
          </Notice>
        )
      ) : null}

      {ALHADI ? (
        <AlHadiHome db={ctx.db} tenantId={ctx.tenant.id} today={now} decimals={d} currency={settings.baseCurrency} boxes={boxes} receivable={Number(byKey("receivable"))} payable={Number(byKey("payable")) || 0} profit={Number(month.netProfit)} />
      ) : null}

      {ALHADI ? null : flow}

      {ALHADI ? null : (
        <nav aria-label="إجراءات سريعة" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { href: "/accounting/pos", title: "بيع سريع", hint: "نقطة البيع والباركود", tone: "bg-gold text-night" },
            { href: "/accounting/invoices", title: "فاتورة", hint: "بيع أو شراء، نقداً أو آجلاً", tone: "bg-paper text-ink-900" },
            { href: "/accounting/vouchers", title: "قبض أو صرف", hint: PLAIN ? "مال دخل أو خرج" : "سند للصندوق", tone: "bg-paper text-ink-900" },
            { href: "/accounting/quotes", title: "عرض سعر", hint: "يُرسل بواتساب", tone: "bg-paper text-ink-900" },
          ].map((a, i) => (
            <Link
              key={a.href}
              href={a.href}
              className={`group rounded-2xl p-4 shadow-card ring-1 ring-ink-900/[0.05] transition duration-200 hover:-translate-y-0.5 hover:shadow-lg ${a.tone}`}
            >
              <span className="block font-semibold">{a.title}</span>
              <span className={`block text-xs ${i === 0 ? "text-night/75" : "text-ink-500"}`}>{a.hint}</span>
            </Link>
          ))}
        </nav>
      )}

      {alerts.length ? (
        <ul className="space-y-2" aria-label="تنبيهات">
          {alerts.map((a) => (
            <li key={a.text}>
              <Link
                href={a.href}
                className={`flex items-center gap-3 rounded-2xl px-4 py-2.5 text-sm ring-1 transition hover:brightness-95 ${
                  a.tone === "rose" ? "bg-rose-50 text-rose-900 ring-rose-600/15" : a.tone === "amber" ? "bg-amber-50 text-amber-900 ring-amber-600/15" : "bg-sky-50 text-sky-900 ring-sky-600/15"
                }`}
              >
                <span aria-hidden="true" className={`size-2 rounded-full ${a.tone === "rose" ? "bg-rose-500" : a.tone === "amber" ? "bg-amber-500" : "bg-sky-500"}`} />
                {a.text}
                <span className="ms-auto text-xs opacity-60">عرض ←</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      <LowStockAlert rows={low} compact />

      {ALHADI ? flow : null}

      <MonthBars
        currency={settings.baseCurrency}
        months={perf.map((m) => ({ month: m.month, sales: Number(m.sales), expenses: Number(m.expenses), profit: Number(m.profit) }))}
      />

      <Card
        title="آخر الفواتير"
        icon="receipt"
        action={
          <Link href="/accounting/invoices" className={btn("secondary", "sm")}>
            كل الفواتير
          </Link>
        }
      >
        {recent.length === 0 ? (
          <EmptyState icon="receipt">لا فواتير بعد. ابدأ بفاتورة شراء أو بيع.</EmptyState>
        ) : (
          <DataTable head={["الرقم", "النوع", "الاسم", "التاريخ", "المبلغ", "المتبقي"]} label="آخر الفواتير">
            {recent.map((i) => (
              <tr key={i.id} className={table.row}>
                <td className={table.td}>
                  <Link href={`/accounting/invoices/${i.id}`} className="ltr-value font-medium text-brand-700 hover:underline">
                    {i.displayNumber}
                  </Link>
                </td>
                <td className={table.td}>{INVOICE_KIND_LABELS[i.kind]}</td>
                <td className={table.td}>{i.partyName ?? "نقدي"}</td>
                <td className={`${table.td} ltr-value`}>{i.date}</td>
                <td className={table.td}>
                  <Amount value={i.total} decimals={d} />
                </td>
                <td className={table.td}>
                  {Number(i.openAmount) > 0 ? <Badge tone="amber">{Number(i.openAmount).toLocaleString("en-US")}</Badge> : <Badge tone="emerald">مسدَّدة</Badge>}
                </td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
    </div>
  );
}

export default function AccountingPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="receipt" title={PLAIN ? "الرئيسية" : "المحاسبة"} description={PLAIN ? undefined : "الفواتير والذمم والصندوق والقوائم المالية — مرتبطة بالمخزون تلقائياً: كل بيع وشراء وجرد يُقيَّد بقيمته."} />
      <Suspense fallback={<Loading variant="stats" />}>
        <Overview />
      </Suspense>
    </div>
  );
}
