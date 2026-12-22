// لوحة التقسيط داخل صفحة فاتورة البيع الآجلة: إنشاء الجدول، حالة كل قسط، تحصيل القسط بسند مخصص، وتذكير واتساب.
import { installmentReminder, whatsappLink } from "@/core/accounting/whatsapp";
import { INSTALLMENT_STATE_LABELS, type InstallmentPlan, type InstallmentState } from "@/core/services/accounting/installments";
import { cancelInstallmentPlanAction, createInstallmentPlanAction, postVoucherAction } from "@/server/actions/accounting";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { DataTable, table } from "@/components/ui/kit";
import { Card } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { Amount, StatusPill, WhatsAppLink } from "./shared";

const TONE: Readonly<Record<InstallmentState, "emerald" | "amber" | "rose" | "sky" | "neutral">> = {
  paid: "emerald",
  partial: "sky",
  due: "amber",
  overdue: "rose",
  upcoming: "neutral",
};

export function InstallmentsPanel({
  invoiceId,
  partyId,
  openAmount,
  plan,
  today,
  decimals,
  currency,
  storeName,
  cashAccounts,
}: {
  invoiceId: string;
  partyId: string;
  openAmount: string;
  plan: InstallmentPlan | null;
  today: string;
  decimals: number;
  currency: string;
  storeName: string;
  cashAccounts: readonly { id: string; name: string }[];
}) {
  if (!plan) {
    if (Number(openAmount) <= 0) return null;
    return (
      <Card
        title="تقسيط الفاتورة"
        icon="history"
        className="no-print"
        description={`المتبقي ${Number(openAmount).toLocaleString("en-US")} ${currency} يُقسَّم على أقساط شهرية أو أسبوعية. السداد بسند قبض مخصص للفاتورة.`}
      >
        <ActionForm action={createInstallmentPlanAction} submitLabel="إنشاء جدول الأقساط">
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="عدد الأقساط">
              <input name="count" type="number" min={1} max={120} defaultValue={6} className={`${inputClass} ltr-value`} />
            </Field>
            <Field label="الدورية">
              <select name="frequency" defaultValue="month" className={inputClass}>
                <option value="month">شهرية</option>
                <option value="week">أسبوعية</option>
              </select>
            </Field>
            <Field label="أول قسط">
              <input name="firstDue" type="date" required defaultValue={today} className={`${inputClass} ltr-value`} />
            </Field>
            <Field label="مبالغ مخصصة" hint="اختياري: 500, 300, 200">
              <input name="amounts" className={`${inputClass} ltr-value`} />
            </Field>
          </div>
          <Field label="ملاحظات">
            <input name="notes" className={inputClass} />
          </Field>
        </ActionForm>
      </Card>
    );
  }

  const msg = { storeName, currency, decimals };
  const next = plan.next;
  return (
    <Card
      title="جدول الأقساط"
      icon="history"
      className="no-print"
      description={`المقسّط ${Number(plan.total).toLocaleString("en-US")} · المسدَّد ${Number(plan.paid).toLocaleString("en-US")} · المتبقي ${Number(plan.remaining).toLocaleString("en-US")} ${currency}`}
      action={
        <ActionButton
          action={cancelInstallmentPlanAction}
          fields={{ planId: plan.id }}
          label="إعادة الجدولة"
          variant="ghost"
          size="xs"
          confirm="إلغاء جدول الأقساط الحالي لإنشاء جدول جديد على المتبقي؟"
        />
      }
    >
      <div className="h-2 overflow-hidden rounded-full bg-ink-900/5" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((Number(plan.paid) / Number(plan.total)) * 100)} aria-label="نسبة السداد">
        <div className="h-full rounded-full bg-gradient-to-l from-emerald-500 to-brand-500 transition-[width] duration-700" style={{ width: `${Math.min(100, (Number(plan.paid) / Number(plan.total)) * 100)}%` }} />
      </div>
      <DataTable head={["القسط", "الاستحقاق", "المبلغ", "المسدَّد", "المتبقي", "الحالة", ""]} label="الأقساط">
        {plan.installments.map((i) => (
          <tr key={i.seq} className={table.row}>
            <td className={`${table.td} ltr-value whitespace-nowrap`}>{i.seq}</td>
            <td className={`${table.td} ltr-value whitespace-nowrap`}>{i.dueDate}</td>
            <td className={table.td}>
              <Amount value={i.amount} decimals={decimals} />
            </td>
            <td className={table.td}>
              <Amount value={i.paid} decimals={decimals} />
            </td>
            <td className={table.td}>
              <Amount value={i.remaining} decimals={decimals} />
            </td>
            <td className={table.td}>
              <StatusPill tone={TONE[i.state]}>{INSTALLMENT_STATE_LABELS[i.state]}</StatusPill>
            </td>
            <td className={table.td}>
              {i.state !== "paid" && i.state !== "upcoming" ? (
                <WhatsAppLink
                  size="xs"
                  label="تذكير"
                  href={whatsappLink(
                    plan.partyPhone,
                    installmentReminder(msg, { partyName: plan.partyName, invoiceNumber: plan.invoiceNumber, seq: i.seq, dueDate: i.dueDate, remaining: i.remaining, overdue: i.state === "overdue" }),
                  )}
                />
              ) : null}
            </td>
          </tr>
        ))}
      </DataTable>
      {next ? (
        <div className="rounded-2xl bg-canvas p-4">
          <h3 className="mb-3 text-sm font-semibold text-ink-900">تحصيل القسط {next.seq}</h3>
          <ActionForm action={postVoucherAction} submitLabel="قبض وتخصيص للفاتورة">
            <input type="hidden" name="kind" value="receipt" />
            <input type="hidden" name="target" value={`party:${partyId}`} />
            <input type="hidden" name="invoiceId" value={invoiceId} />
            <input type="hidden" name="memo" value={`القسط ${next.seq} — ${plan.invoiceNumber}`} />
            <input type="hidden" name="idempotencyKey" value={`ui:${crypto.randomUUID()}`} />
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="المبلغ">
                <input name="amount" required inputMode="decimal" defaultValue={Number(next.remaining)} className={`${inputClass} ltr-value`} />
              </Field>
              <Field label="الصندوق">
                <select name="cashAccountId" defaultValue={cashAccounts[0]?.id ?? ""} className={inputClass}>
                  {cashAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="التاريخ">
                <input type="date" name="date" className={`${inputClass} ltr-value`} />
              </Field>
            </div>
          </ActionForm>
        </div>
      ) : (
        <p className="text-sm font-medium text-emerald-700">سُدّدت كل الأقساط.</p>
      )}
    </Card>
  );
}
