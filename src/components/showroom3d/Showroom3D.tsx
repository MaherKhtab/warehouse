"use client";
// معرض «منزلي» ثلاثي الأبعاد: يُحمَّل محرك three.js كسولاً حين يقترب المعرض من الشاشة.
// البديل الخفيف (رسم ثابت بعمق CSS) يُعرض فوراً، ويبقى إن: غاب WebGL، أو الجهاز ضعيف (ذاكرة/أنوية قليلة)،
// أو وضع توفير البيانات مفعّل، أو تعذّر تحميل المحرك (دون اتصال ولم يُخزَّن بعد)، أو فُقد سياق الرسم.
// أزرار القطع تحت المسرح تعمل بلوحة المفاتيح وقارئ الشاشة، وتتحكم بالمشهد نفسه.
import { useEffect, useRef, useState } from "react";
import type { ShowcaseItem } from "@/core/showroom";
import type { ShowroomHandle } from "./engine";
import { ShowroomFallback } from "./ShowroomFallback";

type Status = "idle" | "loading" | "ready" | "fallback";

function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** جهاز ضعيف أو اتصال مقيد → البديل الخفيف بدل تنزيل محرك ثلاثي الأبعاد. */
function prefersLite(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return true;
  if (typeof nav.deviceMemory === "number" && nav.deviceMemory <= 2) return true;
  if (typeof nav.hardwareConcurrency === "number" && nav.hardwareConcurrency <= 2) return true;
  return false;
}

const money = new Intl.NumberFormat("ar", { maximumFractionDigits: 2 });

export function Showroom3D({ items, variant = "hero" }: { items: readonly ShowcaseItem[]; variant?: "hero" | "panel" }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<ShowroomHandle | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    let disposed = false;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        io.disconnect();
        if (!hasWebGL() || prefersLite()) {
          setStatus("fallback");
          return;
        }
        setStatus("loading");
        import("./engine")
          .then(({ createShowroomEngine }) => {
            if (disposed) return;
            engineRef.current = createShowroomEngine({
              canvas,
              container: stage,
              items,
              reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
              coarse: window.matchMedia("(pointer: coarse)").matches,
              onSelect: setSelected,
              onContextLost: () => {
                engineRef.current?.dispose();
                engineRef.current = null;
                setStatus("fallback");
              },
            });
            setStatus("ready");
          })
          .catch(() => {
            if (!disposed) setStatus("fallback");
          });
      },
      { rootMargin: "200px" },
    );
    io.observe(stage);
    return () => {
      disposed = true;
      io.disconnect();
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, [items]);

  const choose = (sku: string | null) => {
    setSelected(sku);
    engineRef.current?.select(sku);
  };

  const onKey = (e: React.KeyboardEvent) => {
    // في RTL: السهم الأيمن يدير الطاولة عكس الأيسر كما يتوقع القارئ العربي
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      engineRef.current?.rotateBy(e.key === "ArrowLeft" ? 0.35 : -0.35);
    }
  };

  const item = items.find((i) => i.sku === selected) ?? null;
  const tall = variant === "hero" ? "h-[22rem] sm:h-[28rem]" : "h-[18rem] sm:h-[22rem]";

  return (
    <figure className="sr3d relative overflow-hidden rounded-[2rem] bg-[radial-gradient(120%_90%_at_50%_10%,#fff7ee,#f1dfcc_60%,#e6ccb1)] ring-1 ring-ink-900/5">
      <div
        ref={stageRef}
        className={`relative ${tall} w-full touch-pan-y select-none`}
        tabIndex={status === "ready" ? 0 : -1}
        onKeyDown={onKey}
        aria-label="معرض ثلاثي الأبعاد: اسحب لتدوير طاولة العرض، واضغط قطعة لعرض تفاصيلها"
        role="application"
      >
        <canvas ref={canvasRef} className={`absolute inset-0 size-full cursor-grab transition-opacity duration-700 active:cursor-grabbing motion-reduce:transition-none ${status === "ready" ? "opacity-100" : "opacity-0"}`} />
        {status !== "ready" ? (
          <div className="absolute inset-0">
            <ShowroomFallback items={items} selected={selected} />
          </div>
        ) : null}
        {status === "loading" ? (
          <span className="absolute start-4 top-4 rounded-full bg-white/80 px-3 py-1 text-xs text-ink-600 shadow-card backdrop-blur" role="status">
            نجهّز المعرض ثلاثي الأبعاد…
          </span>
        ) : null}
        {status === "ready" && !item ? (
          <span className="pointer-events-none absolute start-4 top-4 rounded-full bg-white/80 px-3 py-1 text-xs text-ink-600 shadow-card backdrop-blur">
            اسحب لتدوير الطاولة · اضغط قطعة
          </span>
        ) : null}
        {item ? (
          <div className="sr3d-card absolute end-3 top-3 w-60 rounded-2xl bg-white/90 p-4 shadow-lift ring-1 ring-ink-900/5 backdrop-blur" aria-live="polite">
            <p className="text-xs font-medium text-brand-600">{item.category}</p>
            <p className="mt-0.5 font-bold leading-snug text-ink-900">{item.name}</p>
            <p className="mt-2 text-lg font-bold text-ink-900">
              {money.format(Number(item.price))} <span className="text-xs font-normal text-ink-500">ر.س</span>
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {item.swatches.map((s) => (
                <span key={s} className="size-4 rounded-full ring-1 ring-ink-900/15" style={{ background: s }} aria-hidden="true" />
              ))}
              <span className="text-xs text-ink-500">{item.colors.join(" · ")}</span>
            </div>
            {item.serial ? (
              <p className="mt-2 rounded-lg bg-brand-500/10 px-2 py-1 text-xs text-brand-600">
                رقم تسلسلي لكل جهاز{item.warrantyMonths ? ` · كفالة ${item.warrantyMonths} شهراً` : ""}
              </p>
            ) : null}
            <button type="button" onClick={() => choose(null)} className="mt-3 text-xs text-ink-500 underline-offset-2 hover:underline">
              إغلاق
            </button>
          </div>
        ) : null}
      </div>
      <figcaption className="border-t border-ink-900/5 bg-white/60 px-3 py-2.5 backdrop-blur">
        <ul className="flex gap-1.5 overflow-x-auto pb-0.5" aria-label="قطع المعرض">
          {items.map((i) => (
            <li key={i.sku} className="shrink-0">
              <button
                type="button"
                onClick={() => choose(selected === i.sku ? null : i.sku)}
                aria-pressed={selected === i.sku}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors ${
                  selected === i.sku ? "bg-brand-600 text-white" : "bg-white text-ink-700 ring-1 ring-ink-900/10 hover:ring-brand-400"
                }`}
              >
                <span className="size-2.5 rounded-full ring-1 ring-ink-900/10" style={{ background: i.swatches[0] }} aria-hidden="true" />
                {i.name}
              </button>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
