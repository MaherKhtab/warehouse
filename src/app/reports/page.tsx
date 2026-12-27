import { formatQty, stackRows } from "@/components/ui/kit";
import { WAREHOUSE_TZ } from "@/core/time";
import { formatDateTime } from "@/lib/format";
import type { Metadata } from "next";
import { SimpleGuide } from "@/components/ui/SimpleGuide";
import { CountUp } from "@/components/motion/CountUp";
import { Icon, type IconName } from "@/components/shell/icons";
import { Suspense } from "react";
import { listStockableVariants } from "@/core/services/catalog";
import { getDockData } from "@/core/services/dashboard";
import { getStockOnHand, listLowStock } from "@/core/services/inventory";
import { listLocations } from "@/core/services/locations";
import { PrintPageButton } from "@/components/reports/PrintPageButton";
import { Loading, PageHeader } from "@/components/ui/layout";
import { getFeatures, requireStore } from "@/server/auth/session";
import { SmartReports } from "@/components/wms/SmartReports";

export const metadata: Metadata = { title: "تقرير المخزون" };

const num = (v: string | number) => formatQty(v);

function Kpi({ label, value, n, icon, tone = "ink" }: { label: string; value: string; n: number; icon: IconName; tone?: "ink" | "amber" | "rose" | "emerald" }) {
  const tones = {
    ink: "text-ink-900",
    amber: "text-amber-700",
    rose: "text-rose-700",
    emerald: "text-emerald-700",
  } as const;
  return (
    <div className="report-kpi spot spot-lift rounded-2xl bg-paper p-4 shadow-card ring-1 ring-ink-900/5">
      <p className="flex items-center gap-2 text-xs text-ink-500">
        <Icon name={icon} className="no-print size-4 text-ink-400" />
        {label}
      </p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tones[tone]}`}>
        <CountUp value={n}>{value}</CountUp>
      </p>
    </div>
  );
}

/** تقرير مخزون منظم قابل للطباعة: مؤشرات، أصناف تحت حد الطلب، والرصيد حسب الموقع (من الدفتر، تحت RLS). */
async function ReportContent() {
  const ctx = await requireStore();
  const features = await getFeatures();
  const { db, tenant } = ctx;
  const [variants, locations, onHand, lowStock, dock] = await Promise.all([
    listStockableVariants(db, tenant.id),
    listLocations(db, tenant.id),
    getStockOnHand(db, tenant.id),
    listLowStock(db, tenant.id),
    getDockData(db, tenant.id, 30),
  ]);
  const variantOf = new Map(variants.map((v) => [v.id, v]));
  const physical = locations.filter((l) => !l.isVirtual);
  const byLocation = new Map<string, typeof onHand>();
  for (const row of onHand) {
    const list = byLocation.get(row.locationPath) ?? [];
    list.push(row);
    byLocation.set(row.locationPath, list);
  }
  const totalUnits = onHand.reduce((sum, r) => sum + Number(r.quantity), 0);

  return (
    <article className="report space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-ink-900/10 pb-4">
        <div>
          <p className="text-sm text-ink-500">{tenant.name}</p>
          <h2 className="text-xl font-bold text-ink-900">تقرير المخزون</h2>
          <p className="text-xs text-ink-500">أُعدّ في {formatDateTime(new Date(), WAREHOUSE_TZ)} · الأرصدة محسوبة من دفتر الحركات</p>
        </div>
        <div className="no-print">
          <PrintPageButton />
        </div>
      </header>

      <section aria-label="المؤشرات" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="أصناف بها رصيد" icon="catalog" n={dock.itemsOnHand} value={num(dock.itemsOnHand)} />
        <Kpi label="إجمالي الوحدات" icon="box" n={totalUnits} value={num(totalUnits)} />
        <Kpi label="حركات آخر 30 يوماً" icon="history" n={dock.totalMovements} value={num(dock.totalMovements)} />
        <Kpi label="تحت حد إعادة الطلب" icon="tag" n={lowStock.length} value={num(lowStock.length)} tone={lowStock.length ? "amber" : "emerald"} />
        <Kpi label="مواقع فعلية" icon="locations" n={physical.length} value={num(physical.length)} />
        <Kpi label="نقل داخلي (30 يوماً)" icon="arrow" n={dock.internalTransfers} value={num(dock.internalTransfers)} />
        <Kpi label="نسخ نشطة" icon="stock" n={variants.length} value={num(variants.length)} />
        <Kpi label="فروقات الدفتر" icon="shield" n={dock.discrepancies} value={num(dock.discrepancies)} tone={dock.discrepancies ? "rose" : "emerald"} />
      </section>

      <section className="report-section space-y-2">
        <h3 className="font-semibold text-ink-900">أصناف تحتاج إعادة طلب</h3>
        {lowStock.length === 0 ? (
          <p className="text-sm text-ink-500">لا توجد أصناف تحت حد إعادة الطلب.</p>
        ) : (
          <div className="-mx-1 overflow-x-auto px-1">
          <table className="report-table stack-table w-full text-sm">
            <thead>
              <tr className="border-b border-ink-900/10 text-ink-500">
                <th className="py-2 text-start font-medium">الصنف</th>
                <th className="py-2 text-start font-medium">الرصيد</th>
                <th className="py-2 text-start font-medium">حد الطلب</th>
                <th className="py-2 text-start font-medium">الكمية المقترحة</th>
              </tr>
            </thead>
            <tbody>
              {stackRows(lowStock.map((r) => (
                <tr key={r.variantId} className="border-b border-ink-900/5">
                  <td className="py-1.5">
                    <span className="ltr-value font-mono text-xs">{r.sku}</span> {r.label}
                  </td>
                  <td className="py-1.5 tabular-nums text-amber-800">{num(r.onHand)}</td>
                  <td className="py-1.5 tabular-nums">{num(r.reorderPoint)}</td>
                  <td className="py-1.5 tabular-nums font-medium">{num(r.suggested)}</td>
                </tr>
              )), ["الصنف", "الرصيد", "حد الطلب", "الكمية المقترحة"])}
            </tbody>
          </table>
          </div>
        )}
      </section>

      <section className="report-section space-y-4">
        <h3 className="font-semibold text-ink-900">الرصيد حسب الموقع</h3>
        {byLocation.size === 0 ? (
          <p className="text-sm text-ink-500">لا يوجد رصيد.</p>
        ) : (
          [...byLocation.entries()].map(([path, rows]) => (
            <div key={path} className="report-block space-y-1">
              <h4 className="ltr-value inline-block rounded-md bg-ink-900/5 px-2 py-0.5 font-mono text-xs text-ink-700">{path}</h4>
              <div className="-mx-1 overflow-x-auto px-1">
              <table className="report-table w-full text-sm">
                <tbody>
                  {rows.map((r) => {
                    const v = variantOf.get(r.variantId);
                    const tracking = [r.lotCode && `تشغيلة ${r.lotCode}`, r.expiresOn && `صلاحية ${r.expiresOn}`, r.serialNumber && `تسلسلي ${r.serialNumber}`]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <tr key={`${r.variantId}-${r.lotCode}-${r.serialNumber}`} className="border-b border-ink-900/5">
                        <td className="w-32 py-1.5">
                          <span className="ltr-value font-mono text-xs">{v?.sku ?? "—"}</span>
                        </td>
                        <td className="py-1.5">
                          {v?.label}
                          {tracking ? <span className="ms-2 text-xs text-ink-500">{tracking}</span> : null}
                        </td>
                        <td className="w-28 py-1.5 text-end tabular-nums">{num(r.quantity)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </div>
          ))
        )}
      </section>
      {features.has("analytics") ? <SmartReports db={db} tenantId={tenant.id} /> : null}
    </article>
  );
}

export default function ReportsPage() {
  return (
    <div className="space-y-6">
      <div className="no-print space-y-6">
        <PageHeader icon="report" title="التقارير" description="تقرير مخزون منظم جاهز للطباعة أو الحفظ PDF، مع تصدير CSV من صفحة المخزون." />
        <Suspense fallback={null}>
          <SimpleGuide page="reports" />
        </Suspense>
      </div>
      <Suspense fallback={<Loading variant="stats" />}>
        <ReportContent />
      </Suspense>
    </div>
  );
}
