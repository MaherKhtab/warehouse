import { PLAIN } from "@/core/edition";
import { count } from "@/lib/arabic";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { chequeReminder, whatsappLink } from "@/core/accounting/whatsapp";
import { listAccounts } from "@/core/services/accounting/accounts";
import {
  CHEQUE_ACTION_LABELS,
  CHEQUE_STATUS_LABELS,
  chequeActions,
  chequeSummary,
  listCheques,
  type ChequeDirection,
  type ChequeStatus,
} from "@/core/services/accounting/cheques";
import { listParties } from "@/core/services/accounting/parties";
import { today } from "@/core/services/accounting/shared";
import { chequeActionAction, registerChequeAction } from "@/server/actions/accounting";
import { accountingGate } from "@/server/accounting-page";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { DataTable, Stat, StatStrip, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { ListFilter } from "@/components/ui/ListFilter";
import { btn, inputClass } from "@/components/ui/styles";
import { ChequePartyFields } from "@/components/accounting/TreasuryFields";
import { AccountingTabs, Amount, GateNotice, StatusPill, WhatsAppLink } from "@/components/accounting/shared";

export const metadata: Metadata = { title: "الشيكات" };

type Search = Promise<Record<string, string | string[] | undefined>>;

const STATUS_TONE: Readonly<Record<ChequeStatus, "emerald" | "amber" | "rose" | "sky" | "neutral" | "brand">> = {
  portfolio: "amber",
  deposited: "sky",
  cleared: "emerald",
  bounced: "rose",
  endorsed: "brand",
  issued: "amber",
  cancelled: "neutral",
};

async function ChequesContent({ searchParams }: { searchParams: Search }) {
  const gate = await accountingGate();
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const sp = await searchParams;
  const direction: ChequeDirection | undefined = sp.dir === "in" || sp.dir === "out" ? sp.dir : undefined;
  const all = sp.all === "1";
  const now = today(settings.timezone);
  const [cheques, summary, parties, accounts] = await Promise.all([
    listCheques(ctx.db, ctx.tenant.id, { direction, status: all ? undefined : "open" }),
    chequeSummary(ctx.db, ctx.tenant.id, now),
    listParties(ctx.db, ctx.tenant.id),
    listAccounts(ctx.db, ctx.tenant.id),
  ]);
  const banks = accounts.filter((a) => a.cashKind && a.isActive && !a.currency);
  const suppliers = parties.filter((p) => p.isActive && p.kind !== "customer");
  const d = settings.decimals;
  const msg = { storeName: ctx.tenant.name, currency: settings.baseCurrency, decimals: d };
  const link = (q: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ dir: direction, all: all ? "1" : undefined, ...q }).filter(([, v]) => v) as [string, string][]);
    return `/accounting/cheques${p.size ? `?${p}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/cheques" />
      <StatStrip label="ملخص الشيكات">
        <Stat label="في الحافظة (واردة)" value={<Amount value={summary.inPortfolio.amount} decimals={d} />} icon="receipt" tone="emerald" hint={count(summary.inPortfolio.count, "cheque")} />
        <Stat label="صادرة بانتظار الصرف" value={<Amount value={summary.outIssued.amount} decimals={d} />} icon="truck" hint={count(summary.outIssued.count, "cheque")} />
        <Stat label="تستحق خلال أسبوع" value={summary.dueThisWeek} icon="history" tone="brand" />
        <Stat label="متأخرة لم تُحسم" value={summary.overdue} icon="shield" tone={summary.overdue > 0 ? "rose" : "brand"} />
      </StatStrip>

      <div className="grid gap-6 xl:grid-cols-[1fr_24rem] [&>*]:min-w-0">
        <Card
          title="سجل الشيكات"
          icon="receipt"
          action={
            <nav className="flex flex-wrap gap-1 text-sm" aria-label="تصفية">
              {[
                [undefined, "الكل"],
                ["in", "واردة"],
                ["out", "صادرة"],
              ].map(([v, label]) => (
                <Link key={label} href={link({ dir: v })} className={`rounded-lg px-2.5 py-1 ${direction === v ? "bg-ink-900/5 font-semibold" : "text-ink-600"}`}>
                  {label}
                </Link>
              ))}
              <Link href={link({ all: all ? undefined : "1" })} className="rounded-lg px-2.5 py-1 text-brand-700 hover:underline">
                {all ? "المفتوحة فقط" : "مع المحسومة"}
              </Link>
            </nav>
          }
        >
          {cheques.length === 0 ? (
            <EmptyState icon="receipt">لا شيكات {all ? "" : "مفتوحة"} هنا.</EmptyState>
          ) : (
            <ListFilter label="ابحث في الشيكات" placeholder="الاسم أو رقم الشيك أو البنك" entries={cheques.map((c) => ({ key: c.id, name: c.partyName, codes: [c.chequeNumber, c.displayNumber], extra: [c.bankName, c.endorsedToName, CHEQUE_STATUS_LABELS[c.status]] }))}>
            <DataTable head={["الشيك", "الاسم", "الاستحقاق", "المبلغ", "الحالة", "إجراء"]} label="الشيكات">
              {cheques.map((c) => {
                const late = ["portfolio", "deposited", "issued"].includes(c.status) && c.dueDate < now;
                const actions = chequeActions(c.direction, c.status);
                return (
                  <tr key={c.id} data-key={c.id} className={table.row}>
                    <td className={table.td}>
                      <span className="ltr-value font-medium">{c.displayNumber}</span>
                      <span className="block text-xs text-ink-500">
                        {c.direction === "in" ? "وارد" : "صادر"} · رقم <span className="ltr-value">{c.chequeNumber}</span>
                        {c.bankName ? ` · ${c.bankName}` : ""}
                      </span>
                    </td>
                    <td className={table.td}>
                      {c.partyName}
                      {c.endorsedToName ? <span className="block text-xs text-ink-500">مُظهَّر إلى {c.endorsedToName}</span> : null}
                    </td>
                    <td className={`${table.td} ltr-value whitespace-nowrap ${late ? "font-semibold text-rose-700" : ""}`}>{c.dueDate}</td>
                    <td className={table.td}>
                      <Amount value={c.amount} decimals={d} />
                    </td>
                    <td className={table.td}>
                      <StatusPill tone={STATUS_TONE[c.status]}>{CHEQUE_STATUS_LABELS[c.status]}</StatusPill>
                    </td>
                    <td className={`${table.td} min-w-[15rem]`}>
                      {actions.length > 0 ? (
                        <details className="group">
                          <summary className={`${btn("secondary", "xs")} cursor-pointer list-none`}>إجراء</summary>
                          <div className="mt-2 space-y-2 rounded-xl bg-canvas p-3">
                            {actions.map((a) => (
                              <ActionForm key={a} action={chequeActionAction} submitLabel={CHEQUE_ACTION_LABELS[a]}>
                                <input type="hidden" name="chequeId" value={c.id} />
                                <input type="hidden" name="action" value={a} />
                                {a === "deposit" || a === "clear" ? (
                                  <select name="bankAccountId" defaultValue={c.bankAccountId ?? banks.find((b) => b.cashKind === "bank")?.id ?? banks[0]?.id ?? ""} className={inputClass} aria-label="البنك">
                                    {banks.map((b) => (
                                      <option key={b.id} value={b.id}>
                                        {b.name}
                                      </option>
                                    ))}
                                  </select>
                                ) : null}
                                {a === "endorse" ? (
                                  <select name="partyId" required defaultValue="" className={inputClass} aria-label="المورد">
                                    <option value="" disabled>
                                      المورد
                                    </option>
                                    {suppliers.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.name}
                                      </option>
                                    ))}
                                  </select>
                                ) : null}
                              </ActionForm>
                            ))}
                          </div>
                        </details>
                      ) : null}
                      {c.direction === "in" && (late || c.status === "bounced" || c.dueDate <= now) && c.status !== "cleared" && c.status !== "endorsed" ? (
                        <div className="mt-1">
                          <WhatsAppLink
                            size="xs"
                            label={c.status === "bounced" ? "إبلاغ بالارتجاع" : "تذكير"}
                            href={whatsappLink(c.partyPhone, chequeReminder(msg, { partyName: c.partyName, chequeNumber: c.chequeNumber, dueDate: c.dueDate, amount: c.amount, bounced: c.status === "bounced" }))}
                          />
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </DataTable>
            </ListFilter>
          )}
        </Card>

        <Card title="تسجيل شيك" icon="plus" description="الوارد ينقل الدين من العميل إلى «شيكات برسم التحصيل» حتى يُحصَّل. الصادر يسدد المورد حتى يُصرف من البنك." className="xl:sticky xl:top-20 xl:self-start">
          <ActionForm action={registerChequeAction} submitLabel="تسجيل الشيك">
            <input type="hidden" name="idempotencyKey" value={`ui:${crypto.randomUUID()}`} />
            <ChequePartyFields parties={parties.filter((p) => p.isActive).map((p) => ({ id: p.id, name: p.name, phone: p.phone, kind: p.kind }))} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="رقم الشيك">
                <input name="chequeNumber" required className={`${inputClass} ltr-value`} />
              </Field>
              <Field label="المبلغ">
                <input name="amount" required inputMode="decimal" className={`${inputClass} ltr-value`} />
              </Field>
              <Field label="تاريخ الاستحقاق">
                <input type="date" name="dueDate" required className={`${inputClass} ltr-value`} />
              </Field>
              <Field label="تاريخ الاستلام">
                <input type="date" name="issueDate" defaultValue={now} className={`${inputClass} ltr-value`} />
              </Field>
            </div>
            <Field label="البنك المسحوب عليه">
              <input name="bankName" className={inputClass} />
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

export default function ChequesPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <PageHeader
        icon="receipt"
        title="الشيكات"
        description={PLAIN ? "الشيكات التي استلمتها أو أعطيتها، ومتى تستحق." : "حافظة الشيكات المؤجلة: تذكير قبل الاستحقاق، إيداع وتحصيل وارتجاع، وتظهير شيك العميل لمورد — وكل خطوة قيد محاسبي تلقائي."}
      />
      <Suspense fallback={<Loading variant="split" />}>
        <ChequesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
