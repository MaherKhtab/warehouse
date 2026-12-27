import type { Metadata } from "next";
import { Suspense } from "react";
import { listLocations } from "@/core/services/locations";
import { hasRole } from "@/core/services/memberships";
import { listCycleCounts } from "@/core/services/operations";
import { closeCycleCountAction, createCycleCountAction, submitCountAction } from "@/server/actions/wms";
import { getFeatures, requireStore } from "@/server/auth/session";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Code, Qty } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { FeatureLocked, LocationSelect, formatDate } from "@/components/wms/common";

export const metadata: Metadata = { title: "الجرد الدوري" };

async function CountsContent() {
  const ctx = await requireStore();
  if (!(await getFeatures()).has("cycle_counts")) return <FeatureLocked feature="cycle_counts" />;
  const canManage = hasRole(ctx.role, "manager");
  const [counts, all] = await Promise.all([listCycleCounts(ctx.db, ctx.tenant.id), listLocations(ctx.db, ctx.tenant.id)]);
  const locations = all.map((l) => ({ id: l.id, path: l.path, name: l.name, isVirtual: l.isVirtual, onHold: l.onHold }));

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem] [&>*]:min-w-0">
      <div className="space-y-4">
        {counts.length === 0 ? (
          <Card>
            <EmptyState icon="history">لا توجد عمليات جرد.</EmptyState>
          </Card>
        ) : (
          counts.map((c) => {
            const done = c.lines.filter((l) => l.counted !== null).length;
            return (
              <Card
                key={c.id}
                title={`جرد ${c.reference}`}
                icon="history"
                description={`${c.scope} · مجدول ${formatDate(c.scheduledOn)} · ${done}/${c.lines.length} معدود`}
                action={
                  c.status === "open" ? (
                    canManage ? (
                      <ActionButton action={closeCycleCountAction} fields={{ countId: c.id }} label="إغلاق وتسوية الفروق" variant="primary" confirm="تُسجَّل الفروق كحركات جرد في الدفتر. متابعة؟" />
                    ) : (
                      <Badge tone="sky" dot>مفتوح</Badge>
                    )
                  ) : (
                    <Badge tone="emerald" dot>مُغلق ومُسوّى</Badge>
                  )
                }
              >
                <ul className="-mx-5 divide-y divide-ink-900/5 border-t border-ink-900/5">
                  {c.lines.map((l) => {
                    const diff = l.counted === null ? null : l.counted - l.expected;
                    return (
                      <li key={l.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm">
                        <Code muted>{l.path}</Code>
                        <Code>{l.sku}</Code>
                        <span className="min-w-0 flex-1 basis-44 truncate text-ink-700">{l.name}</span>
                        {l.lotCode ? <Badge tone="violet">{l.lotCode}</Badge> : null}
                        <span className="text-xs text-ink-500">
                          المتوقع <Qty value={l.expected} className="font-medium text-ink-800" />
                        </span>
                        {diff !== null ? (
                          <Badge tone={diff === 0 ? "emerald" : diff < 0 ? "rose" : "sky"}>{diff === 0 ? "مطابق" : `فرق ${diff > 0 ? "+" : ""}${diff}`}</Badge>
                        ) : null}
                        {c.status === "open" ? (
                          <ActionForm action={submitCountAction} submitLabel="حفظ" className="flex items-center gap-2" resetOnSuccess={false}>
                            <input type="hidden" name="lineId" value={l.id} />
                            <input
                              name="counted"
                              required
                              inputMode="decimal"
                              defaultValue={l.counted ?? ""}
                              aria-label={`العدد الفعلي ${l.sku} في ${l.path}`}
                              className={`${inputClass.replace("w-full", "w-24")} ltr-value py-1.5`}
                            />
                          </ActionForm>
                        ) : (
                          <Qty value={l.counted ?? l.expected} className="font-semibold" />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            );
          })
        )}
      </div>
      {canManage ? (
        <Card title="جرد جديد" icon="plus" description="لرف (مع ما تحته) أو فئة كاملة، دون إيقاف العمل" className="lg:sticky lg:top-20 lg:self-start">
          <ActionForm action={createCycleCountAction} submitLabel="إنشاء الجرد">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="رقم الجرد">
                <input name="reference" required placeholder="CC-2001" className={`${inputClass} ltr-value`} />
              </Field>
              <Field label="التاريخ">
                <input name="scheduledOn" type="date" className={`${inputClass} ltr-value`} />
              </Field>
            </div>
            <LocationSelect locations={locations} required={false} label="الموقع" />
            <Field label="أو الفئة">
              <input name="category" placeholder="مثل: معدات السلامة" className={inputClass} />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}

export default function CountsPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="history" title="الجرد الدوري المستمر" description="جرد رف أو فئة في أي وقت؛ الإغلاق يسوّي الفروق تلقائياً كحركات جرد في الدفتر." />
      <Suspense fallback={<Loading variant="split" />}>
        <CountsContent />
      </Suspense>
    </div>
  );
}
