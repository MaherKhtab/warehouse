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
        <p className="mt-4 text-[29px] leading-[1.5] text-ink-700">{t ? t.about.slice(t.about.indexOf(":") + 1).trim() : "عشر مهن، ولكل مهنة خاناتها."}</p>
        {t ? null : <ul className="mt-8 grid w-fit grid-cols-5 gap-x-6 gap-y-4">{GALLERY.map((x) => <li key={x.id}><Emblem id={x.id} className="size-[62px]" /></li>)}</ul>}
      </div>
      <div className="absolute end-[96px] top-[52px] origin-top scale-[1.18]"><Phone still scene={t ? scene(t.id, t.id === "distribution" ? 2 : 0) : scene("auto-parts", 1)} /></div>
    </section>
  );
}

/** بطاقات الإعلان الممول: 1080×1350 للمنشور، و1080×1920 للقصص. الكلام عامية سورية كصوت كايروس على فيسبوك. */
const ADS: readonly { file: string; height: 1350 | 1920; title: string; text: string; trade: string; step: number; gold?: true; show: "phone" | "trades" | "ask" }[] = [
  { file: "1-الرئيسية", height: 1350, title: "زبون بيسألك عن قطعة. بتلاقيها هلق، ولا بتقلّب بالدفتر؟", text: "", trade: "auto-parts", step: 1, gold: true, show: "phone" },
  { file: "2-ألبسة", height: 1350, title: "كم حبة باقي من كل مقاس؟", text: "المقاس واللون والسعر، من أول كلمة.", trade: "clothing", step: 1, show: "phone" },
  { file: "3-مواد-غذائية", height: 1350, title: "القديم بيطلع قبل الجديد", text: "النظام بيقلّك من أي دفعة تاخد.", trade: "food", step: 2, show: "phone" },
  { file: "4-موبايلات", height: 1350, title: "مجمرك؟ رقم البيان معه", text: "حالة كل جهاز وكفالته محفوظة.", trade: "phones", step: 0, show: "phone" },
  { file: "5-الناقص", height: 1350, title: "شو لازم تطلب بكرا؟", text: "الناقص قدّامك، وكم تطلب منه.", trade: "homeware", step: 3, show: "phone" },
  { file: "6-المهن", height: 1350, title: "وين مهنتك؟", text: "", trade: "auto-parts", step: 0, show: "trades" },
  { file: "7-جرّب", height: 1350, title: "ابعتلنا اسم مهنتك، ومنجهّزلك نظامك", text: "تجربة مجانية قبل ما تدفع شي.", trade: "clothing", step: 0, gold: true, show: "ask" },
  { file: "قصة-9x16", height: 1920, title: "زبون بيسألك عن قطعة. بتلاقيها هلق، ولا بتقلّب بالدفتر؟", text: "", trade: "auto-parts", step: 1, gold: true, show: "phone" },
];
export const adSizes = ADS.map(({ file, height }) => ({ file, height }));

export function Ads({ logo, phone }: { logo: string; phone: string }) {
  return ADS.map((a) => {
    const t = GALLERY.find((x) => x.id === a.trade)!;
    const story = a.height === 1920;
    return (
      <section key={a.file} style={{ height: a.height }} className={`relative w-[1080px] overflow-hidden ${a.gold ? "bg-gold text-night" : "bg-canvas text-ink-900"}`}>
        {a.show === "phone" ? <Ribbons className={`absolute start-1/2 w-[1250px] max-w-none translate-x-1/2 ${story ? "top-[640px]" : "top-[380px]"} ${a.gold ? "opacity-0" : ""}`} /> : null}
        <div className={`absolute start-[72px] ${story ? "top-[230px]" : "top-0"} ${a.gold ? "rounded-b-[34px] bg-night px-9 pt-9 pb-7" : "pt-12"} ${story ? "rounded-t-[34px]" : ""}`}><img src={logo} alt="" className="h-[78px] w-auto" /></div>
        <div className={`absolute inset-x-[72px] ${story ? "top-[430px]" : a.gold ? "top-[196px]" : "top-[170px]"}`}>
          <p className={`font-[family-name:var(--font-display)] font-bold text-balance ${a.show === "ask" ? "mt-10 text-[104px] leading-[1.25]" : a.gold ? "text-[80px] leading-[1.34]" : "text-[88px] leading-[1.22]"}`}>{a.title}</p>
          {a.text ? <p className={`mt-4 text-[42px] leading-[1.45] ${a.gold ? "" : "text-ink-700"}`}>{a.text}</p> : null}
          {a.show === "trades" ? (
            <ul className="mt-12 grid grid-cols-2 gap-x-10">
              {GALLERY.map((x) => <li key={x.id} className="flex items-center gap-6 border-t border-ink-900/15 py-[30px] text-[36px] font-semibold"><Emblem id={x.id} className="size-[104px]" />{x.name}</li>)}
            </ul>
          ) : null}
          {a.show === "ask" ? (
            <div className="mt-16 rounded-[44px] bg-night px-12 py-12 text-ink-900">
              <p className="text-[40px] text-ink-700">واتساب</p>
              <p dir="ltr" className="mt-2 text-end font-[family-name:var(--font-display)] text-[106px] leading-none font-bold text-gold">{phone}</p>
              <ul className="mt-12 flex justify-between">{GALLERY.slice(0, 7).map((x) => <li key={x.id}><Emblem id={x.id} className="size-[92px]" /></li>)}</ul>
            </div>
          ) : null}
        </div>
        {a.show === "phone" ? <div className={`absolute start-1/2 origin-top translate-x-1/2 scale-[2.2] ${story ? "top-[830px]" : a.gold ? "top-[590px]" : a.title.length < 21 ? "top-[430px]" : "top-[500px]"}`}><Phone still scene={storyOf(t)[a.step]!.scene} /></div> : null}
        {story ? <p className="absolute inset-x-[120px] top-[1450px] rounded-[36px] bg-gold py-9 text-center text-[46px] leading-[1.4] font-semibold text-night shadow-[0_0_0_10px_#060e22]">جرّبه مجاناً. راسلنا واتساب<br /><bdi className="font-[family-name:var(--font-display)] text-[64px] font-bold">{phone}</bdi></p> : null}
      </section>
    );
  });
}
