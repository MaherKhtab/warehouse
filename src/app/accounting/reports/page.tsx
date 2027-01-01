import { More } from "@/components/ui/More";
import type { Metadata } from "next";
import { Suspense } from "react";
import { agingReport } from "@/core/services/accounting/documents";
import { trialBalance } from "@/core/services/accounting/reports";
import {
  balanceSheet,
  cashMovement,
  incomeStatement,
  inventoryByBranch,
  itemProfitability,
  uncostedItems,
  type StatementRow,
} from "@/core/services/accounting/statements";
import { today } from "@/core/services/accounting/shared";
import { accountingGate, levelAllows } from "@/server/accounting-page";
import { Field } from "@/components/ui/form";
import { Code, DataTable, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, Notice, PageHeader } from "@/components/ui/layout";
import { btn, inputClass } from "@/components/ui/styles";
import { getPaper } from "@/core/services/paper";
import { PrintBrand } from "@/components/ui/PrintBrand";
import { PrintPageButton } from "@/components/reports/PrintPageButton";
import { ALHADI, PLAIN } from "@/core/edition";
import { AccountingTabs, Amount, GateNotice } from "@/components/accounting/shared";

export const metadata: Metadata = { title: "التقارير المالية" };

type Search = Promise<Record<string, string | string[] | undefined>>;
const iso = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

function Rows({ rows, d }: { rows: readonly StatementRow[]; d: number }) {
  return (
    <>
      {rows.map((r) => (
        <tr key={r.accountId} className={table.row}>
          <td className={table.td}>
            {PLAIN ? null : <span className="ltr-value text-ink-400">{r.code} </span>}{r.name}
          </td>
          <td className={`${table.td} text-end`}>
            <Amount value={r.amount} decimals={d} tone="auto" />
          </td>
        </tr>
      ))}
    </>
  );
}

function Total({ label, value, d, strong }: { label: string; value: string; d: number; strong?: boolean }) {
  return (
    <tr className={`border-t border-ink-900/10 ${strong ? "font-bold" : "font-semibold"}`}>
      <td className={table.td}>{label}</td>
      <td className={`${table.td} text-end`}>
        <Amount value={value} decimals={d} tone="auto" />
      </td>
    </tr>
  );
}

