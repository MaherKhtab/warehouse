import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ACCOUNT_TYPE_LABELS } from "@/core/accounting/types";
import { listAccounts } from "@/core/services/accounting/accounts";
import { createAccountAction, setAccountActiveAction } from "@/server/actions/accounting";
import { accountingGate } from "@/server/accounting-page";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, DataTable, table } from "@/components/ui/kit";
import { Card, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { AccountingTabs, Amount, GateNotice } from "@/components/accounting/shared";

export const metadata: Metadata = { title: "شجرة الحسابات" };

async function AccountsContent() {
  const gate = await accountingGate({ minLevel: "standard" });
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const accounts = await listAccounts(ctx.db, ctx.tenant.id, { includeInactive: true });
  const groups = accounts.filter((a) => a.isGroup && a.isActive);
  const d = settings.decimals;

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/accounts" />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem] [&>*]:min-w-0">
        <Card title="شجرة الحسابات" icon="folder" description="الرصيد بطبيعة الحساب؛ الحساب التجميعي يجمع ما تحته. الحسابات الرقابية تُرحّلها المستندات فقط.">
          <DataTable head={["الرمز", "الحساب", "النوع", "الرصيد", ""]} label="شجرة الحسابات">
            {accounts.map((a) => (
              <tr key={a.id} className={`${table.row} ${a.isActive ? "" : "opacity-50"}`}>
                <td className={`${table.td} ltr-value text-ink-500`}>{a.code}</td>
                <td className={table.td}>
                  <span style={{ paddingInlineStart: `${a.depth * 1.25}rem` }} className={a.isGroup ? "font-semibold" : ""}>
                    {a.isGroup ? (
                      a.name
                    ) : (
                      <Link href={`/accounting/accounts/${a.id}`} className="hover:text-brand-700 hover:underline">
                        {a.name}
                      </Link>
                    )}
                  </span>
                  {!a.allowManual ? <span className="ms-2"><Badge tone="violet">رقابي</Badge></span> : null}
                  {a.cashKind ? <span className="ms-2"><Badge tone="emerald">{a.cashKind === "cash" ? "صندوق" : "بنك"}</Badge></span> : null}
                </td>
                <td className={`${table.td} text-ink-500`}>{ACCOUNT_TYPE_LABELS[a.type]}</td>
                <td className={`${table.td} ${a.isGroup ? "font-semibold" : ""}`}>
                  {Number(a.balance) ? <Amount value={a.balance} decimals={d} tone="auto" /> : <span className="text-ink-300">—</span>}
                </td>
                <td className={table.td}>
                  {isOwner && !a.systemKey ? (
                    <ActionButton
                      action={setAccountActiveAction}
                      fields={{ id: a.id, active: a.isActive ? "0" : "1" }}
                      label={a.isActive ? "إيقاف" : "تفعيل"}
                      variant="ghost"
                      size="xs"
                    />
                  ) : null}
                </td>
              </tr>
            ))}
          </DataTable>
        </Card>

        {isOwner ? (
          <Card title="حساب جديد" icon="plus" description="تحت حساب تجميعي؛ الرمز يبدأ برمز الأب (تحت 112 ← 1121)." className="xl:sticky xl:top-20 xl:self-start">
            <ActionForm action={createAccountAction} submitLabel="إضافة الحساب">
              <Field label="تحت">
                <select name="parentId" required className={inputClass}>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.code} — {g.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="الرمز">
                  <input name="code" required inputMode="numeric" className={`${inputClass} ltr-value`} />
                </Field>
                <Field label="نقدي؟">
                  <select name="cashKind" defaultValue="" className={inputClass}>
                    <option value="">لا</option>
                    <option value="cash">صندوق</option>
                    <option value="bank">بنك</option>
                  </select>
                </Field>
              </div>
              <Field label="الاسم">
                <input name="name" required className={inputClass} />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="isGroup" value="1" /> حساب تجميعي (تُضاف تحته حسابات)
              </label>
            </ActionForm>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

export default function AccountsPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="folder" title="شجرة الحسابات" description="الأصول والخصوم وحقوق الملكية والإيرادات والمصروفات، بترميز هرمي." />
      <Suspense fallback={<Loading variant="table" />}>
        <AccountsContent />
      </Suspense>
    </div>
  );
}
