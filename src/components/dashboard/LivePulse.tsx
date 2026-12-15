"use client";
// «نبض المستودع» — أرقام كبيرة حيّة ومنحنى يومي للوارد والصادر، بأسلوب منصات البيانات الاحترافية.
// كل رقم من الدفتر مباشرة (getDailyFlow + getDockData). المنحنى يُرسم مرة عند الظهور (transform فقط)،
// والمؤشر يُظهر أرقام أي يوم. ثابت تحت تقليل الحركة.
import { TERMS } from "@/core/edition";
import { useEffect, useRef } from "react";
import { CountUp } from "@/components/motion/CountUp";
import type { DailyFlow } from "@/core/services/dashboard";

const VW = 640;
const VH = 170;
const PAD = 10;

/** منحنى ناعم (Catmull-Rom → Bézier) عبر النقاط. */
function smooth(points: [number, number][]): string {
  if (points.length < 2) return "";
  let d = `M${points[0]![0].toFixed(1)},${points[0]![1].toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = Math.min(VH - PAD, p1[1] + (p2[1] - p0[1]) / 6);
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = Math.min(VH - PAD, p2[1] - (p3[1] - p1[1]) / 6);
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

function trend(series: number[]): number | null {
  const last = series.slice(-7).reduce((a, b) => a + b, 0);
  const prev = series.slice(-14, -7).reduce((a, b) => a + b, 0);
  if (prev === 0) return null;
  return Math.round(((last - prev) / prev) * 100);
}

const fmt = (n: number) => n.toLocaleString("en-US");
const dayLabel = (iso: string) =>
  new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

export function LivePulse({
  daily,
  itemsOnHand,
  internalTransfers,
  discrepancies,
}: {
  daily: DailyFlow[];
  itemsOnHand: number;
  internalTransfers: number;
  discrepancies: number;
}) {
  const inbound = daily.map((d) => d.inbound);
  const outbound = daily.map((d) => d.outbound);
  const totalIn = inbound.reduce((a, b) => a + b, 0);
  const totalOut = outbound.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...inbound, ...outbound);
  const n = daily.length;
  const x = (i: number) => (n <= 1 ? VW / 2 : (i / (n - 1)) * VW);
  const y = (v: number) => VH - PAD - (v / max) * (VH - PAD * 3);
  const inPts = inbound.map((v, i): [number, number] => [x(i), y(v)]);
  const outPts = outbound.map((v, i): [number, number] => [x(i), y(v)]);
  const inLine = smooth(inPts);
  const outLine = smooth(outPts);
  const area = (line: string) => `${line} L${VW},${VH} L0,${VH} Z`;

  const figures = [
    { key: "in", label: `وارد آخر ${n} يوماً`, value: totalIn, delta: trend(inbound), tone: "text-brand-600", dot: "bg-brand-500" },
    { key: "out", label: `صادر آخر ${n} يوماً`, value: totalOut, delta: trend(outbound), tone: "text-rose-600", dot: "bg-rose-500" },
    { key: "items", label: "أصناف بالرصيد الآن", value: itemsOnHand, delta: null, tone: "text-ink-900", dot: null },
    { key: "moves", label: "نقل داخلي بين الرفوف", value: internalTransfers, delta: null, tone: "text-ink-900", dot: null },
  ];

  const chartRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = chartRef.current;
    const cursor = cursorRef.current;
    const tip = tipRef.current;
    if (!el || !cursor || !tip || n < 2) return;
    let cleanupIo: (() => void) | undefined;
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.setAttribute("data-armed", "");
      const io = new IntersectionObserver(
        ([e]) => {
          if (e?.isIntersecting) {
            el.setAttribute("data-play", "");
            io.disconnect();
          }
        },
        { threshold: 0.3 },
      );
      io.observe(el);
      cleanupIo = () => io.disconnect();
    }
    const move = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const t = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
      const i = Math.round(t * (n - 1));
      const px = (i / (n - 1)) * r.width;
      cursor.style.transform = `translateX(${px}px)`;
      cursor.style.opacity = "1";
      const d = daily[i]!;
      tip.innerHTML = "";
      const h = document.createElement("b");
      h.textContent = dayLabel(d.day);
      const a = document.createElement("span");
      a.className = "in";
      a.textContent = `وارد ${d.inbound}`;
      const b = document.createElement("span");
      b.className = "out";
      b.textContent = `صادر ${d.outbound}`;
      tip.append(h, a, b);
      const tw = tip.offsetWidth;
      tip.style.transform = `translateX(${Math.min(r.width - tw, Math.max(0, px - tw / 2))}px)`;
      tip.style.opacity = "1";
    };
    const leave = () => {
      cursor.style.opacity = "0";
      tip.style.opacity = "0";
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      cleanupIo?.();
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, [daily, n]);

  return (
    <section aria-labelledby="pulse-title" className="pulse overflow-hidden rounded-[1.75rem] bg-white shadow-lift ring-1 ring-ink-900/5">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 sm:px-7 sm:pt-6">
        <div className="flex items-center gap-2.5">
          <span className="pulse-live" aria-hidden="true" />
          <h2 id="pulse-title" className="text-lg font-semibold text-ink-900">
            نبض {TERMS.thePlace}
          </h2>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ${
            discrepancies === 0 ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-rose-50 text-rose-700 ring-rose-200"
          }`}
        >
          {discrepancies === 0 ? "الدفتر متوازن — كل قطعة لها مصدر ووجهة" : `${discrepancies} فروقات في الجرد تحتاج مراجعة`}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-y-5 px-5 pt-5 sm:px-7 lg:grid-cols-4">
        {figures.map((f) => (
          <div key={f.key} className="min-w-0">
            <dt className="flex items-center gap-1.5 text-xs text-ink-500">
              {f.dot ? <span aria-hidden="true" className={`size-2 rounded-full ${f.dot}`} /> : null}
              {f.label}
            </dt>
            <dd className="mt-1 flex items-baseline gap-2">
              <span className={`ltr-value text-[2.1rem] font-semibold leading-none tracking-tight tabular-nums sm:text-[2.6rem] ${f.tone}`}>
                <CountUp value={f.value}>{fmt(f.value)}</CountUp>
              </span>
              {f.delta !== null ? (
                <span
                  className={`ltr-value rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                    f.delta >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-ink-100 text-ink-600"
                  }`}
                  title="آخر 7 أيام مقارنة بالأسبوع الذي قبله"
                >
                  {f.delta >= 0 ? "▲" : "▼"} {Math.abs(f.delta)}%
                </span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>

      <div className="px-5 pb-5 pt-4 sm:px-7 sm:pb-6">
        <div ref={chartRef} className="pulse-chart" role="img" aria-label={`منحنى يومي: ${fmt(totalIn)} حركة وارد و${fmt(totalOut)} حركة صادر خلال ${n} يوماً`}>
          <svg viewBox={`0 0 ${VW} ${VH}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <defs>
              <linearGradient id="pulse-in" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#14b8a6" stopOpacity="0.28" />
                <stop offset="1" stopColor="#14b8a6" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="pulse-out" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#f43f5e" stopOpacity="0.18" />
                <stop offset="1" stopColor="#f43f5e" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0.25, 0.5, 0.75].map((g) => (
              <line key={g} x1="0" x2={VW} y1={PAD + g * (VH - PAD * 2)} y2={PAD + g * (VH - PAD * 2)} stroke="rgb(15 23 42 / 0.06)" vectorEffect="non-scaling-stroke" />
            ))}
            <g className="pulse-draw">
              <path d={area(outLine)} fill="url(#pulse-out)" />
              <path d={area(inLine)} fill="url(#pulse-in)" />
              <path d={outLine} fill="none" stroke="#f43f5e" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinecap="round" />
              <path d={inLine} fill="none" stroke="#0d9488" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinecap="round" />
            </g>
          </svg>
          <div className="pulse-cover" aria-hidden="true" />
          <div ref={cursorRef} className="pulse-cursor" aria-hidden="true" />
          <div ref={tipRef} className="pulse-tip" aria-hidden="true" />
        </div>
        <div className="mt-2 flex justify-between text-[11px] text-ink-400" dir="ltr">
          <span>{daily[0] ? dayLabel(daily[0].day) : ""}</span>
          <span>اليوم</span>
        </div>
      </div>
    </section>
  );
}
