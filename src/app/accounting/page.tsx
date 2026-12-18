import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { COMMON_CURRENCIES } from "@/core/accounting/currency";
import { UI_LEVEL_LABELS, UI_LEVELS } from "@/core/accounting/types";
import { listAccounts } from "@/core/services/accounting/accounts";
import { INVOICE_KIND_LABELS, listInvoices } from "@/core/services/accounting/documents";
import { incomeStatement } from "@/core/services/accounting/statements";
import { saveAccountingSettingsAction } from "@/server/actions/accounting";
import { accountingGate } from "@/server/accounting-page";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, DataTable, Stat, StatStrip, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, Notice, PageHeader } from "@/components/ui/layout";
import { btn, inputClass } from "@/components/ui/styles";
import { AccountingTabs, Amount, GateNotice } from "@/components/accounting/shared";

export const metadata: Metadata = { title: "المحاسبة" };

async function Overview() {
  const gate = await accountingGate();
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const monthStart = new Date().toISOString().slice(0, 8) + "01";
  const [accounts, month, recent] = await Promise.all([
    listAccounts(ctx.db, ctx.tenant.id),
    incomeStatement(ctx.db, ctx.tenant.id, { from: monthStart }),
    listInvoices(ctx.db, ctx.tenant.id, { limit: 8 }),
  ]);
  const byKey = (k: string) => accounts.find((a) => a.systemKey === k)?.balance ?? "0";
  const cash = accounts.filter((a) => a.cashKind).reduce((s, a) => s + Number(a.balance), 0);
  const d = settings.decimals;

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting" />

      {!settings.activatedAt ? (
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
            يمكنك استخدام المحاسبة الآن؛ يؤكد المالك العملة الأساسية ({settings.baseCurrency}) عند التفعيل.
          </Notice>
        )
      ) : null}

      <StatStrip label="ملخص الحسابات">
        <Stat label="النقد في الصناديق والبنوك" value={<Amount value={cash} decimals={d} />} icon="receipt" tone="emerald" hint={settings.baseCurrency} />
        <Stat label="لنا على العملاء" value={<Amount value={byKey("receivable")} decimals={d} />} icon="members" hint="ذمم مدينة" />
        <Stat label="علينا للموردين" value={<Amount value={-Number(byKey("payable"))} decimals={d} />} icon="truck" hint="ذمم دائنة" />
        <Stat
          label="ربح هذا الشهر"
          value={<Amount value={month.netProfit} decimals={d} />}
          icon="report"
          tone={Number(month.netProfit) < 0 ? "rose" : "brand"}
          hint={`مبيعات صافية ${Number(month.netSales).toLocaleString("en-US")}`}
        />
      </StatStrip>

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
          <DataTable head={["الرقم", "النوع", "الطرف", "التاريخ", "المبلغ", "المتبقي"]} label="آخر الفواتير">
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
      <PageHeader icon="receipt" title="المحاسبة" description="الفواتير والذمم والصندوق والقوائم المالية — مرتبطة بالمخزون تلقائياً: كل بيع وشراء وجرد يُقيَّد بقيمته." />
      <Suspense fallback={<Loading variant="stats" />}>
        <Overview />
      </Suspense>
    </div>
  );
}
