"use client";
// صفحة مهنة واحدة: يوم في محلها على هاتف حي، ثم نموذجها الحقيقي (مكوّن النظام نفسه، لا صورة)، وطلبها على واتساب.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { FORM_IDS, FORM_LABELS, type FormId } from "@/core/customization";
import { customizationOf } from "@/core/customization-snapshot";
import { getPreset } from "@/core/presets";
import { GALLERY, type GalleryTemplate } from "@/core/template-gallery";
import { storyOf } from "@/core/trade-story";
import { Icon, type IconName } from "@/components/shell/icons";
import { Emblem } from "./Emblem";
import { Story } from "./Story";
import { TemplatePreview } from "./TemplatePreview";
import { countVisit, useVisit } from "./visits";

/** النماذج التي غيّرها القالب: هي ما يستحق أن يراه الزبون. */
const formsOf = (t: GalleryTemplate): FormId[] => {
  const touched = new Set<FormId>(["template", ...t.snapshot.settings.filter((s) => !s.hidden).map((s) => s.form), ...t.snapshot.customFields.map((f) => f.form)]);
  return FORM_IDS.filter((f) => touched.has(f));
};

const GOLD = "inline-block rounded-xl bg-gold px-6 py-3.5 text-center font-semibold text-night transition-[background-color,transform] duration-150 hover:bg-gold-soft active:scale-[0.98] motion-reduce:active:scale-100";
const LINE = "inline-block rounded-xl px-5 py-3.5 text-center font-medium text-ink-900 ring-1 ring-ink-900/25 transition-colors hover:bg-ink-900/5";
const H2 = "text-[1.7rem] font-bold leading-snug text-balance text-ink-900 sm:text-[2.1rem]";

/** مع كل قالب: كلها في النظام اليوم. */
const WITH_ALL: readonly { icon: IconName; name: string; text: string }[] = [
  { icon: "search", name: "بحث يفهمك", text: "بالاسم أو الباركود أو بصوتك، ولو أخطأت في حرف." },
  { icon: "labels", name: "ملصقات باركود", text: "تطبعها من النظام وتلصقها على بضاعتك." },
  { icon: "download", name: "بضاعتك من Excel", text: "تستورد قائمتك بدل كتابتها صنفاً صنفاً." },
  { icon: "plug", name: "انقطعت الشبكة؟", text: "حركات المخزون تُحفظ على جهازك وتُرسل حين تعود." },
  { icon: "history", name: "كل حركة مسجّلة", text: "من أدخل، ومن أخرج، ومتى، وكم." },
  { icon: "receipt", name: "محاسبة عند الطلب", text: "بيع وديون وأرباح في النظام نفسه، نفتحها لك حين تريدها." },
];
const START = [
  ["تراسلنا على واتساب", "تخبرنا بمهنتك واسم محلك."],
  ["ننشئ حسابك على القالب", "تدخل فتجد خانات مهنتك جاهزة."],
  ["تضيف بضاعتك وتبدأ", "بيدك، أو من ملف Excel دفعة واحدة."],
] as const;
const ASKED = [
  ["ماذا لو احتجت خانة غير موجودة؟", "نضيفها لك وحدك، ونغيّر اسم أي خانة أو نخفي ما لا تحتاجه. بضاعتك المسجّلة لا تتأثر."],
  ["هل يعمل على الهاتف؟", "نعم، على الهاتف والكمبيوتر، من المتصفح وبالعربية كاملاً."],
  ["هل يرى أحد بضاعتي؟", "لا. لكل محل بياناته المعزولة، ولا يدخلها إلا من له حساب عليها."],
  ["هل أدفع قبل أن أجرّب؟", "لا. تبدأ بتجربة مجانية بكل خانات مهنتك، ثم تقرر."],
] as const;

