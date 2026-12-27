"use client";
// معرض القوالب: المهنة ← نموذجها الحقيقي (مكوّن النظام نفسه، لا صورة) ← طلبها. المختار محفوظ في الرابط (#).
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { FORM_IDS, FORM_LABELS, type FormId } from "@/core/customization";
import { customizationOf } from "@/core/customization-snapshot";
import { PRESETS } from "@/core/presets";
import { GALLERY, type GalleryTemplate } from "@/core/template-gallery";
import { Icon } from "@/components/shell/icons";
import { TemplatePreview } from "./TemplatePreview";

const onHash = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};

/** النماذج التي غيّرها القالب: هي ما يستحق أن يراه الزبون. */
const formsOf = (t: GalleryTemplate): FormId[] => {
  const touched = new Set<FormId>(["template", ...t.snapshot.settings.filter((s) => !s.hidden).map((s) => s.form), ...t.snapshot.customFields.map((f) => f.form)]);
  return FORM_IDS.filter((f) => touched.has(f));
};

export function TemplateGallery({ phone }: { phone: string | null }) {
  const hash = useSyncExternalStore(onHash, () => window.location.hash.slice(1), () => "");
  const t = GALLERY.find((x) => x.id === hash) ?? GALLERY[0]!;
  return (
    <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
      <nav aria-label="المهن" className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:-mx-6 sm:px-6 lg:sticky lg:top-20 lg:mx-0 lg:grid lg:gap-1 lg:overflow-visible lg:p-0">
        {GALLERY.map((x) => (
          <a
            key={x.id}
            href={`#${x.id}`}
            onClick={(e) => {
              // تبديل بلا قفز إلى أعلى الصفحة ولا سجل رجوع لكل نقرة
              e.preventDefault();
              window.history.replaceState(null, "", `#${x.id}`);
              window.dispatchEvent(new HashChangeEvent("hashchange"));
            }}
            aria-current={x.id === t.id ? "true" : undefined}
            className={`shrink-0 whitespace-nowrap rounded-xl px-4 py-2.5 text-sm transition-colors duration-150 ${x.id === t.id ? "bg-gold font-semibold text-night" : "text-ink-700 ring-1 ring-ink-900/10 hover:bg-ink-900/5 hover:text-ink-900 lg:ring-0"}`}
          >
            {x.name}
          </a>
        ))}
      </nav>
      <Detail key={t.id} t={t} phone={phone} />
    </div>
  );
}

function Detail({ t, phone }: { t: GalleryTemplate; phone: string | null }) {
  const forms = formsOf(t);
  const [form, setForm] = useState<FormId>("template");
  const ask = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(`مرحباً، أعجبني قالب «${t.name}» وأريد نظاماً مثله.`)}` : null;
  return (
    <article className="grid gap-6 rounded-3xl bg-paper p-5 ring-1 ring-ink-900/10 sm:p-7 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="space-y-5 xl:sticky xl:top-24 xl:self-start">
        <div className="space-y-2">
          <h2 className="text-2xl font-bold text-ink-900">{t.name}</h2>
          <p className="leading-relaxed text-ink-600">{t.about}</p>
        </div>
        <ul className="space-y-2.5">
          {t.gains.map((g) => (
            <li key={g} className="flex gap-2.5 text-ink-800">
              <Icon name="check" className="mt-1 size-4 shrink-0 text-gold" />
              {g}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3 pt-1">
          {ask ? (
            <a href={ask} target="_blank" rel="noopener noreferrer" className="rounded-xl bg-gold px-5 py-3 text-sm font-semibold text-night transition-colors hover:bg-gold-soft">أريد هذا القالب</a>
          ) : (
            <Link href="/signup" className="rounded-xl bg-gold px-5 py-3 text-sm font-semibold text-night transition-colors hover:bg-gold-soft">اطلب تجربتك المجانية</Link>
          )}
          {ask ? <Link href="/signup" className="rounded-xl px-4 py-3 text-sm font-medium text-ink-900 ring-1 ring-ink-900/20 transition-colors hover:bg-ink-900/5">اطلب تجربتك المجانية</Link> : null}
        </div>
      </div>
      <div role="group" aria-label="جرّب النموذج" className="min-w-0 rounded-2xl bg-canvas p-4 ring-1 ring-ink-900/10 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center gap-1.5" role="group" aria-label="النموذج">
          {forms.map((f) => (
            <button key={f} type="button" aria-pressed={f === form} onClick={() => setForm(f)} className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${f === form ? "bg-ink-900/10 font-semibold text-ink-900" : "text-ink-600 hover:text-ink-900"}`}>
              {FORM_LABELS[f].replace("نموذج ", "")}
            </button>
          ))}
        </div>
        {t.tryIt && form === "template" ? <p className="mb-4 rounded-xl bg-gold/10 px-3.5 py-2.5 text-sm text-gold">جرّب: {t.tryIt}</p> : null}
        <TemplatePreview key={form} form={form} preset={PRESETS[t.sector]} customization={customizationOf(t.snapshot)} />
        <p className="mt-4 text-xs text-ink-500">هذا نموذج النظام نفسه للتجربة. لا يُحفظ شيء مما تكتبه هنا.</p>
      </div>
    </article>
  );
}
