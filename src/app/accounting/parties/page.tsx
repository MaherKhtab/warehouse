import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listParties } from "@/core/services/accounting/parties";
import { createPartyAction } from "@/server/actions/accounting";
import { accountingGate } from "@/server/accounting-page";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, DataTable, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { ListFilter } from "@/components/ui/ListFilter";
import { inputClass } from "@/components/ui/styles";
import { VoiceParty } from "@/components/voice/VoiceParties";
import { PLAIN } from "@/core/edition";
import { More } from "@/components/ui/More";
import { AccountingTabs, Amount, GateNotice, PartyBalance } from "@/components/accounting/shared";

export const metadata: Metadata = { title: "العملاء والموردون" };

const KIND = { customer: "عميل", supplier: "مورد", both: "عميل ومورد" } as const;

async function PartiesContent() {
  const gate = await accountingGate();
  if (!gate.ok) return <GateNotice gate={gate} />;
  const { ctx, settings, isOwner } = gate;
  const parties = await listParties(ctx.db, ctx.tenant.id);
  const d = settings.decimals;
  // رمز مقترح للطرف التالي، فلا يحتاج من يضيف بالصوت أن يكتب شيئاً
  const nextCode = `C-${String(Math.max(0, ...parties.map((p) => Number(/^C-(\d{1,9})$/.exec(p.code)?.[1] ?? 0))) + 1).padStart(3, "0")}`;

  return (
    <div className="space-y-6">
      <AccountingTabs level={settings.uiLevel} isOwner={isOwner} current="/accounting/parties" />
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem] [&>*]:min-w-0">
        <Card title="الأسماء والأرصدة" icon="members" description="«عليه» دين لك تحصّله، و«له» دين عليك تسدّده.">
          {parties.length === 0 ? (
            <EmptyState icon="members">لا عملاء ولا موردين بعد.</EmptyState>
          ) : (
            <ListFilter
              label="ابحث عن زبون أو مورد"
              placeholder="ابحث بالاسم أو الهاتف، أو قله"
              entries={parties.map((p) => ({ key: p.id, name: p.name, codes: [p.phone, p.code], extra: [KIND[p.kind]] }))}
            >
            <DataTable head={["الاسم", "النوع", "الهاتف", "حد الدين", "الرصيد"]} label="العملاء والموردون">
              {parties.map((p) => (
                <tr key={p.id} data-key={p.id} className={table.row}>
                  <td className={table.td}>
                    <Link href={`/accounting/parties/${p.id}`} className="font-medium text-brand-700 hover:underline">
                      {p.name}
                    </Link>{" "}
                    <span className="ltr-value text-xs text-ink-400">{p.code}</span>
                    {!p.isActive ? <Badge tone="neutral">موقوف</Badge> : null}
                  </td>
                  <td className={table.td}>{KIND[p.kind]}</td>
                  <td className={`${table.td} ltr-value`}>{p.phone ?? "—"}</td>
                  <td className={table.td}>{p.creditLimit ? <Amount value={p.creditLimit} decimals={d} /> : "—"}</td>
                  <td className={table.td}>
                    <PartyBalance value={p.balance} decimals={d} />
                  </td>
                </tr>
              ))}
            </DataTable>
            </ListFilter>
          )}
        </Card>

        <Card title="زبون أو مورد جديد" icon="plus" className="xl:sticky xl:top-20 xl:self-start">
          <ActionForm action={createPartyAction} submitLabel="إضافة">
            <VoiceParty />
            <div className={`grid gap-3 ${PLAIN ? "" : "sm:grid-cols-2"}`}>
              <Field label="النوع">
                <select name="kind" defaultValue="customer" className={inputClass}>
                  <option value="customer">عميل</option>
                  <option value="supplier">مورد</option>
                  <option value="both">عميل ومورد</option>
                </select>
              </Field>
              {PLAIN ? <input type="hidden" name="code" value={nextCode} /> : (
                <Field label="الرمز" hint="حروف لاتينية وأرقام">
                  <input name="code" required defaultValue={nextCode} className={`${inputClass} ltr-value`} />
                </Field>
              )}
            </div>
            <Field label="الاسم">
              <input name="name" required className={inputClass} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="الهاتف">
                <input name="phone" inputMode="tel" className={`${inputClass} ltr-value`} />
              </Field>
              {PLAIN ? null : (
                <Field label="الرقم الضريبي">
                  <input name="taxNumber" className={`${inputClass} ltr-value`} />
                </Field>
              )}
              <Field label="حد الدين" hint="أقصى ما يُباع له على الحساب. فارغ: بلا حد">
                <input name="creditLimit" inputMode="decimal" className={`${inputClass} ltr-value`} />
              </Field>
              {PLAIN ? null : (
                <Field label="مهلة السداد بالأيام">
                  <input name="paymentTermsDays" inputMode="numeric" placeholder="0" className={`${inputClass} ltr-value`} />
                </Field>
              )}
            </div>
            {PLAIN ? (
              <More>
                <Field label="مهلة السداد بالأيام" hint="بعدها يظهر الدين متأخراً">
                  <input name="paymentTermsDays" inputMode="numeric" placeholder="0" className={`${inputClass} ltr-value`} />
                </Field>
                <Field label="الرقم الضريبي">
                  <input name="taxNumber" className={`${inputClass} ltr-value`} />
                </Field>
              </More>
            ) : null}
          </ActionForm>
        </Card>
      </div>
    </div>
  );
}

export default function PartiesPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="members" title={PLAIN ? "الزبائن والموردون" : "العملاء والموردون"} description="من لنا عليه ومن علينا له، وكشف حساب كامل لكل طرف." />
      <Suspense fallback={<Loading variant="split" />}>
        <PartiesContent />
      </Suspense>
    </div>
  );
}
