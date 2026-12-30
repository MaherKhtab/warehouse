"use client";
// كل المهن. الهاتف يمر على المهن العشر أمام الزائر: النظام نفسه، والخانات خانات مهنته.
// يبدأ حين يظهر، ويقف بعد دورة واحدة أو حين يشير الزائر إلى مهنة بنفسه.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { GALLERY } from "@/core/template-gallery";
import { ALL_TRADES } from "@/core/gallery-visit";
import { storyOf } from "@/core/trade-story";
import { Icon } from "@/components/shell/icons";
import { Emblem } from "./Emblem";
import { Phone, Ribbons } from "./Phone";
import { signatureOf } from "./sample";
import { useVisit } from "./visits";
import "./motion.css";

const EVERY = 4200;

/** at: رابط صفحة المهنة، و* مكان معرّفها: ‎"/templates/*". api: عنوان عدّاد الزيارات. */
export function GalleryHome({ at, api }: { at: string; api: string }) {
  useVisit(api, ALL_TRADES);
  const [now, setNow] = useState(2);
  const [picked, setPicked] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const scenes = useMemo(() => GALLERY.map((t) => storyOf(t)[t.id === "distribution" ? 2 : 0]!.scene), []);

  useEffect(() => {
    const el = stage.current;
    if (!el || picked || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let turns = 0;
    const seen = new IntersectionObserver(([e]) => {
      clearInterval(timer);
      if (e?.isIntersecting)
        timer = setInterval(() => {
          if (document.hidden) return;
          setNow((i) => (i + 1) % GALLERY.length);
          if (++turns >= GALLERY.length) {
            clearInterval(timer);
            seen.disconnect();
          }
        }, EVERY);
    }, { threshold: 0.4 });
    seen.observe(el);
    return () => {
      clearInterval(timer);
      seen.disconnect();
    };
  }, [picked]);

  const show = (i: number) => {
    setPicked(true);
    setNow(i);
  };
  const t = GALLERY[now]!;

  return (
    <div className="g-page grid gap-12 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-16">
      <div>
        <header>
          <h1 className="text-balance text-[2.4rem] font-bold leading-[1.22] text-ink-900 sm:text-[3.5rem]">اختر مهنتك، ونظامك جاهز لها</h1>
          <p className="mt-5 max-w-[48ch] text-lg leading-relaxed text-ink-700">لكل مهنة خاناتها. افتح الأقرب إليك، وشاهد يوماً في محل مثل محلك، ثم جرّب النموذج بيدك.</p>
        </header>
        <ul aria-label="المهن" className="mt-9 sm:mt-12">
          {GALLERY.map((x, i) => (
            <li key={x.id} className="border-t border-ink-900/12 last:border-b">
              <Link href={at.replace("*", x.id)} onPointerEnter={(e) => e.pointerType === "mouse" && show(i)} onFocus={() => show(i)} className="group flex items-center gap-4 py-4 sm:gap-6 sm:py-5">
                <Emblem id={x.id} className="size-12 sm:size-14" />
                <span className="min-w-0 flex-1">
                  <span className={`block font-[family-name:var(--font-display)] text-xl font-bold transition-colors duration-200 group-hover:text-gold sm:text-2xl text-ink-900 ${i === now ? "lg:text-gold" : ""}`}>{x.name}</span>
                  <span className="mt-1 block leading-relaxed text-ink-600">{signatureOf(x).join("، ")}</span>
                </span>
                <Icon name="arrow" className="size-5 shrink-0 text-ink-500 transition-[transform,color] duration-200 group-hover:-translate-x-1 group-hover:text-gold motion-reduce:transition-none" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
      {/* للعرض فقط: محتواه كله في صفحات المهن، فلا يقرؤه قارئ الشاشة وهو يتبدّل. والهاتف الصغير: القائمة أولى بالشاشة */}
      <div aria-hidden="true" className="hidden lg:block">
        <div ref={stage} className="sticky top-10 grid justify-items-center">
          <div className="relative">
            <Ribbons className="absolute start-1/2 top-1/2 w-[34rem] max-w-none translate-x-1/2 -translate-y-1/2" />
            <Phone key={t.id} scene={scenes[now]!} className="relative" />
          </div>
          <p key={t.name} className="g-say mt-6 flex items-center gap-3 font-[family-name:var(--font-display)] text-lg font-bold text-ink-900"><Emblem id={t.id} className="size-9" />{t.name}</p>
        </div>
      </div>
    </div>
  );
}
