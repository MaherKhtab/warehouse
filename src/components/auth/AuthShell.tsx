// غلاف صفحات الدخول والتسجيل: النموذج في جهة، ولوحة العلامة الداكنة في الأخرى (ثابتة، بلا ادعاء أرقام).
import type { ReactNode } from "react";
import { BrandMark, Icon, type IconName } from "@/components/shell/icons";
import { EDITION, TERMS } from "@/core/edition";

const POINTS: readonly { icon: IconName; title: string; text: string }[] = [
  { icon: "scan", title: "مسح وصوت", text: "قارئ USB أو كاميرا الهاتف، أو جملة عربية واحدة." },
  { icon: "shield", title: "دفتر لا يكذب", text: "كل رصيد ناتج حركات مسجلة بقيد مزدوج." },
  { icon: "history", title: "يعمل دون اتصال", text: "الحركات تُحفظ على الجهاز وتتزامن بلا تكرار." },
];

const TRUST: readonly { icon: IconName; text: string }[] = [
  { icon: "shield", text: `بيانات كل ${TERMS.place} معزولة` },
  { icon: "history", text: "يعمل دون اتصال" },
  { icon: "scan", text: "عربي بالكامل" },
];

const HOME_FEED: readonly { icon: IconName; text: string; tone: string }[] = [
  { icon: "box", text: "استلام 72 صحن عشاء · منطقة الاستلام", tone: "bg-emerald-400/15 text-emerald-300" },
  { icon: "kit", text: "تجميع 4 أطقم سفرة على رف الصحون", tone: "bg-brand-400/15 text-brand-300" },
  { icon: "tag", text: "بيع غلاية برقمها التسلسلي وكفالتها", tone: "bg-sky-400/15 text-sky-300" },
  { icon: "shield", text: "الدفتر متوازن بعد كل حركة", tone: "bg-violet-400/15 text-violet-300" },
];

const WAREHOUSE_FEED: readonly { icon: IconName; text: string; tone: string }[] = [
  { icon: "truck", text: "وصلت شاحنة على الرصيف D1", tone: "bg-sky-400/15 text-sky-300" },
  { icon: "box", text: "استلام 120 كرتوناً · منطقة الاستلام", tone: "bg-emerald-400/15 text-emerald-300" },
  { icon: "waves", text: "موجة تجهيز لطلبين في جولة واحدة", tone: "bg-brand-400/15 text-brand-300" },
  { icon: "shield", text: "الدفتر متوازن بعد كل حركة", tone: "bg-violet-400/15 text-violet-300" },
];

const FEED = EDITION.id === "homeware" ? HOME_FEED : WAREHOUSE_FEED;

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="mx-auto grid max-w-5xl overflow-hidden rounded-3xl bg-white shadow-lift ring-1 ring-ink-900/5 lg:grid-cols-[1fr_1.05fr]">
      <div className="page-enter flex flex-col justify-center gap-6 p-6 sm:p-10">
        <div className="space-y-1.5">
          <h1 className="ph-title text-2xl font-bold text-ink-900">{title}</h1>
          <p className="text-sm text-ink-600">{subtitle}</p>
        </div>
        {children}
        <ul className="mt-2 flex flex-wrap gap-2 border-t border-ink-900/5 pt-5 text-xs text-ink-500" aria-label="ضمانات">
          {TRUST.map((t) => (
            <li key={t.text} className="flex items-center gap-1.5 rounded-full bg-ink-50 px-2.5 py-1 ring-1 ring-ink-900/5">
              <Icon name={t.icon} className="size-3.5 text-brand-600" />
              {t.text}
            </li>
          ))}
        </ul>
      </div>
      <aside className={`relative hidden overflow-hidden p-10 text-white lg:block ${EDITION.id === "homeware" ? "bg-[linear-gradient(160deg,#3a1a0c,#6e2b12)]" : "bg-ink-950"}`} aria-label={EDITION.fullName}>
        <div className="dock-floor pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 end-[-6rem] size-80 rounded-full bg-brand-400/20 blur-3xl" />
        <div className="relative flex h-full flex-col">
          <div className="flex items-center gap-3">
            <BrandMark className="size-10" />
            <span>
              <span className="block font-semibold">{EDITION.name}</span>
              <span className="block text-xs text-ink-400">{EDITION.tagline}</span>
            </span>
          </div>
          <p className="headline mt-10 text-2xl font-bold leading-snug">
            <span>كل قطعة في {TERMS.yourPlace}،</span> <span className="text-brand-300">في مكانها الصحيح.</span>
          </p>
          {/* مثال توضيحي ليوم عمل (موسوم كمثال، لا يدّعي بيانات حقيقية): البطاقات تصعد بالتتابع مرة ثم تستقر */}
          <div className="relative mt-8" aria-hidden="true">
            <p className="mb-2 text-[11px] font-medium text-ink-500">مثال من يوم عمل</p>
            <ol className="space-y-2">
              {FEED.map((f, i) => (
                <li
                  key={f.text}
                  className="feed-card flex items-center gap-3 rounded-2xl bg-white/[0.06] px-3 py-2.5 ring-1 ring-white/10 backdrop-blur-sm"
                  style={{ animationDelay: `${350 + i * 200}ms` }}
                >
                  <span className={`flex size-8 shrink-0 items-center justify-center rounded-xl ${f.tone}`}>
                    <Icon name={f.icon} className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm">{f.text}</span>
                  <span className="feed-check text-xs text-emerald-300" style={{ animationDelay: `${600 + i * 200}ms` }}>
                    ✓
                  </span>
                </li>
              ))}
            </ol>
          </div>
          <ul className="stagger mt-8 space-y-5">
            {POINTS.map((p) => (
              <li key={p.title} className="flex gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/5 text-brand-300 ring-1 ring-white/10">
                  <Icon name={p.icon} className="size-[1.1rem]" />
                </span>
                <span>
                  <span className="block text-sm font-semibold">{p.title}</span>
                  <span className="block text-sm text-ink-400">{p.text}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-auto pt-10 text-xs text-ink-400">كل الميزات مفتوحة في التجربة · {TERMS.place} تجريبي جاهز بنقرة</p>
        </div>
      </aside>
    </div>
  );
}
