"use client";
// صفحة مهنة واحدة: ما تستفيده، ونموذجها الحقيقي (مكوّن النظام نفسه، لا صورة)، وطلبها على واتساب.
import Link from "next/link";
import { useState } from "react";
import { FORM_IDS, FORM_LABELS, type FormId } from "@/core/customization";
import { customizationOf } from "@/core/customization-snapshot";
import { getPreset } from "@/core/presets";
import { GALLERY, type GalleryTemplate } from "@/core/template-gallery";
import { Icon } from "@/components/shell/icons";
import { TemplatePreview } from "./TemplatePreview";
import { countVisit, useVisit } from "./visits";

/** النماذج التي غيّرها القالب: هي ما يستحق أن يراه الزبون. */
const formsOf = (t: GalleryTemplate): FormId[] => {
  const touched = new Set<FormId>(["template", ...t.snapshot.settings.filter((s) => !s.hidden).map((s) => s.form), ...t.snapshot.customFields.map((f) => f.form)]);
  return FORM_IDS.filter((f) => touched.has(f));
};

const GOLD = "inline-block rounded-xl bg-gold px-6 py-3.5 text-center text-sm font-semibold text-night transition-[background-color,transform] duration-150 hover:bg-gold-soft active:scale-[0.98] motion-reduce:active:scale-100";
const LINE = "inline-block rounded-xl px-5 py-3.5 text-center text-sm font-medium text-ink-900 ring-1 ring-ink-900/20 transition-colors hover:bg-ink-900/5";

/** at: رابط صفحة المهنة و* مكان معرّفها. phone: رقم دولي بلا رموز. trial: رابط طلب التجربة في قسم هذه المهنة. api: عنوان عدّاد الزيارات. */
export function TradeView({ id, at, phone, trial, api }: { id: string; at: string; phone: string | null; trial: string; api: string }) {
  const t = GALLERY.find((x) => x.id === id)!;
  useVisit(api, id);
  const asked = () => countVisit(api, id, "ask");
  const forms = formsOf(t);
  // قالب التوزيع تميّزه أوامر الاستلام لا نموذج الصنف: يُفتح على أول نموذج فيه خانات خاصة به
  const [form, setForm] = useState<FormId>(() => forms.find((f) => t.sample[0]![0].startsWith(`${f}/`)) ?? "template");
  const tipOn = t.snapshot.customFields.find((f) => f.rules?.when)?.form;
  const ask = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(`مرحباً، أعجبني قالب «${t.name}» وأريد نظاماً مثله.`)}` : null;
  const example = Object.fromEntries(t.sample.filter(([k]) => k.startsWith(`${form}/core:`)).map(([k, v]) => [k.split(":")[1]!, v]));
  return (
    <div className="space-y-12">
      <article className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:items-start lg:gap-12">
        <div className="space-y-6 lg:sticky lg:top-24">
          <header className="space-y-3">
            <h1 className="text-balance text-ink-900">
              <span className="mb-1.5 block font-[family-name:var(--font-sans)] text-base font-medium text-brand-600">نظام جاهز لمهنتك</span>
              <span className="block text-[2.2rem] font-bold leading-[1.25] sm:text-[3rem]">{t.name}</span>
            </h1>
            <p className="max-w-[46ch] leading-relaxed text-ink-600">{t.about}</p>
          </header>
          <ul className="space-y-3">
            {t.gains.map((g) => (
              <li key={g} className="flex gap-3 text-ink-800">
                <Icon name="check" className="mt-1 size-4.5 shrink-0 text-gold" strokeWidth={2.5} />
                {g}
              </li>
            ))}
          </ul>
          <Order ask={ask} trial={trial} onAsk={asked} />
          <p className="max-w-[46ch] text-sm leading-relaxed text-ink-500">تحتاج خانة أخرى أو اسماً مختلفاً؟ نعدّله لك وحدك.</p>
        </div>

        <section aria-labelledby="try" className="min-w-0 rounded-3xl bg-paper p-4 shadow-lift sm:p-6">
          <h2 id="try" className="text-lg font-bold text-ink-900">جرّب النموذج</h2>
          <div className="mt-3 mb-5 flex flex-wrap gap-1.5" role="group" aria-label="النموذج">
            {forms.map((f) => (
              <button key={f} type="button" aria-pressed={f === form} onClick={() => setForm(f)} className={`rounded-lg px-3 py-2 text-sm transition-colors duration-150 ${f === form ? "bg-ink-900/10 font-semibold text-ink-900" : "text-ink-600 hover:text-ink-900"}`}>
                {FORM_LABELS[f].replace("نموذج ", "")}
              </button>
            ))}
          </div>
          {t.tryIt && form === tipOn ? <p className="mb-5 rounded-xl bg-gold/10 px-3.5 py-2.5 text-sm leading-relaxed text-gold">{t.tryIt}</p> : null}
          <TemplatePreview key={form} form={form} preset={getPreset(t.sector)} customization={customizationOf(t.snapshot)} example={example} />
          <p className="mt-5 text-xs text-ink-500">هذا نموذج النظام نفسه للتجربة. لا يُحفظ شيء مما تكتبه هنا.</p>
        </section>

        {/* الهاتف: من جرّب النموذج صار بعيداً عن الزر الأول */}
        <div className="space-y-3 lg:hidden">
          <p className="font-semibold text-ink-900">أعجبك؟ اطلبه ونجهّزه لمحلك.</p>
          <Order ask={ask} trial={trial} onAsk={asked} />
        </div>
      </article>

      <nav aria-label="مهن أخرى" className="border-t border-ink-900/12 pt-6">
        <h2 className="text-base font-bold text-ink-900">مهن أخرى</h2>
        <ul className="mt-4 flex flex-wrap gap-2">
          {GALLERY.filter((x) => x.id !== t.id).map((x) => (
            <li key={x.id}>
              <Link href={at.replace("*", x.id)} className="block rounded-xl px-4 py-2.5 text-sm text-ink-700 ring-1 ring-ink-900/15 transition-colors duration-150 hover:bg-ink-900/5 hover:text-ink-900">{x.name}</Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

/** <a> عادي للتجربة عمداً: قد تكون في قسم آخر (تطبيق مستقل) أو في موقع آخر. */
function Order({ ask, trial, onAsk }: { ask: string | null; trial: string; onAsk: () => void }) {
  return (
    <div className="flex flex-wrap gap-3">
      {ask ? <a href={ask} onClick={onAsk} target="_blank" rel="noopener noreferrer" className={GOLD}>أريد هذا القالب</a> : null}
      <a href={trial} onClick={onAsk} className={ask ? LINE : GOLD}>اطلب تجربتك المجانية</a>
    </div>
  );
}
