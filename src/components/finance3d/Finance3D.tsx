"use client";
// المجسّم المالي ثلاثي الأبعاد في لوحة المحاسبة: يُحمَّل كسولاً حين يظهر. بديله رسم أعمدة خفيف يعمل دائماً
// (بلا WebGL، جهاز ضعيف، توفير بيانات، أو فقدان سياق الرسم). أزرار الأشهر تعمل بلوحة المفاتيح وتتحكم بالمشهد،
// وجدول الأرقام نفسه متاح لقارئ الشاشة.
import { useEffect, useRef, useState } from "react";
import type { FinanceHandle, FinanceMonth } from "./engine";

type Status = "idle" | "loading" | "ready" | "fallback";

const MONTHS = ["كانون2", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين1", "تشرين2", "كانون1"];
const label = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const fmt = (n: number) => new Intl.NumberFormat("en-US", { notation: n >= 1_000_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(n);

function canUse3D(): boolean {
  try {
    const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
    if (nav.connection?.saveData || (typeof nav.deviceMemory === "number" && nav.deviceMemory <= 2)) return false;
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

export function Finance3D({ months, currency }: { months: readonly FinanceMonth[]; currency: string }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<FinanceHandle | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [selected, setSelected] = useState<number | null>(null);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    let disposed = false;
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      if (!canUse3D()) {
        setStatus("fallback");
        return;
      }
      setStatus("loading");
      import("./engine")
        .then(({ createFinanceEngine }) => {
          if (disposed) return;
          engineRef.current = createFinanceEngine({
            canvas,
            container: stage,
            months,
            reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
            onContextLost: () => setStatus("fallback"),
          });
          setStatus("ready");
        })
        .catch(() => setStatus("fallback"));
    });
    io.observe(stage);
    return () => {
      disposed = true;
      io.disconnect();
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, [months]);

  useEffect(() => {
    engineRef.current?.select(selected);
  }, [selected, status]);

  const max = Math.max(1, ...months.flatMap((m) => [m.sales, m.expenses]));
  const focus = selected !== null ? months[selected] : months[months.length - 1];
  const totals = months.reduce((s, m) => ({ sales: s.sales + m.sales, expenses: s.expenses + m.expenses, profit: s.profit + m.profit }), { sales: 0, expenses: 0, profit: 0 });

  return (
    <section aria-label="أداء الأشهر الماضية" className="overflow-hidden rounded-[1.75rem] bg-gradient-to-b from-white to-[#e9f1f4] shadow-card ring-1 ring-ink-900/[0.05]">
      <div className="flex flex-wrap items-end justify-between gap-3 px-5 pt-5">
        <div>
          <h2 className="text-base font-semibold text-ink-900">السنة في مجسّم</h2>
          <p className="text-xs text-ink-500">كل شهر عمودان: المبيعات والمصروفات، وقرص فوقهما أخضر للربح وأحمر للخسارة.</p>
        </div>
        <dl className="flex gap-5 text-xs">
          <div>
            <dt className="flex items-center gap-1.5 text-ink-500"><span className="size-2 rounded-full bg-[#14b8a6]" />المبيعات</dt>
            <dd className="ltr-value text-sm font-bold text-ink-900">{fmt(totals.sales)}</dd>
          </div>
          <div>
            <dt className="flex items-center gap-1.5 text-ink-500"><span className="size-2 rounded-full bg-[#f59e0b]" />المصروفات</dt>
            <dd className="ltr-value text-sm font-bold text-ink-900">{fmt(totals.expenses)}</dd>
          </div>
          <div>
            <dt className="flex items-center gap-1.5 text-ink-500"><span className={`size-2 rounded-full ${totals.profit >= 0 ? "bg-emerald-500" : "bg-rose-500"}`} />الصافي</dt>
            <dd className={`ltr-value text-sm font-bold ${totals.profit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{fmt(totals.profit)}</dd>
          </div>
        </dl>
      </div>

      <div ref={stageRef} className="relative h-[19rem] sm:h-[22rem]" aria-hidden="true">
        <canvas ref={canvasRef} className={`absolute inset-0 size-full transition-opacity duration-700 ${status === "ready" ? "opacity-100" : "opacity-0"}`} />
        {status !== "ready" ? (
          // البديل الخفيف: أعمدة CSS بنفس الألوان والنسب
          <div className="absolute inset-x-5 bottom-6 top-8 flex items-end gap-1.5 sm:gap-2">
            {months.map((m, i) => (
              <div key={m.month} className={`flex flex-1 items-end justify-center gap-0.5 transition-opacity ${selected !== null && selected !== i ? "opacity-30" : ""}`}>
                <span className="w-1/2 max-w-3 rounded-t bg-[#14b8a6]" style={{ height: `${Math.max(2, Math.sqrt(m.sales / max) * 100)}%` }} />
                <span className="w-1/2 max-w-3 rounded-t bg-[#f59e0b]" style={{ height: `${Math.max(2, Math.sqrt(m.expenses / max) * 100)}%` }} />
              </div>
            ))}
          </div>
        ) : null}
        {focus ? (
          <div className="pointer-events-none absolute end-4 top-3 rounded-2xl bg-white/85 px-3 py-2 text-xs shadow-card ring-1 ring-ink-900/5 backdrop-blur">
            <p className="font-semibold text-ink-900">{label(focus.month)}</p>
            <p className="text-ink-600">
              مبيعات <span className="ltr-value font-medium">{fmt(focus.sales)}</span> · مصروفات <span className="ltr-value font-medium">{fmt(focus.expenses)}</span>
            </p>
            <p className={focus.profit >= 0 ? "text-emerald-700" : "text-rose-700"}>
              {focus.profit >= 0 ? "ربح" : "خسارة"} <span className="ltr-value font-bold">{fmt(Math.abs(focus.profit))}</span> {currency}
            </p>
          </div>
        ) : null}
      </div>

      <div className="flex gap-1 overflow-x-auto px-4 pb-4" role="group" aria-label="اختر شهراً">
        {months.map((m, i) => (
          <button
            key={m.month}
            type="button"
            aria-pressed={selected === i}
            onClick={() => setSelected((s) => (s === i ? null : i))}
            className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] transition-colors ${selected === i ? "bg-ink-900 text-white" : "text-ink-600 hover:bg-ink-900/5"}`}
          >
            {label(m.month)}
          </button>
        ))}
      </div>

      <table className="sr-only">
        <caption>المبيعات والمصروفات والربح لكل شهر ({currency})</caption>
        <thead>
          <tr>
            <th>الشهر</th>
            <th>المبيعات</th>
            <th>المصروفات</th>
            <th>الربح</th>
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.month}>
              <td>{m.month}</td>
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
