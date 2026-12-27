"use client";
// موجة من مستوى الصوت الحقيقي: ساكنة في الصمت، وتتحرك بما يُقال. transform وحده؛ وتحت تقليل الحركة تبقى ثابتة.
import { useEffect, useRef, type RefObject } from "react";

export function VoiceWave({ level, bars = 5, className = "h-4" }: { level: RefObject<number>; bars?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const tick = (t: number) => {
      const l = level.current ?? 0;
      for (let i = 0; i < el.children.length; i++) {
        const wobble = 0.55 + 0.45 * Math.sin(t / 95 + i * 1.25);
        (el.children[i] as HTMLElement).style.transform = `scaleY(${Math.min(1, 0.22 + l * wobble * 1.1)})`;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [level]);
  return (
    <span ref={ref} aria-hidden="true" className={`flex items-center gap-[3px] ${className}`}>
      {Array.from({ length: bars }, (_, i) => (
        <span key={i} className="h-full w-[3px] origin-center rounded-full bg-current" style={{ transform: "scaleY(0.35)" }} />
      ))}
    </span>
  );
}
