"use client";
// اختيار مقسّم (أنواع الحركات، تجميع/تفكيك): مؤشر داكن ينزلق إلى الخيار النشط بـ transform فقط.
// القياس يُكتب مباشرة على عنصر المؤشر (لا حالة React لكل إطار)، ويراعي الاتجاه (RTL/LTR).
import { useLayoutEffect, useRef } from "react";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  const groupRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const first = useRef(true);

  useLayoutEffect(() => {
    const group = groupRef.current;
    const pill = pillRef.current;
    if (!group || !pill) return;
    const place = () => {
      const active = group.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(value)}"]`);
      if (!active) return;
      const g = group.getBoundingClientRect();
      const a = active.getBoundingClientRect();
      const rtl = getComputedStyle(group).direction === "rtl";
      // المؤشر مثبت في بداية السطر؛ نزيحه بالمسافة من البداية (موجبة في LTR، سالبة في RTL)
      const fromStart = rtl ? g.right - a.right : a.left - g.left;
      pill.style.width = `${a.width}px`;
      pill.style.height = `${a.height}px`;
      pill.style.transform = `translate(${rtl ? -fromStart : fromStart}px, ${a.top - g.top}px)`;
      if (first.current) {
        pill.style.transition = "none"; // الموضع الأول بلا انزلاق
        first.current = false;
        requestAnimationFrame(() => {
          pill.style.transition = "";
        });
      }
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(group);
    return () => ro.disconnect();
  }, [value]);

  return (
    <div ref={groupRef} role="radiogroup" aria-label={label} className="relative flex flex-wrap gap-1 rounded-2xl bg-ink-100/80 p-1">
      <span
        ref={pillRef}
        aria-hidden="true"
        className="pointer-events-none absolute start-0 top-0 rounded-xl bg-ink-900 shadow-[0_4px_12px_-6px_rgb(17_24_39/0.7)] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
      />
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            data-value={o.value}
            onClick={() => onChange(o.value)}
            className={`relative z-10 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-400/50 ${
              active ? "text-white" : "text-ink-600 hover:text-ink-900"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