/** at: رابط صفحة المهنة و* مكان معرّفها. phone: رقم دولي بلا رموز. trial: رابط طلب التجربة في قسم هذه المهنة. api: عنوان عدّاد الزيارات. */
export function TradeView({ id, at, phone, trial, api }: { id: string; at: string; phone: string | null; trial: string; api: string }) {
  const t = GALLERY.find((x) => x.id === id)!;
  const steps = useMemo(() => storyOf(t), [t]);
  useVisit(api, id);
  const asked = () => countVisit(api, id, "ask");
  const ask = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(`مرحباً، أعجبني قالب «${t.name}» وأريد نظاماً مثله.`)}` : null;
  const order = <Order ask={ask} trial={trial} onAsk={asked} />;
  const top = useRef<HTMLDivElement>(null);
  return (
    <div className="g-page space-y-20 pb-10 sm:space-y-28 lg:pb-0">
      <article className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-10">
        <div className="space-y-6">
          <header>
            <Emblem id={t.id} className="-ms-1 size-16 sm:size-20" />
            <h1 className="mt-4 text-balance text-[2.5rem] font-bold leading-[1.2] text-ink-900 sm:text-[3.4rem]">{t.name}</h1>
            <p className="mt-4 max-w-[42ch] text-lg leading-relaxed text-ink-700">{t.about}</p>
          </header>
          <div ref={top}>{order}</div>
        </div>
        <Story steps={steps} />
      </article>

      <TryForm t={t} />

      <section aria-labelledby="with" className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-14">
        <h2 id="with" className={H2}>ومعه كل ما يحتاجه المحل</h2>
        <dl className="grid gap-x-12 sm:grid-cols-2">
          {WITH_ALL.map((x) => (
            <div key={x.name} className="flex gap-4 border-t border-ink-900/12 py-5">
              <Icon name={x.icon} className="mt-1 size-5.5 shrink-0 text-brand-600" />
              <div>
                <dt className="font-semibold text-ink-900">{x.name}</dt>
                <dd className="mt-1 leading-relaxed text-ink-600">{x.text}</dd>
              </div>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="start" className="rounded-[2rem] bg-paper px-5 py-9 sm:px-10 sm:py-12">
        <h2 id="start" className={H2}>كيف تبدأ</h2>
        <ol className="mt-8 grid gap-8 lg:grid-cols-3 lg:gap-10">
          {START.map(([name, text], i) => (
            <li key={name} className="flex gap-4">
              <span aria-hidden="true" className="font-[family-name:var(--font-display)] text-[2.6rem] font-bold leading-none text-gold">{i + 1}</span>
              <div>
                <h3 className="font-semibold text-ink-900">{name}</h3>
                <p className="mt-1 leading-relaxed text-ink-600">{text}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-9">{order}</div>
      </section>

      <section aria-labelledby="faq" className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-14">
        <h2 id="faq" className={H2}>أسئلة يسألها كل زبون</h2>
        <div className="border-b border-ink-900/12">
          {ASKED.map(([q, a]) => (
            <details key={q} className="group border-t border-ink-900/12">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4.5 font-semibold text-ink-900 [&::-webkit-details-marker]:hidden">
                {q}
                <Icon name="plus" className="size-5 shrink-0 text-gold transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none" />
              </summary>
              <p className="max-w-[62ch] pb-5 leading-relaxed text-ink-600">{a}</p>
            </details>
          ))}
        </div>
      </section>

      <nav aria-label="مهن أخرى">
        <h2 className="text-lg font-bold text-ink-900">مهن أخرى</h2>
        <ul className="mt-4 grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
          {GALLERY.filter((x) => x.id !== t.id).map((x) => (
            <li key={x.id} className="border-t border-ink-900/12">
              <Link href={at.replace("*", x.id)} className="flex items-center gap-3 py-3 text-ink-700 transition-colors duration-150 hover:text-ink-900"><Emblem id={x.id} className="size-9" />{x.name}</Link>
            </li>
          ))}
        </ul>
      </nav>
      <Sticky after={top} ask={ask} trial={trial} onAsk={asked} />
    </div>
  );
}

function TryForm({ t }: { t: GalleryTemplate }) {
  const forms = formsOf(t);
  // قالب التوزيع تميّزه أوامر الاستلام لا نموذج الصنف: يُفتح على أول نموذج فيه خانات خاصة به
  const [form, setForm] = useState<FormId>(() => forms.find((f) => t.sample[0]![0].startsWith(`${f}/`)) ?? "template");
  const tipOn = t.snapshot.customFields.find((f) => f.rules?.when)?.form;
  const example = Object.fromEntries(t.sample.filter(([k]) => k.startsWith(`${form}/core:`)).map(([k, v]) => [k.split(":")[1]!, v]));
  return (
    <section aria-labelledby="try" className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:items-start lg:gap-14">
      <div className="lg:sticky lg:top-24">
        <h2 id="try" className={H2}>جرّب النموذج بيدك</h2>
        <p className="mt-3 max-w-[44ch] leading-relaxed text-ink-600">هذا نموذج النظام نفسه بخانات «{t.name}»، لا صورة عنه. اكتب فيه ما تشاء، فلا يُحفظ شيء هنا.</p>
        <ul className="mt-7 space-y-3.5">
          {t.gains.map((g) => (
            <li key={g} className="flex gap-3 text-ink-800"><Icon name="check" className="mt-1 size-4.5 shrink-0 text-gold" strokeWidth={2.5} />{g}</li>
          ))}
        </ul>
      </div>
      <div className="min-w-0 rounded-3xl bg-paper p-4 shadow-lift sm:p-7">
        {forms.length > 1 ? (
          <div className="mb-5 flex flex-wrap gap-1.5" role="group" aria-label="النموذج">
            {forms.map((f) => (
              <button key={f} type="button" aria-pressed={f === form} onClick={() => setForm(f)} className={`rounded-lg px-3 py-2 text-sm transition-colors duration-150 ${f === form ? "bg-ink-900/10 font-semibold text-ink-900" : "text-ink-600 hover:text-ink-900"}`}>
                {FORM_LABELS[f].replace("نموذج ", "")}
              </button>
            ))}
          </div>
        ) : null}
        {t.tryIt && form === tipOn ? <p className="mb-5 rounded-xl bg-gold/10 px-3.5 py-2.5 text-sm leading-relaxed text-gold">{t.tryIt}</p> : null}
        <TemplatePreview key={form} form={form} preset={getPreset(t.sector)} customization={customizationOf(t.snapshot)} example={example} />
      </div>
    </section>
  );
}

const Whats = ({ className = "size-5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={`shrink-0 ${className}`}><path d="M12 2a10 10 0 0 0-8.600 15.100L2 22l5-1.300A10 10 0 1 0 12 2Zm0 18.200a8.200 8.200 0 0 1-4.200-1.200l-.3-.2-3 .8.8-2.900-.2-.3A8.200 8.200 0 1 1 12 20.200Zm4.500-6.100c-.2-.1-1.500-.7-1.700-.8s-.4-.1-.6.1-.6.8-.8 1-.3.200-.5.1a6.700 6.700 0 0 1-3.300-2.900c-.3-.4.200-.4.7-1.300a.5.5 0 0 0 0-.4l-.8-1.800c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 2.900 2.900 0 0 0-.9 2.200 5.100 5.100 0 0 0 1.100 2.700 11.700 11.700 0 0 0 4.500 3.900c1.700.7 2.300.8 3.100.6a2.700 2.700 0 0 0 1.800-1.200 2.200 2.200 0 0 0 .1-1.200c0-.2-.2-.2-.4-.3Z" /></svg>
);

/** <a> عادي للتجربة عمداً: قد تكون في قسم آخر (تطبيق مستقل) أو في موقع آخر. */
function Order({ ask, trial, onAsk }: { ask: string | null; trial: string; onAsk: () => void }) {
  return (
    <div className="flex flex-wrap gap-3">
      {ask ? <a href={ask} onClick={onAsk} target="_blank" rel="noopener noreferrer" className={GOLD}><span className="flex items-center justify-center gap-2.5"><Whats />أريد هذا القالب</span></a> : null}
      <a href={trial} onClick={onAsk} className={ask ? LINE : GOLD}>اطلب تجربتك المجانية</a>
    </div>
  );
}

/** الهاتف: زر الطلب في متناول الإبهام متى غاب الزر الأول عن الشاشة. */
function Sticky({ after, ask, trial, onAsk }: { after: React.RefObject<HTMLDivElement | null>; ask: string | null; trial: string; onAsk: () => void }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => setOn(!!e && !e.isIntersecting && e.boundingClientRect.top < 0));
    seen.observe(after.current!);
    return () => seen.disconnect();
  }, [after]);
  return (
    <div inert={!on} className={`fixed inset-x-0 bottom-0 z-20 border-t border-ink-900/10 bg-night px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none lg:hidden ${on ? "" : "translate-y-full"}`}>
      <a href={ask ?? trial} onClick={onAsk} {...(ask ? { target: "_blank", rel: "noopener noreferrer" } : {})} className={`${GOLD} w-full`}>
        <span className="flex items-center justify-center gap-2.5">{ask ? <Whats /> : null}{ask ? "أريد هذا القالب" : "اطلب تجربتك المجانية"}</span>
      </a>
    </div>
  );
}
