import type { Metadata } from "next";
import { Suspense } from "react";
import { listClients, listStatements, previewCharges, type ChargeSheet } from "@/core/services/billing3pl";
import { listTemplates } from "@/core/services/catalog";
import { DomainError } from "@/core/db/errors";
import { assignClientAction, createClientAction, issueStatementAction, setRatesAction } from "@/server/actions/enterprise";
import { requestTime } from "@/server/clock";
import { getFeatures, requireStore } from "@/server/auth/session";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Code, DataTable, Stat, StatStrip, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, Notice, PageHeader } from "@/components/ui/layout";
import { btn, inputClass } from "@/components/ui/styles";
import { FeatureLocked, formatDate } from "@/components/wms/common";

export const metadata: Metadata = { title: "فوترة 3PL" };

type Search = Promise<Record<string, string | string[] | undefined>>;
const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function RateFields({ d }: { d?: { storageUnitDay: number; perReceiptLine: number; perPickLine: number; perPackage: number; currency: string } | null }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Field label="تخزين / وحدة / يوم">
        <input name="storageUnitDay" inputMode="decimal" defaultValue={d?.storageUnitDay ?? ""} placeholder="0.05" className={`${inputClass} ltr-value`} />
      </Field>
      <Field label="لكل سطر استلام">
        <input name="perReceiptLine" inputMode="decimal" defaultValue={d?.perReceiptLine ?? ""} placeholder="2" className={`${inputClass} ltr-value`} />
      </Field>
      <Field label="لكل سطر تجهيز">
        <input name="perPickLine" inputMode="decimal" defaultValue={d?.perPickLine ?? ""} placeholder="1.5" className={`${inputClass} ltr-value`} />
      </Field>
      <Field label="لكل كرتونة">
        <input name="perPackage" inputMode="decimal" defaultValue={d?.perPackage ?? ""} placeholder="3" className={`${inputClass} ltr-value`} />
      </Field>
      <Field label="العملة">
        <input name="currency" defaultValue={d?.currency ?? "SAR"} maxLength={3} className={`${inputClass} ltr-value uppercase`} />
      </Field>
    </div>
  );
}

