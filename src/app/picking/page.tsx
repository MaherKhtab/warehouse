import type { Metadata } from "next";
import { Suspense } from "react";
import { listStockableVariants } from "@/core/services/catalog";
import { listPickLists } from "@/core/services/operations";
import { confirmPickAction, createPickListAction } from "@/server/actions/wms";
import { getFeatures, requireStore } from "@/server/auth/session";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Code, Qty, Stat, StatStrip } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { FeatureLocked, LineRows } from "@/components/wms/common";

export const metadata: Metadata = { title: "التجهيز" };

async function PickingContent() {
  const ctx = await requireStore();
  if (!(await getFeatures()).has("picking")) return <FeatureLocked feature="picking" />;
  const [lists, variants] = await Promise.all([listPickLists(ctx.db, ctx.tenant.id), listStockableVariants(ctx.db, ctx.tenant.id)]);
  const open = lists.filter((l) => l.status === "open");

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص التجهيز">
        <Stat icon="scan" tone="brand" label="قوائم مفتوحة" value={open.length} />
        <Stat icon="locations" label="مواقع للزيارة" value={open.reduce((n, l) => n + new Set(l.lines.filter((x) => !x.pickedAt).map((x) => x.path)).size, 0)} />
        <Stat icon="box" label="سطور متبقية" value={open.reduce((n, l) => n + l.lines.filter((x) => !x.pickedAt).length, 0)} />
        <Stat icon="shield" tone="emerald" label="قوائم مكتملة" value={lists.length - open.length} />
      </StatStrip>
      <div className="grid gap-6 lg:grid-cols-[1fr_24rem] [&>*]:min-w-0">
        <div className="space-y-4">
          {lists.length === 0 ? (
            <Card>
              <EmptyState icon="scan">لا توجد قوائم تجهيز.</EmptyState>
            </Card>
          ) : (
            lists.map((p) => {
              const picked = p.lines.filter((l) => l.pickedAt).length;
              const ratio = p.lines.length ? picked / p.lines.length : 0;
              return (
                <Card
                  key={p.id}
                  title={`قائمة ${p.reference} · طلب ${p.orderRef}`}
                  icon="scan"
                  description={`سياسة ${p.policy === "fefo" ? "FEFO (الأقرب انتهاءً أولاً)" : "FIFO (الأقدم دخولاً أولاً)"} · المسار مرتب حسب الرفوف`}
                  action={p.status === "picked" ? <Badge tone="emerald" dot>مكتملة</Badge> : <Badge tone="brand" dot>{picked}/{p.lines.length}</Badge>}
                >
                  <div className="h-1.5 overflow-hidden rounded-full bg-ink-100">
                    <div className="meter-fill h-full rounded-full bg-gradient-to-l from-brand-300 to-brand-500 rtl:origin-right ltr:origin-left" style={{ transform: `scaleX(${ratio})` }} />
                  </div>
                  <ol className="space-y-2">
                    {p.lines.map((l) => (
                      <li
                        key={l.id}
                        className={`flex flex-wrap items-center gap-3 rounded-xl px-3 py-2.5 ring-1 transition-colors ${
                          l.pickedAt ? "bg-emerald-50/60 ring-emerald-600/10" : "bg-white ring-ink-900/10"
                        }`}
                      >
                        <span className={`flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${l.pickedAt ? "bg-emerald-600 text-white" : "bg-ink-900 text-brand-300"}`}>
                          {l.pickedAt ? "✓" : l.sequence}
                        </span>
                        <Code>{l.path}</Code>
                        <span className="min-w-0 flex-1 truncate text-sm">
                          <Code muted>{l.sku}</Code> {l.name}
                        </span>
                        {l.lotCode ? <Badge tone="violet">{l.lotCode}{l.expiresOn ? ` · ${l.expiresOn}` : ""}</Badge> : null}
                        {l.serialNumber ? <Badge tone="sky">#{l.serialNumber}</Badge> : null}
                        <Qty value={l.quantity} className="font-semibold" />
                        {!l.pickedAt && p.status === "open" ? <ActionButton action={confirmPickAction} fields={{ lineId: l.id }} label="تم السحب" variant="primary" size="xs" /> : null}
                      </li>
                    ))}
                  </ol>
                </Card>
              );
            })
          )}
        </div>
        <Card title="قائمة تجهيز جديدة" icon="plus" description="يُخصّص النظام المواقع والدفعات تلقائياً ويحترم الحجر والحجوزات" className="lg:sticky lg:top-20 lg:self-start">
          <ActionForm action={createPickListAction} submitLabel="إنشاء القائمة">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="رقم القائمة">
                <input name="reference" required placeholder="PK-2001" className={`${inputClass} ltr-value`} />
              </Field>
              <Field label="رقم الطلب">
                <input name="orderRef" required placeholder="SO-6001" className={`${inputClass} ltr-value`} />
              </Field>
            </div>
            <Field label="سياسة السحب">
              <select name="policy" defaultValue="fefo" className={inputClass}>
                <option value="fefo">FEFO — الأقرب انتهاءً للصلاحية أولاً</option>
                <option value="fifo">FIFO — الأقدم دخولاً أولاً</option>
              </select>
            </Field>
            <LineRows variants={variants} />
          </ActionForm>
        </Card>
      </div>
    </div>
  );
}

export default function PickingPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="scan" title="التجهيز الذكي" description="قوائم تجهيز بسياسة FEFO أو FIFO ومسار مرتب حسب الرفوف، والصرف بمرجع الطلب يستوفي حجزه." />
      <Suspense fallback={<Loading variant="stock" />}>
        <PickingContent />
      </Suspense>
    </div>
  );
}
