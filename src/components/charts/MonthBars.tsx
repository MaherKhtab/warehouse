"use client";
// سنة المحل: لكل شهر عمود مبيعات (لون الإصدار) وعمود مصروفات (رمادي مساند) على محور واحد خطي يبدأ من الصفر.
// المرور أو اللمس أو لوحة المفاتيح يختار الشهر، وأرقامه تظهر فوق المخطط؛ والجدول الكامل لقارئ الشاشة.
import { currencyShort } from "@/core/accounting/currency";
import { useState } from "react";

export interface MonthColumn {
  month: string;
  sales: number;
  expenses: number;
  profit: number;
}

const MONTHS = ["كانون2", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين1", "تشرين2", "كانون1"];
const label = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const fmt = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 1, notation: Math.abs(n) >= 1_000_000 ? "compact" : "standard" }).format(n);

/** سقف محور مدوَّر: 1 أو 2 أو 2.5 أو 5 × قوة عشرة. */
function niceMax(v: number): number {
  const p = 10 ** Math.floor(Math.log10(Math.max(v, 1)));
  return ([1, 2, 2.5, 5, 10].find((k) => k * p >= v) ?? 10) * p;
}

export function MonthBars({ months, currency }: { months: readonly MonthColumn[]; currency: string }) {
  const [sel, setSel] = useState(months.length - 1);
  const top = niceMax(Math.max(1, ...months.flatMap((m) => [m.sales, m.expenses])));
  const f = months[sel];
  const bar = (v: number) => ({ height: `${Math.max(0, (v / top) * 100)}%` });

  return (
    <section aria-label="المبيعات والمصروفات شهراً بشهر" className="rounded-2xl bg-paper p-4 shadow-card sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-ink-900">السنة شهراً بشهر</h2>
          <ul className="mt-1.5 flex gap-4 text-xs text-ink-600">
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-sm bg-brand-500" />
              مبيعات
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-sm bg-ink-300" />
              مصروفات
            </li>
          </ul>
        </div>
        {f ? (
          <dl className="grid grid-cols-3 gap-5 text-xs" aria-live="polite">
            {[
              { k: `مبيعات ${label(f.month)}`, v: fmt(f.sales) },
              { k: "مصروفات", v: fmt(f.expenses) },
              { k: `${f.profit >= 0 ? "ربح" : "خسارة"} (${currencyShort(currency)})`, v: fmt(Math.abs(f.profit)), bad: f.profit < 0 },
            ].map((x) => (
              <div key={x.k}>
                <dt className="text-ink-500">{x.k}</dt>
                <dd className={`ltr-value text-start text-lg font-bold ${x.bad ? "text-rose-700" : "text-ink-900"}`}>{x.v}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>

      <div className="mt-6 flex gap-2">
        <div className="relative h-48 min-w-0 flex-1 sm:h-56">
          {[0, 0.5, 1].map((t) => (
            <span key={t} aria-hidden="true" className="absolute inset-x-0 border-t border-ink-900/10" style={{ bottom: `${t * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex" role="group" aria-label="اختر شهراً">
            {months.map((m, i) => (
              <button
                key={m.month}
                type="button"
                aria-pressed={sel === i}
                aria-label={label(m.month)}
                onClick={() => setSel(i)}
                onFocus={() => setSel(i)}
                onPointerEnter={() => setSel(i)}
                className={`flex h-full min-w-0 flex-1 items-end justify-center gap-0.5 transition-colors ${sel === i ? "bg-ink-900/[0.06]" : ""}`}
              >
                <span className="month-bar w-[34%] max-w-5 rounded-t bg-brand-500" style={{ ...bar(m.sales), animationDelay: `${i * 35}ms` }} />
                <span className="month-bar w-[22%] max-w-3 rounded-t bg-ink-300" style={{ ...bar(m.expenses), animationDelay: `${i * 35 + 60}ms` }} />
              </button>
            ))}
          </div>
        </div>
        <div aria-hidden="true" className="ltr-value relative h-48 w-11 text-[11px] text-ink-500 sm:h-56">
          {[0, 0.5, 1].map((t) => (
            <span key={t} className="absolute start-0 translate-y-1/2 leading-none" style={{ bottom: `${t * 100}%` }}>
              {fmt(top * t)}
            </span>
          ))}
        </div>
      </div>
      <div aria-hidden="true" className="me-[3.25rem] mt-2 flex text-[11px] text-ink-500">
        {months.map((m, i) => (
          <span key={m.month} className={`min-w-0 flex-1 text-center ${i % 2 ? "max-sm:invisible" : ""} ${sel === i ? "font-semibold text-ink-900" : ""}`}>
            <span className="whitespace-nowrap">{MONTHS[Number(m.month.slice(5, 7)) - 1]}</span>
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>المبيعات والمصروفات والربح لكل شهر ({currencyShort(currency)})</caption>
        <thead>
          <tr>
            <th scope="col">الشهر</th>
            <th scope="col">مبيعات</th>
            <th scope="col">مصروفات</th>
            <th scope="col">ربح</th>
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.month}>
              <th scope="row">{label(m.month)}</th>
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