async function BillingContent({ searchParams }: { searchParams: Search }) {
  const ctx = await requireStore("manager");
  if (!(await getFeatures()).has("billing")) return <FeatureLocked feature="billing" />;
  const sp = await searchParams;
  const [clients, statements, templates] = await Promise.all([listClients(ctx.db, ctx.tenant.id), listStatements(ctx.db, ctx.tenant.id), listTemplates(ctx.db, ctx.tenant.id)]);
  const now = new Date(requestTime());
  const firstOfMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const tomorrow = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
  const from = typeof sp.from === "string" && DATE_RE.test(sp.from) ? sp.from : firstOfMonth;
  const to = typeof sp.to === "string" && DATE_RE.test(sp.to) ? sp.to : tomorrow;
  const clientId = typeof sp.client === "string" ? sp.client : clients.find((c) => c.rates)?.id;
  let sheet: ChargeSheet | null = null;
  let sheetError: string | null = null;
  if (clientId) {
    try {
      sheet = await previewCharges(ctx.db, ctx.tenant.id, clientId, from, to);
    } catch (e) {
      sheetError = e instanceof DomainError ? e.message : "تعذر حساب الرسوم";
    }
  }
  const client = clients.find((c) => c.id === clientId);

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص الفوترة">
        <Stat icon="members" tone="brand" label="العملاء" value={clients.length} />
        <Stat icon="catalog" label="منتجات مملوكة لعملاء" value={clients.reduce((n, c) => n + c.products, 0)} />
        <Stat icon="receipt" label="كشوف صادرة" value={statements.length} />
        <Stat icon="tag" tone="emerald" label={`مستحق الفترة${client ? ` · ${client.code}` : ""}`} value={sheet ? money(sheet.total) : "—"} />
      </StatStrip>

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card title="معاينة الرسوم" icon="receipt" description="محسوبة من الدفتر مباشرة: أيام-الوحدة = رصيد نهاية كل يوم في المواقع الفعلية مجموعاً على الفترة">
            {clients.length === 0 ? (
              <EmptyState icon="members">أضف عميلاً أولاً واربط منتجاته به.</EmptyState>
            ) : (
              <>
                <form method="get" className="flex flex-wrap items-end gap-2">
                  <Field label="العميل">
                    <select name="client" defaultValue={clientId} className={inputClass}>
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} — {c.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="من">
                    <input type="date" name="from" defaultValue={from} className={`${inputClass} ltr-value`} />
                  </Field>
                  <Field label="إلى (غير شامل)">
                    <input type="date" name="to" defaultValue={to} className={`${inputClass} ltr-value`} />
                  </Field>
                  <button className={btn("secondary", "sm")}>احسب</button>
                </form>
                {sheetError ? <Notice tone="warning">{sheetError}</Notice> : null}
                {sheet ? (
                  <>
                    <DataTable head={["البند", "الكمية", "السعر", "المبلغ"]} label="بنود الرسوم">
                      {sheet.lines.map((l) => (
                        <tr key={l.code} className={table.row}>
                          <td className={table.td}>{l.label}</td>
                          <td className={table.td}>
                            <span className="ltr-value tabular-nums">{l.quantity.toLocaleString("en-US")}</span> <span className="text-xs text-ink-500">{l.unit}</span>
                          </td>
                          <td className={`${table.td} ltr-value tabular-nums`}>{l.rate}</td>
                          <td className={`${table.td} ltr-value font-semibold tabular-nums`}>{money(l.amount)}</td>
                        </tr>
                      ))}
                      <tr className="bg-ink-50/80">
                        <td className={`${table.td} font-semibold`} colSpan={3}>
                          الإجمالي
                        </td>
                        <td className={`${table.td} ltr-value text-base font-bold tabular-nums`}>
                          {money(sheet.total)} {sheet.currency}
                        </td>
                      </tr>
                    </DataTable>
                    <ActionForm action={issueStatementAction} submitLabel="أصدر الكشف (نهائي)" className="flex flex-wrap items-center gap-3">
                      <input type="hidden" name="clientId" value={sheet.clientId} />
                      <input type="hidden" name="from" value={from} />
                      <input type="hidden" name="to" value={to} />
                      <p className="text-xs text-ink-500">الكشف لقطة للإلحاق فقط: لا يُعدَّل ولا يُحذف، ومرة واحدة لكل فترة.</p>
                    </ActionForm>
                  </>
                ) : null}
              </>
            )}
          </Card>

          <Card title="الكشوف الصادرة" icon="history">
            {statements.length === 0 ? (
              <EmptyState icon="receipt">لا كشوف بعد.</EmptyState>
            ) : (
              <DataTable head={["العميل", "الفترة", "الإجمالي", "صدر"]} label="الكشوف">
                {statements.map((s) => (
                  <tr key={s.id} className={table.row}>
                    <td className={table.td}>
                      <Code muted>{s.clientCode}</Code> {s.clientName}
                    </td>
                    <td className={`${table.td} ltr-value whitespace-nowrap text-xs`}>
                      {s.periodStart} → {s.periodEnd}
                    </td>
                    <td className={`${table.td} ltr-value font-semibold tabular-nums`}>
                      {money(s.total)} {s.currency}
                    </td>
                    <td className={table.td}>{formatDate(s.issuedAt)}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </Card>
        </div>

        <div className="space-y-6 lg:sticky lg:top-20 lg:self-start">
          <Card title="العملاء وأسعارهم" icon="members">
            <ul className="space-y-3">
              {clients.map((c) => (
                <li key={c.id} className="space-y-2 rounded-xl bg-ink-50/70 p-3 ring-1 ring-ink-900/5">
                  <p className="flex items-center gap-2 text-sm">
                    <Code>{c.code}</Code> <span className="min-w-0 flex-1 truncate">{c.name}</span> <Badge>{c.products} منتج</Badge>
                  </p>
                  <details className="text-sm">
                    <summary className="cursor-pointer text-xs text-ink-600">الأسعار</summary>
                    <ActionForm action={setRatesAction} submitLabel="حدّث الأسعار" className="mt-2 space-y-2">
                      <input type="hidden" name="clientId" value={c.id} />
                      <RateFields d={c.rates} />
                    </ActionForm>
                  </details>
                </li>
              ))}
            </ul>
            <details className="border-t border-ink-900/5 pt-3">
              <summary className="cursor-pointer text-sm font-medium">عميل جديد</summary>
              <ActionForm action={createClientAction} submitLabel="أضف العميل" className="mt-3 space-y-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="الرمز">
                    <input name="code" required placeholder="ACME" className={`${inputClass} ltr-value uppercase`} />
                  </Field>
                  <Field label="الاسم">
                    <input name="name" required className={inputClass} />
                  </Field>
                </div>
                <RateFields />
              </ActionForm>
            </details>
          </Card>
          {clients.length > 0 ? (
            <Card title="ملكية المنتجات" icon="catalog" description="الرسوم تُحسب على منتجات العميل فقط">
              <ActionForm action={assignClientAction} submitLabel="اربط">
                <Field label="المنتج">
                  <select name="templateId" required className={inputClass}>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="العميل">
                  <select name="clientId" className={inputClass}>
                    <option value="">— بلا عميل (ملك المستودع) —</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </ActionForm>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function BillingPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <PageHeader icon="receipt" title="فوترة 3PL" description="لمزودي الخدمات اللوجستية: عملاء يملكون بضاعتهم في مستودعك، ورسوم تخزين وحركة تُحسب من الدفتر لا يدوياً." />
      <Suspense fallback={<Loading variant="split" />}>
        <BillingContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
