// التقارير الذكية في صفحة التقارير: أعمار المخزون، ABC، والصلاحية (مكوّن خادم، قراءة فقط).
import { count } from "@/lib/arabic";
import { getAbcAnalysis, getExpiringStock, getStockAging, type AgeBucket } from "@/core/services/analytics";
import type { Database } from "@/core/db/types";
import { Badge, Code, Qty, table, stackRows } from "@/components/ui/kit";

const money = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const BUCKETS: { key: AgeBucket; label: string; tone: string; bar: string }[] = [
  { key: "0-30", label: "0–30 يوماً", tone: "text-emerald-700", bar: "bg-emerald-500" },
  { key: "31-90", label: "31–90 يوماً", tone: "text-amber-700", bar: "bg-amber-500" },
  { key: "90+", label: "أكثر من 90 يوماً (راكد)", tone: "text-rose-700", bar: "bg-rose-500" },
];

export async function SmartReports({ db, tenantId }: { db: Database; tenantId: string }) {
  const [aging, abc, expiring] = await Promise.all([getStockAging(db, tenantId), getAbcAnalysis(db, tenantId), getExpiringStock(db, tenantId, 365)]);
  const totalValue = BUCKETS.reduce((n, b) => n + aging.buckets[b.key].value, 0);
  const counts = { A: abc.filter((r) => r.klass === "A").length, B: abc.filter((r) => r.klass === "B").length, C: abc.filter((r) => r.klass === "C").length };

  return (
    <>
      <section className="report-section space-y-3">
        <h3 className="font-semibold text-ink-900">أعمار المخزون ورأس المال المجمّد</h3>
        <p className="text-xs text-ink-500">العمر = الأيام منذ آخر دخول للبضاعة إلى موقعها. القيمة بسعر التكلفة.</p>
        <div className="grid gap-3 md:grid-cols-3">
          {BUCKETS.map((b) => {
            const x = aging.buckets[b.key];
            const share = totalValue > 0 ? x.value / totalValue : 0;
            return (
              <div key={b.key} className="report-kpi space-y-2 rounded-2xl bg-paper p-4 shadow-card ring-1 ring-ink-900/5">
                <p className="text-xs text-ink-500">{b.label}</p>
                <p className={`ltr-value text-2xl font-bold ${b.tone}`}>{money.format(x.value)}</p>
                <div className="h-1.5 overflow-hidden rounded-full bg-ink-100">
                  <div className={`meter-fill h-full rounded-full ${b.bar} rtl:origin-right ltr:origin-left`} style={{ transform: `scaleX(${share})` }} />
                </div>
                <p className="text-xs text-ink-500">
                  {count(x.cards, "card")} · {count(Number(x.units), "unit")} · <span className="ltr-value">{Math.round(share * 100)}%</span>
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="report-section space-y-2">
        <h3 className="font-semibold text-ink-900">تحليل ABC (قيمة الصرف آخر 90 يوماً)</h3>
        <p className="text-xs text-ink-500">
          A = {counts.A} صنف تصنع 80% من القيمة — ركّز عليها في الجرد والتوريد · B = {counts.B} · C = {counts.C}
        </p>
        <div className="relative overflow-x-auto">
          <table className={`report-table stack-table ${table.table}`}>
            <thead className={table.head}>
              <tr>
                <th className={table.th}>الفئة</th>
                <th className={table.th}>الصنف</th>
                <th className={`${table.th} text-end`}>وحدات مصروفة</th>
                <th className={`${table.th} text-end`}>القيمة</th>
                <th className={`${table.th} text-end`}>الحصة</th>
              </tr>
            </thead>
            <tbody>
              {stackRows(abc.slice(0, 12).map((r) => (
                <tr key={r.variantId} className={table.row}>
                  <td className={table.td}>
                    <Badge tone={r.klass === "A" ? "brand" : r.klass === "B" ? "sky" : "neutral"}>{r.klass}</Badge>
                  </td>
                  <td className={table.td}>
                    <Code>{r.sku}</Code> <span className="text-ink-700">{r.name}</span>
                  </td>
                  <td className={`${table.td} text-end`}><Qty value={r.issuedUnits} /></td>
                  <td className={`${table.td} text-end`}><span className="ltr-value">{money.format(r.issuedValue)}</span></td>
                  <td className={`${table.td} text-end`}><span className="ltr-value">{(r.share * 100).toFixed(1)}%</span></td>
                </tr>
              )), ["الفئة", "الصنف", "وحدات مصروفة", "القيمة", "الحصة"])}
            </tbody>
          </table>
        </div>
      </section>

      <section className="report-section space-y-2">
        <h3 className="font-semibold text-ink-900">الصلاحية خلال سنة</h3>
        {expiring.length === 0 ? (
          <p className="text-sm text-ink-500">لا توجد دفعات تنتهي صلاحيتها خلال سنة.</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className={`report-table stack-table ${table.table}`}>
              <thead className={table.head}>
                <tr>
                  <th className={table.th}>الصنف</th>
                  <th className={table.th}>التشغيلة</th>
                  <th className={table.th}>الموقع</th>
                  <th className={table.th}>تنتهي</th>
                  <th className={`${table.th} text-end`}>الكمية</th>
                </tr>
              </thead>
              <tbody>
                {stackRows(expiring.map((e, i) => (
                  <tr key={i} className={table.row}>
                    <td className={table.td}><Code>{e.sku}</Code> {e.name}</td>
                    <td className={table.td}>{e.lotCode ? <Badge tone="violet">{e.lotCode}</Badge> : "—"}</td>
                    <td className={table.td}><Code muted>{e.path}</Code></td>
                    <td className={table.td}>
                      <Badge tone={e.daysLeft < 0 ? "rose" : e.daysLeft <= 90 ? "amber" : "neutral"}>
                        <span className="ltr-value">{e.expiresOn}</span> · {e.daysLeft < 0 ? "منتهية" : count(e.daysLeft, "day")}
                      </Badge>
                    </td>
                    <td className={`${table.td} text-end font-semibold`}><Qty value={e.quantity} /></td>
                  </tr>
                )), ["الصنف", "التشغيلة", "الموقع", "تنتهي", "الكمية"])}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
