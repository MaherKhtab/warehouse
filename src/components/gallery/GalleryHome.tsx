"use client";
// كل المهن. البطاقة تتحوّل من مهنة إلى أخرى أمام الزائر: النظام نفسه، والخانات خانات مهنته.
// الحركة تبدأ حين تظهر البطاقة، وتقف بعد دورة واحدة أو حين يشير الزائر إلى مهنة بنفسه.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { GALLERY } from "@/core/template-gallery";
import { Icon } from "@/components/shell/icons";
import { SampleFields } from "./SampleCard";
import { ALL_TRADES } from "@/core/gallery-visit";
import { signatureOf } from "./sample";
import { useVisit } from "./visits";

const EVERY = 2600;

/** at: رابط صفحة المهنة، و* مكان معرّفها: ‎"/templates/*". api: عنوان عدّاد الزيارات. */
export function GalleryHome({ at, api }: { at: string; api: string }) {
  useVisit(api, ALL_TRADES);
  const [now, setNow] = useState(0);
  const [picked, setPicked] = useState(false);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = card.current;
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

  return (
    <div className="space-y-10 sm:space-y-14">
      <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-14">
        <header className="space-y-4">
          <h1 className="text-[2.1rem] font-bold leading-[1.25] text-balance text-ink-900 sm:text-[3rem]">اختر مهنتك، ونظامك جاهز لها</h1>
          <p className="max-w-[52ch] leading-relaxed text-ink-600">
            لكل مهنة خاناتها. اختر الأقرب إليك وجرّب النموذج كما ستستعمله في محلك. وإن احتجت خانة أخرى أو اسماً مختلفاً، نعدّله لك وحدك.
          </p>
        </header>
        {/* للعرض فقط: محتواها كله في القائمة تحتها، فلا يقرؤها قارئ الشاشة وهي تتبدّل */}
        <div ref={card} aria-hidden="true" className="rounded-3xl bg-paper p-4 shadow-lift sm:p-6">
          <div className="mb-4 grid border-b border-ink-900/10 pb-3.5">
            {GALLERY.map((t, i) => (
              <p key={t.id} className={`col-start-1 row-start-1 font-[family-name:var(--font-display)] text-lg font-bold text-ink-900 transition-opacity motion-reduce:transition-none ${i === now ? "duration-300" : "opacity-0 duration-150"}`}>
                {t.name}
              </p>
            ))}
          </div>
          {/* كلها في خلية واحدة: ارتفاع البطاقة ثابت مهما تبدّلت */}
          <div className="grid">
            {GALLERY.map((t, i) => (
              <div key={t.id} className={`col-start-1 row-start-1 ${i === now ? "" : "pointer-events-none"}`}>
                <SampleFields t={t} on={i === now} />
              </div>
            ))}
          </div>
        </div>
      </div>

      <ul aria-label="المهن" className="grid sm:grid-cols-2 sm:gap-x-10">
        {GALLERY.map((t, i) => (
          <li key={t.id} className="border-t border-ink-900/12">
            <Link href={at.replace("*", t.id)} onPointerEnter={(e) => e.pointerType === "mouse" && show(i)} onFocus={() => show(i)} className="group flex h-full items-center gap-4 py-5">
              <span className="min-w-0 flex-1">
                <span className="block font-[family-name:var(--font-display)] text-lg font-bold text-ink-900 transition-colors duration-150 group-hover:text-gold">{t.name}</span>
                <span className="mt-1 block text-sm leading-relaxed text-ink-600">{t.about}</span>
                <span className="mt-1.5 block text-xs text-brand-600">{signatureOf(t).join(" · ")}</span>
              </span>
              <Icon name="arrow" className="size-5 shrink-0 text-ink-500 transition-[transform,color] duration-200 group-hover:-translate-x-1 group-hover:text-gold motion-reduce:transition-none" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
