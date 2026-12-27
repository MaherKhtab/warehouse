"use client";
// النقاط السائرة على مسارات «التدفّق الحيّ». خفيفة عمداً: صورة نقطة جاهزة تُنسخ (لا رسم أقواس)، 24 إطاراً،
// تتوقف خارج الشاشة وعند إخفاء التبويب ومع تقليل الحركة، ولها زر إيقاف.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { at, buildPaths, STAGES, type FlowModel, type LanePath } from "@/core/flow/geometry";

const FRAME = 1000 / 24;

function sprite(color: string, r: number, dpr: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = Math.ceil(r * 2 * dpr);
  const g = c.getContext("2d")!;
  g.fillStyle = color;
  g.beginPath();
  g.arc(c.width / 2, c.width / 2, c.width / 2, 0, Math.PI * 2);
  g.fill();
  return c;
}

export function FlowDots({ model, children, footer }: { model: FlowModel; children: ReactNode; footer: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext("2d");
    if (!el || !g) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const wide = window.matchMedia("(min-width: 40rem)");
    const css = getComputedStyle(document.documentElement);
    const accent = css.getPropertyValue("--color-brand-400").trim();
    const gold = css.getPropertyValue("--color-gold").trim();
    let dots: { p: LanePath; t: number; v: number; off: number; img: HTMLCanvasElement; r: number }[] = [];
    let k = 1;
    let dpr = 1;
    let timer = 0;
    let last = 0;
    let visible = false;

    function layout() {
      // الصفحة مخفية (Next يبقي الصفحة السابقة في المستند): لا رسم على لوحة بلا حجم
      if (!el!.clientWidth || !el!.clientHeight) {
        dots = [];
        return;
      }
      const { W, H, chip, R } = STAGES[wide.matches ? "wide" : "narrow"];
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      k = el!.clientWidth / W;
      el!.width = Math.round(el!.clientWidth * dpr);
      el!.height = Math.round(el!.clientHeight * dpr);
      const [ra, rg] = wide.matches ? [2.6, 3.8] : [1.7, 2.4];
      const a = sprite(accent, ra * k, dpr);
      const o = sprite(gold, rg * k, dpr);
      // توزيع ثابت (بلا عشوائية): نفس البيانات = نفس الصورة
      dots = buildPaths(model, W, H, W * chip, R * 0.94).flatMap((p, j) =>
        Array.from({ length: p.dots }, (_, i) => {
          const isGold = (i + j) % 4 === 0;
          return {
            p,
            t: (i / p.dots + j * 0.137) % 1,
            v: 0.12 + ((i * 7 + j * 3) % 5) * 0.012,
            off: (((i * 37 + j * 11) % 100) / 100 - 0.5) * p.width * 0.7,
            img: isGold ? o : a,
            r: isGold ? rg : ra,
          };
        }),
      );
    }

    function paint(dt: number) {
      g!.setTransform(1, 0, 0, 1, 0, 0);
      g!.clearRect(0, 0, el!.width, el!.height);
      const s = k * dpr;
      for (const d of dots) {
        d.t = (d.t + d.v * dt) % 1;
        const fade = Math.min(1, d.t * 7, (1 - d.t) * 7);
        for (let q = 0; q < 3; q++) {
          const [x, y] = at(d.p.points, Math.max(0, d.t - q * 0.016));
          g!.globalAlpha = Math.max(0, fade * (1 - q * 0.36));
          g!.drawImage(d.img, (x - d.r) * s, (y + d.off - d.r) * s);
        }
      }
    }

    // مؤقّت بمعدل ثابت ثم إطار واحد: لا نستيقظ 60 مرة لنرسم 24
    const tick = () => {
      timer = 0;
      if (!visible || document.hidden || reduced.matches) return;
      requestAnimationFrame((now) => {
        paint(Math.min((now - last) / 1000, 0.1));
        last = now;
        if (!timer) timer = window.setTimeout(tick, FRAME - 8);
      });
    };
    const wake = () => {
      if (timer || paused || !visible || document.hidden || reduced.matches) return;
      last = performance.now();
      timer = window.setTimeout(tick, 0);
    };
    const ro = new ResizeObserver(() => {
      layout();
      paint(0);
    });
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      wake();
    });
    io.observe(el);
    document.addEventListener("visibilitychange", wake);
    reduced.addEventListener("change", wake);
    return () => {
      visible = false;
      clearTimeout(timer);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", wake);
      reduced.removeEventListener("change", wake);
    };
  }, [model, paused]);

  return (
    <>
      <div dir="ltr" className="relative aspect-[400/340] w-full sm:aspect-[1000/540]">
        {children}
        <canvas ref={canvas} className="pointer-events-none absolute inset-0 size-full" aria-hidden="true" />
      </div>
      <figcaption className="mt-3 flex items-start justify-between gap-3 text-xs leading-relaxed text-ink-500">
        {footer}
        <button type="button" onClick={() => setPaused((p) => !p)} aria-pressed={paused} className="shrink-0 rounded-md px-2 py-0.5 hover:bg-white/10 motion-reduce:hidden">
          {paused ? "تشغيل الحركة" : "إيقاف الحركة"}
        </button>
      </figcaption>
    </>
  );
}
