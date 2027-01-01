// رئيسية «مركز الهادي»: ما بيع اليوم والبيع بزر واحد، ثم المال سطراً سطراً، ثم الأقسام الأربعة.
import Link from "next/link";
import type { Database } from "@/core/db/types";
import { PART_SECTIONS } from "@/core/parts-sections";
import { salesOfDay } from "@/core/services/accounting/pos";
import type { CashAccountBalance } from "@/core/services/accounting/treasury";
import { listTemplates } from "@/core/services/catalog";
import { countSoldWithoutCost } from "@/core/services/oversale";
import { count } from "@/lib/arabic";
import { Amount } from "@/components/accounting/shared";
import { Icon, type IconName } from "@/components/shell/icons";
import { btn } from "@/components/ui/styles";
import { PartIcon } from "./PartIcon";

const QUICK: readonly { href: string; label: string; icon: IconName }[] = [
  { href: "/accounting/invoices?new=purchase", label: "شراء", icon: "truck" },
  { href: "/accounting/vouchers", label: "قبض ودفع", icon: "receipt" },
  { href: "/accounting/quotes", label: "عرض سعر", icon: "tag" },
];

export async function AlHadiHome({ db, tenantId, today, decimals, currency, boxes, receivable, payable, profit }: {
  db: Database; tenantId: string; today: string; decimals: number; currency: string; boxes: readonly CashAccountBalance[]; receivable: number; payable: number; profit: number;
}) {
  const [day, items, noCost] = await Promise.all([salesOfDay(db, tenantId, today), listTemplates(db, tenantId), countSoldWithoutCost(db, tenantId)]);
  const money: { label: string; href: string; value: React.ReactNode; note?: string }[] = [
    ...boxes.filter((b) => b.isActive).map((b) => ({
      label: b.name, href: "/accounting/treasury",
      value: b.currency ? <Amount value={b.foreignBalance ?? 0} decimals={2} currency={b.currency} /> : <Amount value={b.baseBalance} decimals={decimals} currency={currency} />,
    })),
    { label: "لنا على الزبائن", href: "/accounting/parties", value: <Amount value={receivable} decimals={decimals} currency={currency} /> },
    ...(payable > 0 ? [{ label: "علينا للموردين", href: "/accounting/parties", value: <Amount value={payable} decimals={decimals} currency={currency} /> }] : []),
    {
      label: profit < 0 ? "خسارة هذا الشهر" : "ربح هذا الشهر", href: noCost ? "/accounting/invoices?new=purchase" : "/accounting/reports", value: <Amount value={Math.abs(profit)} decimals={decimals} currency={currency} />,
      note: noCost ? `بيعت أصناف بلا تكلفة (عددها ${noCost})، فسعرها كله محسوب ربحاً. سجّل شراءها ليصح الرقم.` : undefined,
    },
  ];
  return (
    <>
      <section aria-labelledby="today" className="rounded-4xl bg-night p-5 shadow-card sm:p-7">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
          <h2 id="today" className="text-base text-ink-600">مبيعات اليوم</h2>
          <p className="text-sm text-ink-600">{day.invoices ? count(day.invoices, "invoice") : "لا فواتير بعد"}</p>
        </div>
        <p className="mt-1 font-display text-4xl font-semibold text-ink-900 [overflow-wrap:anywhere]"><Amount value={day.total} decimals={decimals} currency={currency} /></p>
        {Number(day.credit) > 0 ? <p className="mt-2 text-sm text-ink-600">نقداً <Amount value={day.cash} decimals={decimals} />، وعلى الحساب <Amount value={day.credit} decimals={decimals} /></p> : null}
        <Link href="/accounting/pos" className={`${btn("primary", "md")} mt-5 min-h-14 w-full text-lg`}><Icon name="cart" className="size-6" /> بيع جديد</Link>
        <nav aria-label="إجراءات سريعة" className="mt-3 grid grid-cols-3 gap-2">
          {QUICK.map((q) => (
            <Link key={q.href} href={q.href} className="flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-xl bg-white/[0.06] px-1 text-sm text-ink-800 transition-colors hover:bg-white/10 active:bg-white/15">
              <Icon name={q.icon} className="size-5 text-brand-600" />{q.label}
            </Link>
          ))}
        </nav>
      </section>

      <section aria-label="المال" className="overflow-hidden rounded-4xl bg-paper shadow-card">
        <ul className="divide-y divide-ink-900/10">
          {money.map((m) => (
            <li key={m.label}>
              <Link href={m.href} className="block px-5 py-3.5 transition-colors hover:bg-ink-900/[0.03]">
                <span className="flex items-baseline justify-between gap-4"><span className="text-ink-700">{m.label}</span><span className="text-lg font-semibold text-ink-900">{m.value}</span></span>
                {m.note ? <span className="mt-1 block text-sm leading-relaxed text-amber-700">{m.note}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="sections">
        <h2 id="sections" className="mb-3 text-lg font-semibold text-ink-900">الأقسام</h2>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-4xl bg-ink-900/10 shadow-card lg:grid-cols-4">
          {PART_SECTIONS.map((s) => {
            const n = items.filter((t) => t.facts.includes(s)).length;
            return (
              <Link key={s} href={`/catalog?${new URLSearchParams({ part: s })}`} className="flex min-h-28 flex-col justify-between gap-3 bg-paper p-4 transition-colors hover:bg-ink-50">
                <PartIcon section={s} className="size-8 text-brand-600" />
                <span><span className="block font-medium leading-snug text-ink-900">{s}</span><span className="text-sm text-ink-600">{n ? count(n, "item") : "لا أصناف بعد"}</span></span>
              </Link>
            );
          })}
        </div>
      </section>
    </>
  );
}
