/* eslint-disable @next/next/no-img-element, @next/next/no-location-assign-relative-destination -- صفحة ثابتة خارج Next: لا next/image ولا موجّه فيها */
// صفحات القوالب على GitHub Pages: مكوّنات الموقع نفسها بترويسة كايروس، ونافذة انتظار عربية للروابط التي تفتح النظام.
import { useEffect, useRef, useState } from "react";
import { GalleryHome } from "@/components/gallery/GalleryHome";
import { Emblem } from "@/components/gallery/Emblem";
import { Phone, Ribbons } from "@/components/gallery/Phone";
import { TradeView } from "@/components/gallery/TradeView";
import { trialEntry } from "@/components/gallery/links";
import { GALLERY } from "@/core/template-gallery";
import { storyOf } from "@/core/trade-story";

export interface Site {
  /** مسار الصفحات على الاستضافة: ‎/almustawda/templates */
  readonly base: string;
  /** عنوان النظام نفسه. */
  readonly app: string;
  readonly phone: string | null;
}

export function StaticPage({ trade, site }: { trade: string | null; site: Site }) {
  const t = GALLERY.find((x) => x.id === trade);
  const at = `${site.base}/*/`;
  const api = `${site.app}/api/gallery`;
  const ask = site.phone ? `https://wa.me/${site.phone}` : null;
  return (
    <>
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <a href={`${site.base}/`} aria-label="كايروس، كل المهن"><img src={`${site.base}/assets/kairos.svg`} alt="كايروس" width={1284} height={580} className="h-11 w-auto" /></a>
        {t ? <a href={`${site.base}/`} className="rounded-xl px-3 py-2 text-sm text-ink-700 transition-colors hover:bg-ink-900/5 hover:text-ink-900">كل المهن</a> : null}
      </header>
      <main className="mx-auto max-w-6xl px-4 pt-6 pb-16 sm:px-6 sm:pt-10">
        {t ? <TradeView id={t.id} at={at} phone={site.phone} trial={`${site.app}${trialEntry(t)}`} api={api} /> : <GalleryHome at={at} api={api} />}
      </main>
      <footer className="border-t border-ink-900/10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-6 text-sm text-ink-600 sm:px-6">
          <p>كايروس · أنظمة للمستودعات والمتاجر والمحاسبة</p>
          {ask ? <a href={ask} target="_blank" rel="noopener noreferrer" className="rounded-lg py-2 text-ink-800 underline decoration-ink-900/30 underline-offset-4 hover:decoration-gold">راسلنا على واتساب</a> : null}
        </div>
      </footer>
      <Wake app={site.app} />
    </>
  );
}

const FRESH_MS = 10 * 60_000;

/**
 * النظام مستضاف على خطة تنام بلا زيارات وتحتاج نحو دقيقة لتستيقظ. توقظه الصفحة عند فتحها، ومن ضغط رابطاً إليه
 * قبل جاهزيته رأى هذه النافذة بدل صفحة الانتظار الإنجليزية، ثم ينتقل وحده.
 */
