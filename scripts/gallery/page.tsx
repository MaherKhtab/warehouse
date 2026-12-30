/* eslint-disable @next/next/no-img-element, @next/next/no-location-assign-relative-destination -- صفحة ثابتة خارج Next: لا next/image ولا موجّه فيها */
// صفحات القوالب على GitHub Pages: مكوّنات الموقع نفسها بترويسة كايروس، ونافذة انتظار عربية للروابط التي تفتح النظام.
import { useEffect, useRef, useState } from "react";
import { GalleryHome } from "@/components/gallery/GalleryHome";
import { SampleFields } from "@/components/gallery/SampleCard";
import { TradeView } from "@/components/gallery/TradeView";
import { trialEntry } from "@/components/gallery/links";
import { Icon } from "@/components/shell/icons";
import { GALLERY } from "@/core/template-gallery";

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

/** صورة الغلاف 1200×630 (معاينة الرابط، ومنشور جاهز): المهنة واسمها، وبطاقتها الحقيقية. */
export function Cover({ trade, logo }: { trade: string | null; logo: string }) {
  const t = GALLERY.find((x) => x.id === trade);
  return (
    <section className="relative grid h-[630px] w-[1200px] grid-cols-[minmax(0,1fr)_560px] items-center gap-12 overflow-hidden bg-canvas ps-16 pe-14">
      <div className="space-y-7">
        <img src={logo} alt="" className="h-[92px] w-auto" />
        <div>
          <p className="text-[27px] font-medium text-brand-600">{t ? "نظام جاهز لمهنتك" : "عشر مهن، ولكل مهنة خاناتها"}</p>
          <p className={`mt-1 font-[family-name:var(--font-display)] font-bold text-balance text-ink-900 ${(t?.name.length ?? 99) > 14 ? "text-[60px] leading-[1.25]" : "text-[78px] leading-[1.2]"}`}>{t?.name ?? "نظامك جاهز لمهنتك"}</p>
        </div>
        <ul className="space-y-3">
          {(t ? t.gains.slice(0, 3) : ["جرّب النموذج قبل أن تشترك", "نعدّل أي خانة أو اسم لك وحدك", "بالعربية كاملاً، على الهاتف والكمبيوتر"]).map((g) => (
            <li key={g} className="flex gap-3 text-[25px] leading-[1.45] text-ink-700"><Icon name="check" className="mt-1.5 size-[26px] shrink-0 text-gold" strokeWidth={2.6} />{g}</li>
          ))}
        </ul>
      </div>
      <div className="w-[373px] origin-right scale-150 self-center justify-self-start rounded-3xl bg-paper p-5 shadow-lift">
        {t ? (
          <SampleFields t={t} />
        ) : (
          <ul className="grid grid-cols-2 gap-2.5">
            {GALLERY.map((x) => <li key={x.id} className="grid min-h-11 place-items-center rounded-xl border border-ink-300/60 bg-canvas/60 px-2 py-2 text-center text-[13px] leading-snug font-semibold text-ink-900">{x.name}</li>)}
          </ul>
        )}
      </div>
    </section>
  );
}
