"use client";
// رقم يُعدّ من الصفر إلى قيمته عند ظهوره أول مرة — بعد ترطيب المكوّن نفسه (لا تعارض مع نص الخادم).
// النص النهائي هو نص الخادم حرفياً؛ التحديث مباشر في DOM (لا حالة React لكل إطار). ثابت تحت تقليل الحركة.
import { useEffect, useRef } from "react";

const EASE = (t: number) => 1 - Math.pow(2, -10 * t);

export function CountUp({ value, children }: { value: number; children: React.ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || value === 0 || !Number.isFinite(value)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || typeof IntersectionObserver === "undefined") return;
    const final = el.textContent ?? "";
    const grouped = final.includes(",");
    const decimals = Number.isInteger(value) ? 0 : Math.min(2, (String(value).split(".")[1] ?? "").length);
    const fmt = (v: number) =>
      grouped ? v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : v.toFixed(decimals);
    let frame = 0;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / 900);
        el.textContent = t < 1 ? fmt(value * EASE(t)) : final;
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
      el.textContent = final;
    };
  }, [value]);
  return <span ref={ref}>{children}</span>;
}
