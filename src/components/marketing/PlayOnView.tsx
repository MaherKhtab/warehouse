"use client";
// يشغّل عرضاً مرة واحدة عند ظهوره في الشاشة: يضع data-play، وCSS يتولى الحركة (transform/opacity فقط).
// لا حلقات ولا مؤقتات في JavaScript. دون JavaScript أو مع تقليل الحركة تظهر الحالة النهائية مباشرة (انظر globals.css).
import { useEffect, useRef, useState, type ElementType, type ReactNode } from "react";

export function PlayOnView({
  as: Tag = "div",
  className = "",
  threshold = 0.35,
  children,
  ...rest
}: {
  as?: ElementType;
  className?: string;
  threshold?: number;
  children: ReactNode;
} & Record<`aria-${string}`, string>) {
  const ref = useRef<HTMLElement>(null);
  const [play, setPlay] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      // متصفح قديم: نعرض الحالة النهائية فوراً (عبر callback، لا داخل جسم الأثر)
      const id = requestAnimationFrame(() => setPlay(true));
      return () => cancelAnimationFrame(id);
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setPlay(true);
          io.disconnect(); // مرة واحدة فقط
        }
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);

  return (
    <Tag ref={ref} className={`play ${className}`} data-play={play ? "" : undefined} {...rest}>
      {children}
    </Tag>
  );
}