async function ReportsContent({ searchParams }: { searchParams: Search }) {
  const gate = await accountingGate();
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const sp = await searchParams;
  const now = today(settings.timezone); // يوم المتجر لا يوم الخادم
  const from = iso(sp.from) ?? `${now.slice(0, 4)}-01-01`;
  const to = iso(sp.to) ?? now;
  const t = ctx.tenant.id;
  const full = levelAllows(settings.uiLevel, "standard");
  const [income, balance, cash, receivables, payables, profit, branches, uncosted, tb] = await Promise.all([
    incomeStatement(ctx.db, t, { from, to }),
    balanceSheet(ctx.db, t, to),
    cashMovement(ctx.db, t, { from, to }),
    agingReport(ctx.db, t, "receivable", to),
    agingReport(ctx.db, t, "payable", to),
    itemProfitability(ctx.db, t, { from, to }),
    inventoryByBranch(ctx.db, t, to),
    uncostedItems(ctx.db, t),
    full ? trialBalance(ctx.db, t, { from, to }) : null,
  ]);
  const d = settings.decimals;

  const simple = PLAIN && settings.uiLevel === "basic";
  const incomeCard = (
        <Card title={PLAIN ? "الربح والخسارة" : "قائمة الدخل"} icon="report" description={`${from} ← ${to}`}>
          <div className={table.wrap}>
            <table className={table.table}>
              <tbody>
                <Rows rows={income.income} d={d} />
                <Total label="صافي المبيعات" value={income.netSales} d={d} />
                <Total label="مجمل الربح (بعد تكلفة البضاعة)" value={income.grossProfit} d={d} />
                <Rows rows={income.expenses} d={d} />
                <Total label="صافي الربح" value={income.netProfit} d={d} strong />
              </tbody>
            </table>
          </div>
        </Card>
  );
  const balanceCard = (
        <Card title={PLAIN ? "ما تملكه وما عليك" : "الميزانية"} icon="shield" description={`كما في ${to}${balance.balanced ? "" : " — غير متوازنة!"}`}>
          <div className={table.wrap}>
            <table className={table.table}>
              <tbody>
                <Rows rows={balance.assets} d={d} />
                <Total label="مجموع الأصول" value={balance.totalAssets} d={d} strong />
                <Rows rows={balance.liabilities} d={d} />
                <Rows rows={balance.equity} d={d} />
                <tr className={table.row}>
                  <td className={table.td}>أرباح الفترة</td>
                  <td className={`${table.td} text-end`}>
                    <Amount value={balance.currentEarnings} decimals={d} tone="auto" />
                  </td>
                </tr>
                <Total label="الخصوم وحقوق الملكية" value={balance.totalLiabilitiesAndEquity} d={d} strong />
              </tbody>
            </table>
          </div>
        </Card>
  );
  const cashCard = (
        <Card title="حركة الصندوق والبنوك" icon="receipt">
          <DataTable head={["الحساب", "أول الفترة", "مقبوضات", "مدفوعات", "آخر الفترة"]} label="حركة الصندوق">
            {cash.map((c) => (
              <tr key={c.accountId} className={table.row}>
                <td className={table.td}>{c.name}</td>
                <td className={table.td}><Amount value={c.opening} decimals={d} /></td>
                <td className={table.td}><Amount value={c.received} decimals={d} /></td>
                <td className={table.td}><Amount value={c.paid} decimals={d} /></td>
                <td className={`${table.td} font-semibold`}><Amount value={c.closing} decimals={d} tone="auto" /></td>
              </tr>
            ))}
          </DataTable>
        </Card>
  );
  const branchesCard = (
        <Card title="قيمة المخزون لكل فرع" icon="stock">
          {branches.length === 0 ? (
            <EmptyState icon="stock">لا مخزون ذو قيمة.</EmptyState>
          ) : (
            <DataTable head={["الفرع", "القيمة"]} label="المخزون لكل فرع">
              {branches.map((b) => (
                <tr key={b.branchId ?? "none"} className={table.row}>
                  <td className={table.td}>{b.branchName ?? "في الطريق / عام"}</td>
                  <td className={table.td}><Amount value={b.value} decimals={d} /></td>
                </tr>
              ))}
            </DataTable>
          )}
        </Card>
  );
  const profitCard = (
      <Card title="ربحية الأصناف" icon="tag" description="صافي المبيعات مقابل التكلفة الفعلية للبضاعة المباعة">
        {profit.length === 0 ? (
          <EmptyState icon="tag">لا مبيعات بفواتير في الفترة.</EmptyState>
        ) : (
          <DataTable head={["الصنف", "الكمية", "صافي المبيعات", "التكلفة", "الربح", "النسبة"]} label="ربحية الأصناف">
            {profit.map((p) => (
              <tr key={p.variantId} className={table.row}>
                <td className={table.td}>{p.name} <Code muted>{p.sku}</Code></td>
                <td className={`${table.td} ltr-value`}>{Number(p.quantity)}</td>
                <td className={table.td}><Amount value={p.netSales} decimals={d} /></td>
                <td className={table.td}><Amount value={p.costOfSales} decimals={d} /></td>
                <td className={table.td}><Amount value={p.grossProfit} decimals={d} tone="auto" /></td>
                <td className={`${table.td} ltr-value`}>{p.marginPercent ? `${p.marginPercent}%` : "—"}</td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
  );
  const agesCards = (["receivable", "payable"] as const).map((k) => {
          const rows = k === "receivable" ? receivables : payables;
          return (
            <Card key={k} title={k === "receivable" ? "أعمار ديون العملاء" : "أعمار مستحقات الموردين"} icon="history">
              {rows.length === 0 ? (
                <EmptyState icon="history">لا مبالغ مفتوحة.</EmptyState>
              ) : (
                <DataTable head={["الاسم", "غير مستحق", "1–30", "31–60", "61–90", "+90", "المجموع"]} label="أعمار الذمم">
                  {rows.map((r) => (
                    <tr key={r.partyId} className={table.row}>
                      <td className={table.td}>{r.partyName}</td>
                      {[r.current, r.days1to30, r.days31to60, r.days61to90, r.over90].map((v, i) => (
                        <td key={i} className={table.td}>
                          {Number(v) ? <Amount value={v} decimals={d} /> : ""}
                        </td>
                      ))}
                      <td className={`${table.td} font-semibold`}><Amount value={r.total} decimals={d} /></td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </Card>
          );
        });

  return (
    <div className="space-y-6">
      <PrintBrand paper={ALHADI ? await getPaper(ctx.db, ctx.tenant.id) : null} />
      <div className="no-print space-y-4">
        <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/reports" />
        <form className="flex flex-wrap items-end gap-3" method="get">
          <Field label="من">
            <input type="date" name="from" defaultValue={from} className={`${inputClass} ltr-value`} />
          </Field>
          <Field label="إلى">
            <input type="date" name="to" defaultValue={to} className={`${inputClass} ltr-value`} />
          </Field>
          <button type="submit" className={btn("secondary")}>
            عرض
          </button>
          <PrintPageButton />
        </form>
      </div>

      {uncosted.length > 0 ? (
        <Notice tone="warning" title="أصناف في المخزون بلا تكلفة">
          {uncosted.map((u) => u.name).join("، ")} — قيمتها صفر في الدفاتر فيظهر ربح بيعها أكبر من الحقيقي. أدخل تكلفتها في الكتالوج أو مع الاستلام.
        </Notice>
      ) : null}

      {simple ? (
        <>
          {incomeCard}
          {profitCard}
          <More card label="تقارير أخرى" hint="الصندوق، والديون، وما تملكه وما عليك">
            {cashCard}
            {agesCards}
            {balanceCard}
            {branchesCard}
          </More>
        </>
      ) : (
        <>
          <div className="grid gap-6 xl:grid-cols-2 [&>*]:min-w-0">
            {incomeCard}
            {balanceCard}
            {cashCard}
            {branchesCard}
            {agesCards}
          </div>
          {profitCard}
        </>
      )}

      {tb ? (
        <Card title="ميزان المراجعة" icon="report" description={tb.balanced ? "متوازن" : "غير متوازن!"}>
          <DataTable head={["الحساب", "افتتاحي مدين", "افتتاحي دائن", "حركة مدين", "حركة دائن", "ختامي مدين", "ختامي دائن"]} label="ميزان المراجعة">
            {tb.rows.map((r) => (
              <tr key={r.accountId} className={table.row}>
                <td className={table.td}>
                  <span className="ltr-value text-ink-400">{r.code}</span> {r.name}
                </td>
                {[r.openingDebit, r.openingCredit, r.periodDebit, r.periodCredit, r.closingDebit, r.closingCredit].map((v, i) => (
                  <td key={i} className={table.td}>{Number(v) ? <Amount value={v} decimals={d} /> : ""}</td>
                ))}
              </tr>
            ))}
            <tr className="border-t border-ink-900/10 font-semibold">
              <td className={table.td}>المجموع</td>
              {[tb.totals.openingDebit, tb.totals.openingCredit, tb.totals.periodDebit, tb.totals.periodCredit, tb.totals.closingDebit, tb.totals.closingCredit].map((v, i) => (
                <td key={i} className={table.td}><Amount value={v} decimals={d} /></td>
              ))}
            </tr>
          </DataTable>
        </Card>
      ) : null}
    </div>
  );
}

export default function ReportsPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <div className="no-print">
        <PageHeader icon="report" title={PLAIN ? "الأرباح والتقارير" : "التقارير المالية"} description={PLAIN ? undefined : "الربح والخسارة، الميزانية، الصندوق، الذمم، وربحية كل صنف — من الدفاتر مباشرة."} />
      </div>
      <Suspense fallback={<Loading variant="stats" />}>
        <ReportsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
