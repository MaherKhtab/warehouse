"use client";
// «المستودع الحي» — مشهد ثلاثي الأبعاد تفاعلي (تدوير/إزاحة/تقريب، والضغط على منطقة أو عامل أو بوابة).
// يُحمَّل محرك three.js كسولاً عند اقتراب المشهد من الشاشة، مع حالة تحميل هادئة، ويعود للرسم الثابت إن غاب WebGL.
// React لا يعيد الرسم في أي إطار: الحالة تتغير فقط عند تحميل، أو ضغط، أو إيقاف.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { DockData } from "@/core/dashboard/dock-layout";
import { buildSceneModel, type SceneFigures, type SceneInfo } from "./scene-model";
import type { EngineHandle } from "./engine";

type Status = "idle" | "loading" | "ready" | "fallback";

const TONE: Record<SceneInfo["tone"], string> = {
  brand: "wl-tone-brand",
  in: "wl-tone-in",
  out: "wl-tone-out",
  neutral: "wl-tone-neutral",
};

function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

export function WarehouseLive({
  data,
  figures,
  showcase = false,
  variant = "panel",
  fallback,
}: {
  data: DockData;
  figures: SceneFigures;
  showcase?: boolean;
  /** hero: المسرح الكبير في الصفحة العامة؛ panel: لوحة التحكم. */
  variant?: "hero" | "panel";
  /** ما يُعرض إن لم يتوفر WebGL أو فُقد السياق. */
  fallback?: ReactNode;
}) {
  const model = useMemo(() => buildSceneModel(data, figures, showcase), [data, figures, showcase]);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tagRefs = useRef(new Map<string, HTMLElement>());
  const engineRef = useRef<EngineHandle | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [selected, setSelected] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [coarse, setCoarse] = useState(false);
  const [orbit, setOrbit] = useState(false);

  // تحميل كسول: لا يُطلب three.js إلا حين يقترب المسرح من الشاشة
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let disposed = false;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        setReduced(reducedMotion);
        setCoarse(window.matchMedia("(pointer: coarse)").matches);
        if (!hasWebGL()) {
          setStatus("fallback");
          return;
        }
        setStatus("loading");
        import("./engine")
          .then(({ createWarehouseEngine }) => {
            if (disposed) return;
            engineRef.current = createWarehouseEngine({
              canvas,
              container: stage,
              model,
              tags: () => tagRefs.current,
              reducedMotion,
              autoTour: variant === "hero",
              onPick: (id) => setSelected(id),
              onReady: () => setStatus("ready"),
              onLost: () => setStatus("fallback"),
            });
          })
          .catch(() => setStatus("fallback"));
      },
      { rootMargin: "300px" },
    );
    io.observe(stage);
    return () => {
      disposed = true;
      io.disconnect();
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, [model, variant]);

  useEffect(() => {
    engineRef.current?.select(selected);
  }, [selected]);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  const togglePause = useCallback(() => {
    setPaused((p) => {
      engineRef.current?.setPaused(!p);
      return !p;
    });
  }, []);
  const toggleOrbit = useCallback(() => {
    setOrbit((o) => {
      engineRef.current?.setTouchOrbit(!o);
      return !o;
    });
  }, []);

  const info = selected ? model.info[selected] : null;
  const inbound = model.info["gate:in"].rows[0].value;
  const outbound = model.info["gate:out"].rows[0].value;
  const balanced = figures.discrepancies === 0;
  const hero = variant === "hero";

  if (status === "fallback" && fallback) return <>{fallback}</>;

  return (
    <section
      aria-labelledby="wl-title"
      className={`wl ${hero ? "wl-hero" : "wl-panel"}`}
      data-status={status}
    >
      <div className="wl-head">
        <div className="min-w-0">
          <h2 id="wl-title" className="wl-title">
            {showcase ? "المستودع التجريبي، حيّاً" : "مستودعك الآن"}
          </h2>
          <p className="wl-sub">
            {showcase ? "هذا المستودع الجاهز الذي تحصل عليه عند التسجيل. " : ""}
            كل منصة مرصوصة صنفٌ برصيد في موقعه، وكل طرد حركة مسجّلة في الدفتر.
          </p>
        </div>
        <span className={`wl-ledger ${balanced ? "ok" : "bad"}`}>
          <span aria-hidden="true" className="wl-dot" />
          {balanced ? "الدفتر متوازن" : <><span className="tabular-nums">{figures.discrepancies}</span> فروقات في الجرد</>}
        </span>
      </div>

      <div ref={stageRef} className="wl-stage" data-orbit={orbit ? "" : undefined}>
        <canvas ref={canvasRef} className="wl-canvas" role="img" aria-label={model.summary} />

        {status !== "ready" ? (
          <div className="wl-loading" role="status">
            <div className="wl-loading-grid" aria-hidden="true" />
            <span className="wl-loading-text">نجهّز المستودع ثلاثي الأبعاد…</span>
            <span className="wl-loading-bar" aria-hidden="true">
              <span />
            </span>
          </div>
        ) : null}

        {/* لافتات المناطق والبوابات: أزرار حقيقية (لوحة المفاتيح وقارئ الشاشة)، تُثبَّت على المشهد بالـ transform */}
        <div className="wl-tags" aria-label="مناطق التخزين والبوابات">
          {model.anchors.map((a) => (
            <button
              key={a.id}
              type="button"
              ref={(el) => {
                if (el) tagRefs.current.set(a.id, el);
                else tagRefs.current.delete(a.id);
              }}
              className={`wl-tag ${TONE[a.tone]}`}
              aria-pressed={selected === a.id}
              aria-label={`${model.info[a.id].title}: ${a.value.toLocaleString("en-US")}`}
              onClick={() => setSelected((s) => (s === a.id ? null : a.id))}
            >
              <b className={a.id.startsWith("rack") ? "ltr-value" : undefined}>{a.label}</b>
              <span className="tabular-nums">{a.value.toLocaleString("en-US")}</span>
            </button>
          ))}
        </div>

        <ul className="wl-legend" aria-label="مفتاح الألوان">
          <li><span className="wl-swatch in" aria-hidden="true" />وارد <b className="tabular-nums">{inbound}</b></li>
          <li><span className="wl-swatch out" aria-hidden="true" />صادر <b className="tabular-nums">{outbound}</b></li>
          <li><span className="wl-swatch crew" aria-hidden="true" />عمال ورافعات — اضغط لتعرف دورهم</li>
        </ul>

        <div className="wl-tools" role="toolbar" aria-label="التحكم بالمشهد">
          {coarse ? (
            <button type="button" className="wl-tool wide" aria-pressed={orbit} onClick={toggleOrbit}>
              {orbit ? "إنهاء التحريك" : "حرّك المشهد"}
            </button>
          ) : null}
          {!reduced ? (
            <button type="button" className="wl-tool" aria-pressed={paused} aria-label={paused ? "تشغيل الحركة" : "إيقاف الحركة"} title={paused ? "تشغيل الحركة" : "إيقاف الحركة"} onClick={togglePause}>
              <svg viewBox="0 0 20 20" aria-hidden="true">
                {paused ? <path d="M6.5 4.5v11l9-5.5z" fill="currentColor" /> : <path d="M6.5 4.5v11M13.5 4.5v11" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />}
              </svg>
            </button>
          ) : null}
          <button type="button" className="wl-tool" aria-label="تقريب" title="تقريب" onClick={() => engineRef.current?.zoom(1)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
          <button type="button" className="wl-tool" aria-label="تبعيد" title="تبعيد" onClick={() => engineRef.current?.zoom(-1)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
          <button type="button" className="wl-tool" aria-label="إعادة الزاوية" title="إعادة الزاوية" onClick={() => engineRef.current?.resetView()}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10a5.5 5.5 0 1 0 1.7-4M4.5 4v3.2h3.2" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </div>

        <p className="wl-hint" aria-hidden="true">
          {coarse ? "اضغط على منطقة أو عامل · «حرّك المشهد» للتدوير" : "اسحب للتدوير · يمين للإزاحة · Ctrl + العجلة للتقريب"}
        </p>

        <div aria-live="polite" className="wl-card-slot">
          {info ? (
            <aside key={info.id} className={`wl-card ${TONE[info.tone]}`} aria-labelledby="wl-card-title">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 id="wl-card-title" className="wl-card-title">{info.title}</h3>
                  <p className="wl-card-sub">{info.subtitle}</p>
                </div>
                <button type="button" className="wl-close" aria-label="إغلاق البطاقة" onClick={() => setSelected(null)}>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
                </button>
              </div>
              <dl className="wl-rows">
                {info.rows.map((r) => (
                  <div key={r.label}>
                    <dt>{r.label}</dt>
                    <dd className={`tabular-nums ${r.ltr ? "ltr-value" : ""}`}>{r.value}</dd>
                  </div>
                ))}
              </dl>
              {info.href ? (
                <Link href={info.href.to} className="wl-card-link">
                  {info.href.label}
                </Link>
              ) : null}
            </aside>
          ) : null}
        </div>
      </div>

      <dl className="wl-figures">
        {[
          { label: "أصناف بالرصيد", value: figures.itemsOnHand },
          { label: showcase ? "حركات في الدفتر" : `حركات آخر ${figures.days} يوماً`, value: figures.totalMovements },
          { label: "نقل داخلي بين المواقع", value: figures.internalTransfers },
          { label: "مواقع فعلية", value: figures.racksTotal },
        ].map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd className="ltr-value tabular-nums">{f.value.toLocaleString("en-US")}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
