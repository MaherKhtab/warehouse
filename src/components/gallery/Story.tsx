"use client";
// يوم في محل من هذه المهنة: أربع لحظات بجانب الهاتف، تتوالى مرة واحدة ثم تستقر. لمسة على أي لحظة تعرضها وتوقف التوالي.
import { useEffect, useRef, useState } from "react";
import type { Scene, StoryStep } from "@/core/trade-story";
import { Phone, Ribbons } from "./Phone";
import "./motion.css";

const LASTS: Readonly<Record<Scene["kind"], number>> = { form: 5600, search: 4600, doc: 5000, lots: 5000, low: 4400 };

export function Story({ steps }: { steps: readonly StoryStep[] }) {
  const [now, setNow] = useState(0);
  // كل عرض بمفتاح جديد: حركة المشهد تبدأ من أولها
  const [run, setRun] = useState(0);
  const [playing, setPlaying] = useState(false);
  const phone = useRef<HTMLDivElement>(null);
  const born = useRef(0);

  useEffect(() => {
    born.current = Date.now();
    const el = phone.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const seen = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      seen.disconnect();
      // وصل إليه بعد أن انتهت حركته تحت الشاشة: تُعاد أمامه. ومن رآه فوراً لا تنقطع عليه
      if (Date.now() - born.current > 900) setRun((r) => r + 1);
      setPlaying(true);
    }, { threshold: 0.45 });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      if (now === steps.length - 1) return setPlaying(false);
      setNow(now + 1);
      setRun((r) => r + 1);
    }, LASTS[steps[now]!.scene.kind]);
    return () => clearTimeout(timer);
  }, [playing, now, run, steps]);

  const go = (i: number, play = false) => {
    setNow(i);
    setRun((r) => r + 1);
    setPlaying(play);
  };
  const step = steps[now]!;
  const line = (i: number) => (
    <span className="block h-[3px] overflow-hidden rounded-full bg-ink-900/15">
      {i < now || (i === now && !playing) ? <span className="block h-full rounded-full bg-gold" /> : i === now ? <span key={run} className="g-progress block h-full rounded-full bg-gold" style={{ animationDuration: `${LASTS[step.scene.kind]}ms` }} /> : null}
    </span>
  );
  const control = (
    <button type="button" onClick={() => (playing ? setPlaying(false) : go(0, true))} className="rounded-lg px-2 py-2 text-sm text-ink-600 underline decoration-ink-900/25 underline-offset-4 transition-colors hover:text-ink-900 motion-reduce:hidden">
      {playing ? "أوقف العرض" : "أعد العرض"}
    </button>
  );

  return (
    <div className="grid justify-items-center gap-6 lg:grid-cols-[auto_minmax(0,17rem)] lg:items-center lg:gap-10">
      {/* الهاتف الصغير: الشرائط فوقه كقصص الهاتف، واللحظة الحالية وحدها */}
      <div className="w-full max-w-[21rem] lg:hidden">
        <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="اللحظات">
          {steps.map((s, i) => <button key={s.say} type="button" aria-label={s.say} aria-pressed={i === now} onClick={() => go(i)} className="py-3">{line(i)}</button>)}
        </div>
        <div className="grid" aria-live={playing ? "off" : "polite"}>
          {/* كلها في خلية واحدة: ارتفاعها ثابت مهما طال الكلام */}
          {steps.map((s, i) => (
            <div key={s.say} aria-hidden={i !== now} className={`col-start-1 row-start-1 ${i === now ? "g-say" : "invisible"}`}>
              <h3 className="font-[family-name:var(--font-display)] text-xl font-bold text-ink-900">{s.say}</h3>
              <p className="mt-1.5 leading-relaxed text-ink-600">{s.does}</p>
            </div>
          ))}
        </div>
      </div>

      <div ref={phone} className="relative">
        <Ribbons className="absolute start-1/2 top-1/2 w-[34rem] max-w-none translate-x-1/2 -translate-y-1/2 opacity-90" />
        <div role="img" aria-label={`شاشة النظام: ${step.say}. ${step.does}`} className="relative">
          <Phone key={run} scene={step.scene} />
        </div>
      </div>

      <div className="hidden w-full lg:block">
        <ol className="space-y-1">
          {steps.map((s, i) => (
            <li key={s.say}>
              <button type="button" aria-pressed={i === now} onClick={() => go(i)} className="group block w-full py-3 text-start">
                {line(i)}
                <span className={`mt-3 block font-[family-name:var(--font-display)] font-bold transition-colors duration-200 ${i === now ? "text-ink-900" : "text-ink-600 group-hover:text-ink-900"}`}>{s.say}</span>
                <span className={`mt-1 block text-[0.9rem] leading-relaxed transition-colors duration-200 ${i === now ? "text-ink-700" : "text-ink-500"}`}>{s.does}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="mt-2 -ms-2">{control}</div>
      </div>
      <div className="lg:hidden">{control}</div>
    </div>
  );
}
