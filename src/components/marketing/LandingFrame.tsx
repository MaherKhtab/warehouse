// هيكل صفحة الزائر للإصدارات الثلاثة: العنوان ودعوة التجربة بجانب «التدفّق الحيّ» (من بيانات المتجر التجريبي)،
// ثم المواصفات سطوراً لا بطاقات متكررة، ثم خطوات البدء وحقائق النظام ودعوة ختامية.
import Link from "next/link";
import { LiveFlow } from "@/components/flow/LiveFlow";
import type { FlowModel } from "@/core/flow/geometry";

export interface LandingContent {
  kicker: string;
  title: string;
  accent: string;
  lead: string;
  stamp: string;
  caption: string;
  flow: FlowModel;
  specsTitle: string;
  specs: readonly { title: string; text: string }[];
  steps: readonly { title: string; text: string }[];
  facts: readonly { value: string; label: string }[];
  closing: string;
}

const PRIMARY =
  "inline-block rounded-[var(--radius-lg)] bg-gold px-6 py-3 text-sm font-semibold text-night shadow-glow transition-[transform,background-color] duration-150 hover:bg-gold-soft active:scale-[0.98] motion-reduce:active:scale-100";

export function LandingFrame({ c }: { c: LandingContent }) {
  return (
    <div className="space-y-20 sm:space-y-28">
      <section className="pt-2 sm:pt-6">
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.3fr)]">
          <div className="hero-in space-y-5">
            <p className="text-sm font-medium text-brand-600">{c.kicker}</p>
            <h1 className="text-[2.2rem] font-bold leading-[1.25] text-balance text-ink-900 sm:text-[3rem]">
              {c.title} <span className="block text-gold">{c.accent}</span>
            </h1>
            <p className="max-w-[46ch] text-base leading-relaxed text-ink-600">{c.lead}</p>
            <div className="flex flex-wrap items-center gap-3">
              <Link href="/signup" className={PRIMARY}>
                اطلب تجربتك المجانية
              </Link>
              <Link href="/login" className="rounded-[var(--radius-lg)] px-4 py-3 text-sm font-medium text-ink-900 ring-1 ring-ink-900/20 transition-colors hover:bg-ink-100">
                لديّ حساب
              </Link>
            </div>
            <p className="text-xs text-ink-500">3 أيام بكل الميزات · بلا بطاقة دفع · بيانات تجريبية جاهزة بنقرة</p>
          </div>
          <LiveFlow model={c.flow} caption={c.caption} stamp={c.stamp} />
        </div>
      </section>

      <section id="features" aria-labelledby="features-title" className="scroll-mt-24 grid gap-8 lg:grid-cols-[minmax(0,0.6fr)_minmax(0,1.4fr)]">
        <div className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <h2 id="features-title" className="text-2xl font-bold text-ink-900 sm:text-3xl">
            {c.specsTitle}
          </h2>
          <Link href="/templates" className="inline-block text-sm font-medium text-gold underline decoration-gold/40 underline-offset-8 transition-colors hover:decoration-gold">
            انظر النظام جاهزاً لمهنتك
          </Link>
        </div>
        <dl className="divide-y divide-ink-900/10 border-y border-ink-900/15">
          {c.specs.map((s, i) => (
            <div key={s.title} className="grid gap-1 py-5 sm:grid-cols-[3rem_14rem_1fr] sm:items-baseline sm:gap-4">
              <span aria-hidden="true" className="ltr-value text-right text-xs text-brand-600">
                {String(i + 1).padStart(2, "0")}
              </span>
              <dt className="font-semibold text-ink-900">{s.title}</dt>
              <dd className="text-sm leading-relaxed text-ink-600">{s.text}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="how" aria-labelledby="how-title" className="scroll-mt-24 space-y-8">
        <h2 id="how-title" className="text-2xl font-bold text-ink-900 sm:text-3xl">
          تبدأ خلال دقيقة
        </h2>
        <ol className="relative grid gap-8 md:grid-cols-3 md:gap-6">
          <span aria-hidden="true" className="absolute inset-x-0 top-4 hidden border-t border-dashed border-ink-900/25 md:block" />
          {c.steps.map((s, i) => (
            <li key={s.title} className="relative space-y-2">
              <span className="ltr-value relative inline-flex size-8 items-center justify-center rounded-full bg-gold text-sm font-bold text-night">{i + 1}</span>
              <h3 className="font-semibold text-ink-900">{s.title}</h3>
              <p className="max-w-[36ch] text-sm leading-relaxed text-ink-600">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-label="حقائق النظام" className="grid grid-cols-2 gap-y-8 border-y border-ink-900/15 py-8 lg:grid-cols-4">
        {c.facts.map((f) => (
          <div key={f.label} className="pe-4">
            <p className="ltr-value text-right font-[family-name:var(--font-display)] text-4xl font-bold text-ink-900">{f.value}</p>
            <p className="mt-1 text-sm leading-relaxed text-ink-600">{f.label}</p>
          </div>
        ))}
      </section>

      <section className="flex flex-col items-start justify-between gap-6 rounded-[var(--radius-4xl)] bg-paper px-6 py-10 text-white sm:flex-row sm:items-center sm:px-10">
        <div className="max-w-xl space-y-1">
          <h2 className="text-2xl font-bold">{c.closing}</h2>
          <p className="text-sm text-ink-600">اطلب حسابك، ومن أول دخول املأه ببيانات تجريبية لترى كل شيء يعمل أمامك.</p>
        </div>
        <Link href="/signup" className={PRIMARY}>
          اطلب تجربتك
        </Link>
      </section>
    </div>
  );
}
