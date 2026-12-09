"use client";
// محرك الحركة العام للتطبيق — مكوّن واحد صغير في التخطيط يمنح كل الصفحات طابعاً حياً دون تكرار:
//  1) شريط تقدم كهرماني أعلى الشاشة أثناء الانتقال بين الصفحات (يجيب: «جارٍ فتح الصفحة»).
//  2) ضوء يتبع المؤشر على البطاقات والمؤشرات (.spot) — transform وحده على طبقة مستقلة.
// (ظهور البطاقات عند التمرير: CSS بحت بالخط الزمني للعرض — globals.css؛ وعدّ الأرقام: components/motion/CountUp)
// هذا المكوّن لا يغيّر محتوى React إطلاقاً، فلا تعارض مع الترطيب.
// كل شيء ينام بعد انتهائه (لا حلقات)، ويتوقف كلياً تحت prefers-reduced-motion. انظر .claude/skills/warehouse-motion.
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

function reduced(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function MotionRuntime() {
  const pathname = usePathname();
  const barRef = useRef<HTMLDivElement>(null);
  const lastPath = useRef(pathname);

  // ── 1) شريط الانتقال ──
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      bar.dataset.state = "loading";
      // أمان: انتقال أُلغي أو فشل لا يترك الشريط عالقاً
      clearTimeout(safety);
      safety = setTimeout(() => {
        if (bar.dataset.state === "loading") bar.dataset.state = "idle";
      }, 12_000);
    };
    let safety: ReturnType<typeof setTimeout> | undefined;
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      clearTimeout(safety);
    };
  }, []);
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (bar.dataset.state !== "loading") return;
    bar.dataset.state = "done";
    const id = setTimeout(() => (bar.dataset.state = "idle"), 450);
    return () => clearTimeout(id);
  }, [pathname]);

  // ── 2) الضوء المتتبع للمؤشر ──
  useEffect(() => {
    if (reduced() || !window.matchMedia("(hover: hover)").matches) return;
    let frame = 0;
    let pending: { el: HTMLElement; x: number; y: number } | null = null;
    const onMove = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.(".spot") as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const rtl = getComputedStyle(el).direction === "rtl";
      // المسافة من بداية السطر (اليمين في العربية) — الطبقة مثبتة على inset-inline-start
      pending = { el, x: rtl ? r.right - e.clientX : e.clientX - r.left, y: e.clientY - r.top };
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (!pending) return;
          pending.el.style.setProperty("--mx", `${pending.x}px`);
          pending.el.style.setProperty("--my", `${pending.y}px`);
        });
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      document.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
    };
  }, []);

  return <div ref={barRef} className="route-bar no-print" data-state="idle" aria-hidden="true" />;
}
