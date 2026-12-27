// تنبيه انخفاض المخزون: النسخ التي بلغ رصيدها حد إعادة الطلب أو دونه، مع زر استلام سريع.
// مكوّن خادم يعرض بيانات listLowStock (المحسوبة من الدفتر).
import Link from "next/link";
import type { LowStockRow } from "@/core/services/inventory";
import { formatQty } from "@/components/ui/kit";
import { btn } from "@/components/ui/styles";
import { count } from "@/lib/arabic";

/** رابط نموذج الاستلام معبأً بالصنف والكمية المقترحة وآخر موقع استلام. */
export function receiveHref(row: LowStockRow): string {
  const q = new URLSearchParams({ receive: row.variantId, qty: String(Number(row.suggested)) });
  if (row.lastReceiptLocationId) q.set("loc", row.lastReceiptLocationId);
  return `/stock?${q.toString()}#movement-form`;
}

const fmt = (v: string) => formatQty(v);

export function LowStockAlert({ rows, compact = false }: { rows: readonly LowStockRow[]; compact?: boolean }) {
  if (rows.length === 0) return null;
  const shown = compact ? rows.slice(0, 4) : rows;
  return (
    <section
      aria-labelledby="low-stock-title"
      className="rounded-2xl border border-amber-300/70 bg-amber-50 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="low-stock-title" className="flex items-center gap-2 font-semibold text-amber-900">
          <span aria-hidden="true" className="flex size-7 items-center justify-center rounded-lg bg-amber-400 text-sm text-amber-950">
            !
          </span>
          وصل حد إعادة الطلب: {count(rows.length, "item")}
        </h2>
        {compact && rows.length > shown.length ? (
          <Link href="/stock#low-stock-title" className="text-sm font-medium text-amber-900 underline underline-offset-2">
            عرض الكل
          </Link>
        ) : null}
      </div>
      <ul className="mt-3 divide-y divide-amber-200/80">
        {shown.map((r) => {
          const ratio = Number(r.reorderPoint) > 0 ? Math.min(Number(r.onHand) / Number(r.reorderPoint), 1) : 0;
          return (
            <li key={r.variantId} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 text-sm">
              <span className="min-w-0 flex-1">
                <span className="ltr-value font-mono text-xs text-amber-900/70">{r.sku}</span>{" "}
                <span className="font-medium text-ink-900">{r.label}</span>
                <span className="mt-1 flex items-center gap-2 text-xs text-amber-900/80">
                  <span
                    className="h-1.5 w-24 overflow-hidden rounded-full bg-amber-200"
                    role="meter"
                    aria-valuemin={0}
                    aria-valuemax={Number(r.reorderPoint)}
                    aria-valuenow={Number(r.onHand)}
                    aria-label={`الرصيد ${fmt(r.onHand)} من حد ${fmt(r.reorderPoint)}`}
                  >
                    <span className="meter-fill block h-full rounded-full bg-amber-500 rtl:origin-right ltr:origin-left" style={{ transform: `scaleX(${ratio})` }} />
                  </span>
                  الرصيد {fmt(r.onHand)} / الحد {fmt(r.reorderPoint)}
                </span>
              </span>
              <Link
                href={receiveHref(r)}
                className={btn("primary", "sm")}
              >
                استلام {fmt(r.suggested)}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