function Wake({ app }: { app: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState("");
  const [stage, setStage] = useState<"wait" | "long" | "stuck">("wait");

  useEffect(() => {
    const box = dialog.current!;
    let readyAt = 0;
    let busy = false;
    let dest = "";
    let timers: ReturnType<typeof setTimeout>[] = [];
    // صورة عامة من النظام: لا يكتمل تحميلها إلا منه وهو مستيقظ (صفحة الانتظار HTML لا صورة)
    const ping = () => {
      if (busy || Date.now() - readyAt < FRESH_MS) return;
      busy = true;
      const img = new Image();
      const end = (ok: boolean) => {
        clearTimeout(limit);
        img.onload = img.onerror = null;
        busy = false;
        if (!ok) setTimeout(ping, 2500);
        else {
          readyAt = Date.now();
          if (dest) window.location.assign(dest);
        }
      };
      const limit = setTimeout(() => end(false), 25_000);
      img.onload = () => end(true);
      img.onerror = () => end(false);
      img.referrerPolicy = "no-referrer";
      img.src = `${app}/apple-icon.png?wake=${Date.now()}`;
    };
    const reset = () => {
      dest = "";
      timers.forEach(clearTimeout);
      timers = [];
    };
    const click = (e: MouseEvent) => {
      const link = (e.target as Element).closest?.<HTMLAnchorElement>("a[href]");
      if (!link?.href.startsWith(`${app}/`) || link.closest("dialog") || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (Date.now() - readyAt < FRESH_MS) return; // مستيقظ: انتقال عادي
      e.preventDefault();
      dest = link.href;
      setTarget(dest);
      setStage("wait");
      timers = [setTimeout(() => setStage("long"), 35_000), setTimeout(() => setStage("stuck"), 100_000)];
      box.showModal();
      ping();
    };
    // العودة بزر الرجوع من النظام: الصفحة تُستعاد كما كانت، فتُغلق النافذة
    const back = (e: PageTransitionEvent) => e.persisted && box.close();
    document.addEventListener("click", click);
    window.addEventListener("pageshow", back);
    box.addEventListener("close", reset);
    ping();
    return () => {
      document.removeEventListener("click", click);
      window.removeEventListener("pageshow", back);
      box.removeEventListener("close", reset);
      reset();
    };
  }, [app]);

  return (
    <dialog ref={dialog} aria-labelledby="wake" className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-3xl bg-paper p-6 text-ink-900 shadow-lift backdrop:bg-night/80">
      <h2 id="wake" className="text-xl font-bold">نجهّز النظام لك</h2>
      <p aria-live="polite" className="mt-2 leading-relaxed text-ink-600">
        {stage === "wait" ? "يستغرق ذلك عادةً أقل من دقيقة عند أول دخول. ستنتقل تلقائياً فور جاهزيته." : stage === "long" ? "ما زلنا نجهّزه، لحظات قليلة وتنتقل تلقائياً." : "يستغرق أطول من المعتاد. يمكنك الانتظار هنا، أو فتحه الآن ليكتمل تحميله هناك."}
      </p>
      <div aria-hidden="true" className="mt-5 h-1 overflow-hidden rounded-full bg-ink-900/10"><span className="block h-full w-1/3 animate-[wake_1.4s_ease-in-out_infinite_alternate] rounded-full bg-gold motion-reduce:animate-none" /></div>
      <div className="mt-6 flex flex-wrap gap-2">
        <button type="button" onClick={() => dialog.current?.close()} className="rounded-xl px-5 py-3 text-sm font-medium ring-1 ring-ink-900/20 transition-colors hover:bg-ink-900/5">إلغاء</button>
        {stage === "stuck" ? <a href={target} className="rounded-xl bg-gold px-5 py-3 text-sm font-semibold text-night hover:bg-gold-soft">افتحه الآن</a> : null}
      </div>
    </dialog>
  );
}

/** صورة الغلاف 1200×630 (معاينة الرابط في واتساب): المهنة ورمزها، وشاشتها الحقيقية على الهاتف. */
export function Cover({ trade, logo }: { trade: string | null; logo: string }) {
  const t = GALLERY.find((x) => x.id === trade);
  const scene = (id: string, step = 0) => storyOf(GALLERY.find((x) => x.id === id)!)[step]!.scene;
  return (
    <section className="relative h-[630px] w-[1200px] overflow-hidden bg-canvas">
      <Ribbons className="absolute -start-[40px] -top-[90px] w-[820px] translate-x-[-470px]" />
      <div className="absolute inset-y-0 start-[64px] flex w-[570px] flex-col justify-center">
        <img src={logo} alt="" className="absolute top-[44px] h-[74px] w-auto self-start" />
        {t ? <Emblem id={t.id} className="mt-[70px] size-[124px]" /> : null}
        <p className={`mt-4 font-[family-name:var(--font-display)] font-bold text-balance text-ink-900 ${t && t.name.length <= 14 ? "text-[76px] leading-[1.2]" : t ? "text-[56px] leading-[1.3]" : "mt-[110px] max-w-[420px] text-[60px] leading-[1.28]"}`}>{t?.name ?? "نظامك جاهز لمهنتك"}</p>
        <p className="mt-4 text-[29px] leading-[1.5] text-ink-700">{t ? t.about.slice(t.about.indexOf(":") + 1).trim() : "قوالب جاهزة، ولكل مهنة خاناتها."}</p>
        {t ? null : <ul className="mt-8 grid w-fit grid-cols-5 gap-x-6 gap-y-4">{GALLERY.map((x) => <li key={x.id}><Emblem id={x.id} className="size-[62px]" /></li>)}</ul>}
      </div>
      <div className="absolute end-[96px] top-[52px] origin-top scale-[1.18]"><Phone still scene={t ? scene(t.id, t.id === "distribution" ? 2 : 0) : scene("auto-parts", 1)} /></div>
    </section>
  );
}

/** صورة الإعلان الممول: واحدة للمنشور 1080×1350 ونسختها للقصص 1080×1920. الكلام عامية سورية كصوت كايروس على فيسبوك. */
const ADS = [{ file: "صورة-المنشور", height: 1350 }, { file: "صورة-القصة", height: 1920 }] as const;
export const adSizes = ADS;

export function Ads({ logo, phone }: { logo: string; phone: string }) {
  const scene = storyOf(GALLERY.find((x) => x.id === "auto-parts")!)[1]!.scene;
  return ADS.map(({ file, height }) => {
    const story = height === 1920;
    return (
      <section key={file} style={{ height }} className="relative w-[1080px] overflow-hidden bg-gold text-night">
        <div className={`absolute start-[72px] bg-night px-9 pt-8 pb-7 ${story ? "top-[230px] rounded-[34px]" : "top-0 rounded-b-[34px]"}`}><img src={logo} alt="" className="h-[74px] w-auto" /></div>
        <p className={`absolute inset-x-[72px] font-[family-name:var(--font-display)] text-[80px] leading-[1.34] font-bold text-balance ${story ? "top-[410px]" : "top-[168px]"}`}>زبون بيسألك عن قطعة. بتلاقيها هلق، ولا بتقلّب بالدفتر؟</p>
        <div className={`absolute start-1/2 origin-top translate-x-1/2 ${story ? "top-[800px] scale-[2.2]" : "top-[526px] scale-[2]"}`}><Phone still scene={scene} /></div>
        <div className={`absolute flex items-center justify-between gap-6 bg-night text-ink-900 ${story ? "inset-x-[72px] top-[1440px] rounded-[40px] px-11 py-9 shadow-[0_0_0_10px_#f1c682]" : "inset-x-0 bottom-0 px-[72px] py-9 shadow-[0_-10px_0_0_#f1c682]"}`}>
          <div>
            <p className="font-[family-name:var(--font-display)] text-[42px] leading-[1.35] font-bold">محاسبة ومخزون لمحلك</p>
            <p className="text-[32px] text-ink-700">جاهز على مهنتك. جرّبه مجاناً</p>
          </div>
          <div className="text-end">
            <p className="text-[30px] text-ink-700">واتساب</p>
            <p dir="ltr" className="font-[family-name:var(--font-display)] text-[56px] leading-[1.2] font-bold text-gold">{phone}</p>
          </div>
        </div>
      </section>
    );
  });
}
