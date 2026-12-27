import { count } from "@/lib/arabic";
import type { Metadata } from "next";
import { Suspense } from "react";
import { getSlottingPlan } from "@/core/services/tasks";
import { scheduleSlottingAction } from "@/server/actions/enterprise";
import { getFeatures, requireStore } from "@/server/auth/session";
import { ActionButton } from "@/components/ui/ActionForm";
import { Badge, Code, Qty, Stat, StatStrip } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { FeatureLocked } from "@/components/wms/common";

export const metadata: Metadata = { title: "تحسين مواقع الأصناف" };

const DAYS = 90;

async function SlottingContent() {
  const ctx = await requireStore("manager");
  if (!(await getFeatures()).has("slotting")) return <FeatureLocked feature="slotting" />;
  const plan = await getSlottingPlan(ctx.db, ctx.tenant.id, DAYS);
  const front = Math.max(1, Math.ceil(plan.slots / 3));
  const saved = plan.moves.reduce((n, m) => n + (m.fromRank - m.toRank) * m.velocity, 0);

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص التحسين">
        <Stat icon="locations" tone="brand" label="مواقع التجهيز المرتبة" value={plan.slots} />
        <Stat icon="arrow" label="نقلات مقترحة" value={plan.moves.length} />
        <Stat icon="scan" label="المنطقة الذهبية (الثلث الأمامي)" value={front} />
        <Stat icon="shield" tone="emerald" label="خطوات توفَّر (رتبة × سطر صرف)" value={saved} />
      </StatStrip>
      <Card title="الأسرع حركة إلى الأقرب" icon="locations" description={`الرتبة 1 = أول رف في مسار التجهيز. السرعة = سطور الصرف خلال ${DAYS} يوماً. التنفيذ يضيف مهمة نقل منخفضة الأولوية لطابور العمال.`}>
        {plan.moves.length === 0 ? (
          <EmptyState icon="locations">مواقع الأصناف السريعة مثالية الآن — أو لا توجد رفوف أمامية فارغة لاستقبالها.</EmptyState>
        ) : (
          <ul className="stagger space-y-3">
            {plan.moves.map((m) => (
              <li key={`${m.variantId}-${m.fromLocationId}`} className="space-y-2 rounded-2xl bg-paper p-3 ring-1 ring-ink-900/10">
                <div className="flex flex-wrap items-center gap-2">
                  <Code muted>{m.sku}</Code>
                  <span className="min-w-0 flex-1 basis-44 truncate text-sm">{m.name}</span>
                  <Badge tone="brand">{count(m.velocity, "pickLine")}</Badge>
                  <ActionButton
                    action={scheduleSlottingAction}
                    fields={{ variantId: m.variantId, fromLocationId: m.fromLocationId, toLocationId: m.toLocationId, quantity: String(m.quantity), lotCode: m.lotCode ?? "" }}
                    label="جدول النقل"
                    variant="primary"
                    size="xs"
                  />
                </div>
                {/* مسطرة المسار: موقع الصنف الحالي والمقترح على طول مسار التجهيز */}
                <div className="relative h-8" aria-label={`من الرتبة ${m.fromRank} إلى الرتبة ${m.toRank} من ${plan.slots}`}>
                  <span className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-gradient-to-l from-ink-100 via-ink-100 to-brand-200" aria-hidden="true" />
                  <span className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-brand-400/60" style={{ insetInlineStart: `${((m.toRank - 1) / Math.max(plan.slots - 1, 1)) * 100}%`, width: `${((m.fromRank - m.toRank) / Math.max(plan.slots - 1, 1)) * 100}%` }} aria-hidden="true" />
                  <span className="absolute top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded-full bg-ink-300 text-[10px] font-bold text-white rtl:translate-x-1/2 ltr:-translate-x-1/2" style={{ insetInlineStart: `${((m.fromRank - 1) / Math.max(plan.slots - 1, 1)) * 100}%` }} aria-hidden="true">
                    {m.fromRank}
                  </span>
                  <span className="pop-in absolute top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-full bg-brand-400 text-[11px] font-bold text-night shadow-glow rtl:translate-x-1/2 ltr:-translate-x-1/2" style={{ insetInlineStart: `${((m.toRank - 1) / Math.max(plan.slots - 1, 1)) * 100}%` }} aria-hidden="true">
                    {m.toRank}
                  </span>
                </div>
                <p className="flex flex-wrap items-center gap-1.5 text-xs text-ink-500">
                  <Code>{m.fromPath}</Code> ← <Code>{m.toPath}</Code> · <Qty value={m.quantity} /> {m.lotCode ? `· ${m.lotCode}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export default function SlottingPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="locations" title="تحسين مواقع الأصناف" description="الأصناف الأكثر صرفاً تستحق الرفوف الأولى في مسار التجهيز: مشي أقل لكل طلب." />
      <Suspense fallback={<Loading variant="list" />}>
        <SlottingContent />
      </Suspense>
    </div>
  );
}
