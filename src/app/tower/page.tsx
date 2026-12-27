import { count } from "@/lib/arabic";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { layoutTower } from "@/core/dashboard/tower-layout";
import { listReplenishmentRules } from "@/core/services/tasks";
import { getTowerData } from "@/core/services/tower";
import { getFeatures, requireStore } from "@/server/auth/session";
import { AutoRefresh } from "@/components/ui/AutoRefresh";
import { Badge } from "@/components/ui/kit";
import { Card, Loading, PageHeader } from "@/components/ui/layout";
import { btn } from "@/components/ui/styles";
import { STATION_TEXT } from "@/components/tower/station-text";
import { WarehouseRing } from "@/components/tower/WarehouseRing";
import { FeatureLocked } from "@/components/wms/common";

export const metadata: Metadata = { title: "برج المراقبة" };

const DAYS = 7;
const fmt = (n: number) => n.toLocaleString("en-US");

async function TowerContent() {
  const ctx = await requireStore();
  const features = await getFeatures();
  if (!features.has("control_tower")) return <FeatureLocked feature="control_tower" />;
  const [{ data, figures }, rules] = await Promise.all([
    getTowerData(ctx.db, ctx.tenant.id, DAYS),
    features.has("replenishment") ? listReplenishmentRules(ctx.db, ctx.tenant.id) : Promise.resolve([]),
  ]);
  const layout = layoutTower(data);
  const stalled = layout.stations.filter((s) => s.stalled);
  const lowFaces = rules.filter((r) => r.low && !r.openTask);
  const attention = [
    ...stalled.map((s) => ({ key: `stall-${s.key}`, text: `${STATION_TEXT[s.key].label}: طابور ${fmt(s.value)} بلا أي تدفق خلال ${DAYS} أيام`, href: STATION_TEXT[s.key].href, tone: "amber" as const })),
    ...(figures.lateTrucks ? [{ key: "late", text: `شاحنات تأخرت أكثر من 15 دقيقة: ${count(figures.lateTrucks, "truck")}`, href: "/yard", tone: "rose" as const }] : []),
    ...(lowFaces.length ? [{ key: "low", text: `${lowFaces.length} رف تجهيز تحت حده الأدنى بلا مهمة تعبئة`, href: "/tasks", tone: "amber" as const }] : []),
  ];

  return (
    <div className="space-y-6">
      <AutoRefresh seconds={20} />
      <section aria-labelledby="ring-title" className="overflow-hidden rounded-3xl bg-night text-white shadow-lift ring-1 ring-white/5">
        <div className="flex flex-wrap items-end justify-between gap-3 px-5 pt-5 sm:px-7 sm:pt-6">
          <div>
            <h2 id="ring-title" className="text-lg font-semibold">
              حلقة المستودع
            </h2>
            <p className="text-sm text-ink-600">
              البضاعة تدخل من الأرصفة وتخرج منها: حجم المحطة طابورها الآن، والطرود تدفق آخر {DAYS} أيام — يتحدث تلقائياً.
            </p>
          </div>
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-600" aria-label="مفتاح الرسم">
            <li className="flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-[2px] bg-brand-300" aria-hidden="true" /> طرد = حركة حقيقية (حتى 7 لكل قوس)
            </li>
            <li className="flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-full ring-2 ring-amber-400" aria-hidden="true" /> محطة متوقفة
            </li>
          </ul>
        </div>

        <div className="grid items-center gap-6 px-3 pb-6 pt-4 sm:px-6 lg:grid-cols-[1fr_19rem] [&>*]:min-w-0">
          <WarehouseRing layout={layout} figures={{ ordersInFlight: figures.ordersInFlight, discrepancies: figures.discrepancies, days: DAYS }} />
          <div className="space-y-3 px-2 sm:px-0">
            <table className="w-full text-sm" aria-label="المحطات والتدفق">
              <thead>
                <tr className="text-xs text-ink-400">
                  <th scope="col" className="pb-2 text-start font-medium">المحطة</th>
                  <th scope="col" className="pb-2 text-end font-medium">الطابور</th>
                  <th scope="col" className="pb-2 text-end font-medium">تدفق {DAYS} أيام</th>
                </tr>
              </thead>
              <tbody className="stagger">
                {layout.stations.map((s, i) => (
                  <tr key={s.key} className="border-t border-white/5">
                    <td className="py-2">
                      <Link href={STATION_TEXT[s.key].href} className="flex items-center gap-2 rounded hover:text-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
                        <span className={`size-2 rounded-full ${s.stalled ? "bg-amber-400" : s.key === "storage" ? "bg-brand-300" : "bg-white/30"}`} aria-hidden="true" />
                        {STATION_TEXT[s.key].label}
                      </Link>
                    </td>
                    <td className="ltr-value py-2 text-end tabular-nums">{fmt(s.value)}</td>
                    <td className="py-2 text-end text-ink-600">
                      <span className="ltr-value tabular-nums">{fmt(layout.arcs[i]?.flow ?? 0)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-white/5 ring-1 ring-white/5">
              {[
                { label: "شاحنات اليوم", value: figures.trucksToday },
                { label: "مهام مفتوحة", value: figures.openTasks },
                { label: `شحنات غادرت (${DAYS} أيام)`, value: figures.dispatched },
                { label: "شاحنات متأخرة", value: figures.lateTrucks },
              ].map((f) => (
                <div key={f.label} className="bg-night px-4 py-3">
                  <dt className="truncate text-[11px] text-ink-400">{f.label}</dt>
                  <dd className="ltr-value mt-0.5 text-xl font-semibold tabular-nums">{fmt(f.value)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <Card title="يحتاج انتباهك" icon="shield" description="مستخرج من الحلقة نفسها — لا تنبيهات مصطنعة">
        {attention.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-emerald-700">
            <Badge tone="emerald" dot>كل المحطات تتدفق</Badge> لا طوابير متوقفة ولا شاحنات متأخرة.
          </p>
        ) : (
          <ul className="stagger space-y-2">
            {attention.map((a) => (
              <li key={a.key} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ink-50 px-3 py-2.5 ring-1 ring-ink-900/5">
                <span className="flex min-w-0 items-center gap-2 text-sm">
                  <Badge tone={a.tone} dot>
                    {a.tone === "rose" ? "متأخر" : "متوقف"}
                  </Badge>
                  <span className="min-w-0">{a.text}</span>
                </span>
                <Link href={a.href} className={btn("secondary", "xs")}>
                  افتح
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export default function TowerPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="tower" title="برج المراقبة" description="المستودع كآلة حية: كل محطة وكل طرد رقم حقيقي من الدفتر والمستندات." />
      <Suspense fallback={<Loading variant="split" />}>
        <TowerContent />
      </Suspense>
    </div>
  );
}
