"use client";
// «حلقة المستودع» — العنصر المميز لبرج المراقبة (انظر DESIGN.md).
// الهندسة من core/dashboard/tower-layout (مُتحقَّق منها رقمياً)؛ هنا الرسم والحركة فقط:
// كل طرد يدور حول مركز الحلقة (transform: rotate وحده)، يتسارع عند الظهور ثم يهدأ حتى التوقف،
// ويستيقظ عند المرور أو التركيز، ويتوقف خارج الشاشة، وثابت تماماً تحت تقليل الحركة.
import Link from "next/link";
import { useEffect, useRef, type CSSProperties } from "react";
import { parcelAngle, RING, type TowerLayout } from "@/core/dashboard/tower-layout";
import { STATION_TEXT } from "./station-text";

export interface RingFigures {
  ordersInFlight: number;
  discrepancies: number;
  days: number;
}

const fmt = (n: number) => n.toLocaleString("en-US");

export function WarehouseRing({ layout, figures }: { layout: TowerLayout; figures: RingFigures }) {
  const stageRef = useRef<HTMLDivElement>(null);
  useRingMotion(stageRef);
  const balanced = figures.discrepancies === 0;
  const summary = layout.stations
    .map((s, i) => `${STATION_TEXT[s.key].label}: ${s.value}${s.stalled ? " (متوقفة)" : ""}، ${STATION_TEXT[s.key].flowLabel} ${layout.arcs[i]?.flow ?? 0}`)
    .join("؛ ");

  return (
    <div className="relative mx-auto w-full max-w-[34rem]">
      <p id="ring-summary" className="sr-only">
        {summary}
      </p>
      {/* مخطط هندسي بإحداثيات مادية: dir=ltr للرسم فقط، والنصوص داخله عربية */}
      <div
        ref={stageRef}
        dir="ltr"
        className="ring-stage ring-in relative aspect-square w-full"
        style={{ containerType: "inline-size" }}
        aria-describedby="ring-summary"
        data-ring
      >
        <svg viewBox="0 0 100 100" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
          <defs>
            <radialGradient id="ring-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" style={{ stopColor: "rgb(var(--brand-glow-rgb) / 0.3)" }} />
              <stop offset="70%" style={{ stopColor: "rgb(var(--brand-glow-rgb) / 0.02)" }} />
              <stop offset="100%" stopColor="transparent" />
            </radialGradient>
          </defs>
          <circle cx="50" cy="50" r={layout.coreRadius + 2} fill="url(#ring-glow)" />
          {/* مسار الحلقة الكامل: خافت ولا يدّعي رقماً */}
          <circle cx="50" cy="50" r={RING.radius} fill="none" stroke="rgb(255 255 255 / 0.06)" strokeWidth="3.2" />
          {layout.arcs.map((a) =>
            a.flow > 0 ? (
              <path key={a.from} d={a.path} fill="none" style={{ stroke: "rgb(var(--brand-glow-rgb) / 0.6)" }} strokeWidth={a.thickness} strokeLinecap="round" />
            ) : (
              <path key={a.from} d={a.path} fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth="0.5" strokeDasharray="1 1.6" />
            ),
          )}
        </svg>

        {/* الطرود: غلاف بلا حجم في المركز يدور، والطرد على نصف القطر فوقه */}
        {layout.arcs.map((a) =>
          a.phases.map((phase, i) => (
            <span
              key={`${a.from}-${i}`}
              className="ring-parcel absolute start-1/2 top-1/2 size-0"
              style={{ transform: `rotate(${parcelAngle(a, phase)}deg)` }}
              data-start={a.startAngle}
              data-end={a.endAngle}
              data-phase={phase}
              data-duration={a.durationMs}
              aria-hidden="true"
            >
              <span
                className="absolute rounded-[2px] bg-brand-300 shadow-[0_0_0.6cqw_rgb(var(--brand-glow-rgb)/0.55)]"
                style={{
                  width: `${layout.parcel}cqw`,
                  height: `${layout.parcel}cqw`,
                  top: `${-layout.radius - layout.parcel / 2}cqw`,
                  insetInlineStart: `${-layout.parcel / 2}cqw`,
                }}
              />
            </span>
          )),
        )}

        {/* المركز: الطلبات قيد التنفيذ وحالة الدفتر */}
        <div
          className="absolute flex flex-col items-center justify-center rounded-full bg-night/85 text-center ring-1 ring-white/10"
          style={{
            width: `${layout.coreRadius * 2}cqw`,
            height: `${layout.coreRadius * 2}cqw`,
            insetInlineStart: `${50 - layout.coreRadius}cqw`,
            top: `${50 - layout.coreRadius}cqw`,
          }}
        >
          <span className="text-[max(10px,2.2cqw)] text-ink-600">طلبات قيد التنفيذ</span>
          <span className="ltr-value text-[max(22px,8.5cqw)] font-bold leading-none tabular-nums text-white">{fmt(figures.ordersInFlight)}</span>
          <span
            className={`mt-[1.4cqw] rounded-full px-[1.6cqw] py-[0.5cqw] text-[max(9px,1.9cqw)] font-medium ${
              balanced ? "bg-emerald-400/15 text-emerald-300" : "bg-rose-400/15 text-rose-300"
            }`}
          >
            {balanced ? "الدفتر متوازن ✓" : `${figures.discrepancies} فروقات في الدفتر`}
          </span>
        </div>

        {/* المحطات: قطرها لوغاريتمي من طابورها الحقيقي */}
        {layout.stations.map((s, i) => {
          const t = STATION_TEXT[s.key];
          const hub = s.key === "storage";
          return (
            // بلا dir هنا: موضع المحطة بإحداثيات الرسم المادية نفسها التي تُرسم بها الأقواس والطرود
            // (dir=rtl على العنصر يقلب inset-inline-start فتنعكس المحطات عن مساراتها)
            <Link
              key={s.key}
              href={t.href}
              className={`ring-station group absolute flex flex-col items-center justify-center rounded-full text-center transition-[box-shadow,background-color] duration-200 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-400/60 ${
                hub
                  ? "bg-paper shadow-glow ring-2 ring-brand-400/70 hover:bg-ink-100"
                  : s.stalled
                    ? "bg-paper ring-2 ring-amber-400/70 hover:bg-ink-100"
                    : "bg-paper ring-1 ring-white/15 hover:bg-ink-100 hover:ring-brand-400/60"
              }`}
              style={
                {
                  "--i": i,
                  width: `${s.size}cqw`,
                  height: `${s.size}cqw`,
                  insetInlineStart: `${s.x - s.size / 2}cqw`,
                  top: `${s.y - s.size / 2}cqw`,
                } as CSSProperties
              }
              aria-label={`${t.label}: ${s.value} ${t.unit}${s.stalled ? " — متوقفة: طابور بلا تدفق" : ""}`}
            >
              <span dir="rtl" className={`max-w-[86%] truncate text-[max(9px,1.9cqw)] font-semibold ${hub ? "text-brand-300" : "text-ink-800"}`}>{t.label}</span>
              <span className="ltr-value text-[max(11px,3.1cqw)] font-bold leading-tight tabular-nums text-white">{fmt(s.value)}</span>
              {s.stalled ? (
                <span className="absolute -top-[0.4cqw] end-[12%] size-[max(8px,1.8cqw)] rounded-full bg-amber-400 ring-2 ring-night" aria-hidden="true">
                  <span className="ring-ping absolute inset-0 rounded-full bg-amber-400" />
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

/* ─────────────── الحركة: Web Animations على rotate وحده؛ JS يغيّر السرعة فقط ثم ينام ─────────────── */

function useRingMotion(stageRef: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (still.matches) return; // صورة ثابتة صحيحة: كل طرد في زاوية طوره

    let anims: Animation[] = [];
    let rate = 0;
    let target = 0;
    let frame = 0;
    let last = 0;
    let rest: ReturnType<typeof setTimeout> | undefined;

    anims = [...stage.querySelectorAll<HTMLElement>(".ring-parcel")].map((el) => {
      const start = Number(el.dataset.start);
      const end = Number(el.dataset.end);
      const duration = Number(el.dataset.duration);
      const phase = Number(el.dataset.phase);
      const anim = el.animate([{ transform: `rotate(${start}deg)` }, { transform: `rotate(${end}deg)` }], { duration, iterations: Infinity });
      anim.pause();
      anim.currentTime = phase * duration;
      return anim;
    });

    function step(now: number) {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      rate += (target - rate) * (1 - Math.exp(-dt * (target > rate ? 2.4 : 0.85)));
      if (target === 0 && rate < 0.015) {
        rate = 0;
        frame = 0;
        anims.forEach((a) => a.pause());
        return;
      }
      anims.forEach((a) => {
        a.playbackRate = rate;
      });
      frame = Math.abs(target - rate) > 0.004 ? requestAnimationFrame(step) : 0;
    }

    function run(speed: number) {
      target = speed;
      if (frame || (speed === 0 && rate === 0)) return;
      anims.forEach((a) => {
        a.playbackRate = Math.max(rate, 0.001);
        if (a.playState !== "running") a.play();
      });
      last = performance.now();
      frame = requestAnimationFrame(step);
    }

    function rev(speed: number, ms?: number) {
      clearTimeout(rest);
      run(speed);
      if (ms) rest = setTimeout(() => run(0), ms);
    }

    const io = new IntersectionObserver(([entry]) => (entry?.isIntersecting ? rev(1, 6000) : rev(0)), { threshold: 0.3 });
    io.observe(stage);
    const onEnter = () => rev(1.5);
    const onLeave = () => rev(0);
    const onFocus = () => rev(1, 4000);
    stage.addEventListener("pointerenter", onEnter);
    stage.addEventListener("pointerleave", onLeave);
    stage.addEventListener("focusin", onFocus);
    const onMotionPref = () => {
      if (still.matches) {
        rev(0);
        anims.forEach((a) => a.cancel());
        anims = [];
      }
    };
    still.addEventListener("change", onMotionPref);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(rest);
      io.disconnect();
      stage.removeEventListener("pointerenter", onEnter);
      stage.removeEventListener("pointerleave", onLeave);
      stage.removeEventListener("focusin", onFocus);
      still.removeEventListener("change", onMotionPref);
      anims.forEach((a) => a.cancel());
    };
  }, [stageRef]);
}
