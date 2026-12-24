"use client";
// أعمدة متساوية القياس لأداء الأشهر: المبيعات (بلون الإصدار) والمصروفات (مفرغة) لكل شهر على لوح واحد،
// والربح علامة فوقهما. الأزرار تحتها تختار الشهر، وجدول الأرقام متاح لقارئ الشاشة.
import { useState } from "react";
import { box, points, project } from "@/core/schematic/iso";

export interface MonthColumn {
  month: string;
  sales: number;
  expenses: number;
  profit: number;
}

const MONTHS = ["كانون2", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين1", "تشرين2", "كانون1"];
const label = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const fmt = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 1, notation: Math.abs(n) >= 1_000_000 ? "compact" : "standard" }).format(n);

const STEP = 46;
const BW = 18;
const TALL = 150;

export function Columns({ months, currency }: { months: readonly MonthColumn[]; currency: string }) {
  const [sel, setSel] = useState<number | null>(null);
  const max = Math.max(1, ...months.flatMap((m) => [m.sales, m.expenses]));
  const h = (v: number) => (v > 0 ? Math.max(3, Math.sqrt(v / max) * TALL) : 0);
  const n = months.length;
  const length = n * STEP;
  // القراءة من اليمين: الأقدم على اليمين
  const at = (i: number) => (n - 1 - i) * STEP + 8;
  const floor = box(0, 0, -8, length + 8, 54, 8);
  const minX = project(0, 54, 0).x - 6;
  const maxX = project(length + 8, 0, 0).x + 6;
  const minY = project(0, 0, TALL).y - 26;
  const maxY = project(length + 8, 54, -8).y + 8;
  const focus = sel ?? n - 1;
  const f = months[focus];

  return (
    <section aria-label="أداء الأشهر الماضية" className="rounded-[var(--radius-2xl)] bg-white p-4 ring-1 ring-ink-900/10 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-ink-900">السنة بالمساقط</h2>
          <p className="text-xs text-ink-500">لكل شهر عمودان: الممتلئ مبيعات، والمفرغ مصروفات.</p>
        </div>
        {f ? (
          <dl className="flex gap-6 text-xs">
            <div>
              <dt className="text-ink-500">{label(f.month)} · مبيعات</dt>
              <dd className="ltr-value text-lg font-bold text-brand-600">{fmt(f.sales)}</dd>
            </div>
            <div>
              <dt className="text-ink-500">مصروفات</dt>
              <dd className="ltr-value text-lg font-bold text-ink-900">{fmt(f.expenses)}</dd>
            </div>
            <div>
              <dt className="text-ink-500">{f.profit >= 0 ? "ربح" : "خسارة"} ({currency})</dt>
              <dd className={`ltr-value text-lg font-bold ${f.profit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{fmt(Math.abs(f.profit))}</dd>
            </div>
          </dl>
        ) : null}
      </div>

      <svg viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} className="sx mt-2 h-auto max-h-[22rem] w-full" aria-hidden="true">
        <polygon points={floor.left} className="sx-plate-side" />
        <polygon points={floor.right} className="sx-plate-side2" />
        <polygon points={floor.top} className="sx-plate" />
        {Array.from({ length: 4 }, (_, i) => {
          const z = (TALL * (i + 1)) / 4;
          return <polyline key={i} points={points([project(0, 0, z), project(length + 8, 0, z)])} className="sx-rule" />;
        })}
        {months
          .map((m, i) => ({ m, i }))
          .sort((a, b) => at(a.i) - at(b.i))
          .map(({ m, i }) => {
            const x = at(i);
            const on = i === focus;
            const hs = h(m.sales);
            const he = h(m.expenses);
            const s = box(x, 26, 0, BW, BW, hs);
            const e = box(x, 2, 0, BW, BW, he);
            const top = project(x + BW / 2, 26 + BW / 2, Math.max(hs, he) + 14);
            return (
              <g key={m.month} className={`sx-grow ${sel !== null && !on ? "sx-dim" : ""}`} style={{ animationDelay: `${i * 45}ms` }} onPointerEnter={() => setSel(i)}>
                {he > 0 ? (
                  <g>
                    <polygon points={e.left} className="sx-empty" />
                    <polygon points={e.right} className="sx-empty" />
                    <polygon points={e.top} className="sx-empty" />
                  </g>
                ) : null}
                {hs > 0 ? (
                  <g>
                    <polygon points={s.left} className="sx-side-on" />
                    <polygon points={s.right} className="sx-side2-on" />
                    <polygon points={s.top} className="sx-fill" />
                  </g>
                ) : null}
                {hs || he ? <circle cx={top.x} cy={top.y} r={on ? 5 : 3.5} className={m.profit >= 0 ? "sx-profit" : "sx-loss"} /> : null}
              </g>
            );
          })}
      </svg>

      <div className="flex gap-1 overflow-x-auto pt-2" role="group" aria-label="اختر شهراً">
        {months.map((m, i) => (
          <button
            key={m.month}
            type="button"
            aria-pressed={focus === i}
            onClick={() => setSel(i)}
            className={`shrink-0 border-b-2 px-2 py-1 text-[11px] transition-colors ${focus === i ? "border-brand-500 font-semibold text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900"}`}
          >
            {label(m.month)}
          </button>
        ))}
      </div>
      <table className="sr-only">
        <caption>المبيعات والمصروفات والربح لكل شهر ({currency})</caption>
        <tbody>
          {months.map((m) => (
            <tr key={m.month}>
              <th>{m.month}</th>
              <td>{m.sales}</td>
              <td>{m.expenses}</td>
              <td>{m.profit}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
