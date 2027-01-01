import { ALHADI, DESKTOP, PLAIN } from "@/core/edition";
import { More } from "@/components/ui/More";
import type { Metadata } from "next";
import { Suspense } from "react";
import { COMMON_CURRENCIES } from "@/core/accounting/currency";
import { UI_LEVEL_LABELS, UI_LEVELS } from "@/core/accounting/types";
import { listTaxRules } from "@/core/services/accounting/parties";
import { getTenantCustomization } from "@/core/services/customization";
import { TradeCard } from "@/components/desktop/TradeCard";
import { createTaxRuleAction, saveAccountingSettingsAction, setCashierModeAction, toggleTaxRuleAction } from "@/server/actions/accounting";
import { savePaperAction } from "@/server/actions/paper";
import { getPaper } from "@/core/services/paper";
import { templatesOpen } from "@/server/desktop";
import { accountingGate } from "@/server/accounting-page";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, DataTable, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { AccountingTabs, GateNotice } from "@/components/accounting/shared";

export const metadata: Metadata = { title: "إعدادات المحاسبة" };

const MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];

async function SettingsContent() {
  const gate = await accountingGate({ minRole: "owner" });
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const [taxes, customization, paper] = await Promise.all([listTaxRules(ctx.db, ctx.tenant.id), DESKTOP && (await templatesOpen()) ? getTenantCustomization(ctx.db, ctx.tenant.id) : null, ALHADI ? getPaper(ctx.db, ctx.tenant.id) : null]);
  const currencies = COMMON_CURRENCIES.some((c) => c.code === settings.baseCurrency)
    ? COMMON_CURRENCIES
    : [{ code: settings.baseCurrency, name: settings.baseCurrency }, ...COMMON_CURRENCIES];

  const rare = (
    <>
              <Field label="المنطقة الزمنية" hint="تحدد يوم قيد كل حركة">
                <input name="timezone" defaultValue={settings.timezone} className={`${inputClass} ltr-value`} />
              </Field>
              <Field label="بداية السنة المالية">
                <select name="fiscalYearStartMonth" defaultValue={String(settings.fiscalYearStartMonth)} className={inputClass}>
                  {MONTHS.map((m, i) => (
                    <option key={m} value={String(i + 1)}>
                      {m}
                    </option>
                  ))}
                </select>
              </Field>
    </>
  );
  const taxCard = (
        <Card title="الضرائب" icon="percent" description="النسبة ثابتة بعد الإنشاء (الفواتير تحفظ لقطة منها)؛ لتغييرها أنشئ قاعدة جديدة وأوقف القديمة.">
          {taxes.length === 0 ? (
            <EmptyState icon="percent">لا قواعد ضريبة؛ الفواتير بلا ضريبة.</EmptyState>
          ) : (
            <DataTable head={["القاعدة", "النطاق", "النسبة", "السعر", ""]} label="الضرائب">
              {taxes.map((t) => (
                <tr key={t.id} className={`${table.row} ${t.isActive ? "" : "opacity-50"}`}>
                  <td className={table.td}>
                    {t.name} <span className="ltr-value text-xs text-ink-400">{t.code}</span>
                  </td>
                  <td className={table.td}>{t.scope === "sales" ? "مبيعات" : "مشتريات"}</td>
                  <td className={`${table.td} ltr-value`}>{Number(t.rate)}%</td>
                  <td className={table.td}>{t.priceIncludesTax ? <Badge tone="sky">شامل</Badge> : <Badge>مضاف</Badge>}</td>
                  <td className={table.td}>
                    <ActionButton action={toggleTaxRuleAction} fields={{ id: t.id, active: t.isActive ? "0" : "1" }} label={t.isActive ? "إيقاف" : "تفعيل"} variant="ghost" size="xs" />
                  </td>
                </tr>
              ))}
            </DataTable>
          )}
          <ActionForm action={createTaxRuleAction} submitLabel="إضافة قاعدة">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="الاسم">
                <input name="name" required placeholder="ضريبة مبيعات" className={inputClass} />
              </Field>
              <Field label="الرمز">
                <input name="code" required placeholder="VAT10" className={`${inputClass} ltr-value`} />
              </Field>
              <Field label="النطاق">
                <select name="scope" defaultValue="sales" className={inputClass}>
                  <option value="sales">مبيعات</option>
                  <option value="purchase">مشتريات</option>
                </select>
              </Field>
              <Field label="النسبة %">
                <input name="rate" required inputMode="decimal" className={`${inputClass} ltr-value`} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="priceIncludesTax" value="1" /> السعر المُدخل يشمل الضريبة
            </label>
          </ActionForm>
        </Card>
  );

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/settings" />
      {DESKTOP ? null : <Card
        title={PLAIN ? "السماح للموظف بالبيع" : "وضع الكاشير"}
        icon="cart"
        description="يسمح للموظف ببيع البضاعة من «نقطة البيع» وقبض المبالغ من العملاء فقط — بلا مشتريات ولا مرتجعات ولا مصروفات ولا تقارير مالية."
        action={
          <ActionButton
            action={setCashierModeAction}
            fields={{ on: settings.cashierStaff ? "0" : "1" }}
            label={settings.cashierStaff ? "إيقاف وضع الكاشير" : "تفعيل وضع الكاشير"}
            variant={settings.cashierStaff ? "ghost" : "primary"}
          />
        }
      >
        <p className="text-sm text-ink-600">
          الحالة: <Badge tone={settings.cashierStaff ? "emerald" : "neutral"}>{settings.cashierStaff ? "مفعّل — الموظفون يبيعون ويقبضون" : "متوقف — البيع للمدير والمالك"}</Badge>
        </p>
      </Card>}
      <div className="grid gap-6 xl:grid-cols-2 [&>*]:min-w-0">
        {paper ? (
          <Card id="paper" title="على الورق المطبوع" icon="printer" description="تظهر مع اسم المركز أعلى الفواتير وكشوف الحساب وعروض الأسعار والتقارير.">
            <ActionForm action={savePaperAction} submitLabel="حفظ" resetOnSuccess={false}>
              <Field label="هاتف المركز"><input name="phone" maxLength={60} defaultValue={paper.phone} inputMode="tel" className={`${inputClass} ltr-value`} /></Field>
              <Field label="العنوان"><input name="address" maxLength={120} defaultValue={paper.address} className={inputClass} /></Field>
              <Field label="سطر أسفل الفاتورة" hint="مثل شروط التبديل. فارغ: «شكراً لتعاملكم معنا.»"><input name="note" maxLength={160} defaultValue={paper.note} className={inputClass} /></Field>
            </ActionForm>
          </Card>
        ) : null}
        <Card title="الإعدادات العامة" icon="setup">
          <ActionForm action={saveAccountingSettingsAction} submitLabel="حفظ" resetOnSuccess={false}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="مستوى الواجهة" hint={PLAIN ? "«بسيط» يكفي صاحب المحل. «متوسط» و«متقدم» للمحاسب" : "بسيط: فواتير وقبض ودفع وكشوف. متوسط: + الحسابات وميزان المراجعة. متقدم: + القيود والإقفال"}>
                <select name="uiLevel" defaultValue={settings.uiLevel} className={inputClass}>
                  {UI_LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {UI_LEVEL_LABELS[l]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={PLAIN ? "عملة المحل" : "العملة الأساسية"} hint={PLAIN ? "لا تتغير بعد أول فاتورة" : "تُثبَّت بعد أول فاتورة أو قيد يدوي"}>
                <select name="baseCurrency" defaultValue={settings.baseCurrency} className={inputClass}>
                  {currencies.filter((c) => !ALHADI || c.code === settings.baseCurrency).map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </Field>
              {PLAIN ? null : rare}
            </div>
            {PLAIN ? <More>{rare}</More> : null}
            {!settings.activatedAt ? <input type="hidden" name="activate" value="1" /> : null}
          </ActionForm>
        </Card>

        {PLAIN && taxes.length === 0 ? <More card label="أصدر فواتير بضريبة" hint="إن كنت لا تحتاجها فاتركها">{taxCard}</More> : taxCard}
        {customization ? <TradeCard customization={customization} /> : null}
      </div>
    </div>
  );
}

export default function AccountingSettingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="setup" title={PLAIN ? "الإعدادات" : "إعدادات المحاسبة"} description={PLAIN ? undefined : "مستوى الواجهة والعملة والضرائب — للمالك."} />
      <Suspense fallback={<Loading variant="split" />}>
        <SettingsContent />
      </Suspense>
    </div>
  );
}
