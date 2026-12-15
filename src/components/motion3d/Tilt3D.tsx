"use client";
// ميلان ثلاثي الأبعاد ناعم (3D Tilt) مع عمق للطبقات الداخلية ولمعة تتبع المؤشر.
// - المؤشر: البطاقة تميل نحوه؛ اللمس: تميل مع السحب وتعود بنعومة عند الرفع.
// - كل شيء عبر متغيرات CSS في rAF (لا إعادة رسم React)، والتحويل transform فقط (على المركّب).
// - prefers-reduced-motion: لا ميلان إطلاقاً، والبطاقة تبقى ثابتة وقابلة للنقر كالمعتاد.
// الطبقات الداخلية تُعطى data-depth="1..3" لتبرز بعمق (translateZ) داخل المنظور.
import { useEffect, useRef, type ReactNode } from "react";

export function Tilt3D({
  children,
  className = "",
  max = 9,
  glare = true,
}: {
  children: ReactNode;
  className?: string;
  /** أقصى ميلان بالدرجات. */
  max?: number;
  glare?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) return;
    let raf = 0;
    let rx = 0;
    let ry = 0;
    let gx = 50;
    let gy = 50;
    let active = false;
    const apply = () => {
      raf = 0;
      el.style.setProperty("--tilt-rx", `${rx.toFixed(2)}deg`);
      el.style.setProperty("--tilt-ry", `${ry.toFixed(2)}deg`);
      el.style.setProperty("--tilt-gx", `${gx.toFixed(1)}%`);
      el.style.setProperty("--tilt-gy", `${gy.toFixed(1)}%`);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const track = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const px = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const py = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      ry = (px - 0.5) * 2 * max;
      rx = -(py - 0.5) * 2 * max;
      gx = px * 100;
      gy = py * 100;
      schedule();
    };
    const enter = (e: PointerEvent) => {
      // اللمس: الميلان مع السحب فقط (لا يُحجز التمرير: touch-action يبقى للصفحة)
      if (e.pointerType === "touch" && e.type === "pointerenter") return;
      active = true;
      el.dataset.tilting = "";
      track(e);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch" && !active) return;
      if (active) track(e);
    };
    const leave = () => {
      active = false;
      delete el.dataset.tilting;
      rx = ry = 0;
      gx = gy = 50;
      schedule();
    };
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerdown", enter);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    const up = (e: PointerEvent) => {
      if (e.pointerType === "touch") leave();
    };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", leave);
    const onReduced = () => reduced.matches && leave();
    reduced.addEventListener("change", onReduced);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerdown", enter);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", leave);
      reduced.removeEventListener("change", onReduced);
    };
  }, [max]);

  return (
    <div ref={ref} className={`tilt3d ${className}`}>
      <div className="tilt3d-inner">
        {children}
        {glare ? <span className="tilt3d-glare" aria-hidden="true" /> : null}
      </div>
    </div>
  );
}
