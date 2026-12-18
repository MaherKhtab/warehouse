// الصفحة العامة لـ«منزلي» (متاجر القطع والأدوات المنزلية والكهربائيات الصغيرة).
// العنصر المميز: معرض ثلاثي الأبعاد لقطع المتجر التجريبي نفسه، وبطاقات بميلان ثلاثي الأبعاد.
// كل سعر ولون في الصفحة من الكتالوج التجريبي الذي يحصل عليه الزائر عند التسجيل — لا أرقام زينة.
import Link from "next/link";
import { EDITION } from "@/core/edition";
import { homewareShowcase } from "@/core/services/demo-seed-homeware";
import { Icon, type IconName } from "@/components/shell/icons";
import { PlayOnView } from "@/components/marketing/PlayOnView";
import { Tilt3D } from "@/components/motion3d/Tilt3D";
import { Showroom3D } from "@/components/showroom3d/Showroom3D";
import { ShapeIcon } from "@/components/showroom3d/ShowroomFallback";

const money = new Intl.NumberFormat("ar", { maximumFractionDigits: 2 });

// الإجراء الأبرز ذهبي على الليل الكحلي (كما في هوية «منزلي»)
const CTA =
  "rounded-xl bg-[linear-gradient(180deg,#f6d28f,#e7aa4f)] px-6 py-3 text-sm font-bold text-[#0a1a35] shadow-glow transition-[transform,filter] duration-150 hover:brightness-105 active:scale-[0.98] motion-reduce:active:scale-100";

/** إطار نافذة تطبيق (شريط عنوان كحلي بثلاث نقاط) — كما تُعرض الأنظمة في مواد «منزلي». */
function AppWindow({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[1.6rem] bg-[var(--hw-navy-950)] shadow-[0_40px_80px_-30px_rgb(0_0_0/0.6)] ring-1 ring-white/10">
      <div className="flex items-center gap-3 px-4 py-3">
        <span className="flex gap-1.5" aria-hidden="true">
          <span className="size-3 rounded-full bg-[#ef8a7a]" />
          <span className="size-3 rounded-full bg-[#ecb662]" />
          <span className="size-3 rounded-full bg-[#5fc7a0]" />
        </span>
        <span className="flex-1 text-center text-sm text-white/60">{title}</span>
        <span className="w-[3.25rem]" aria-hidden="true" />
      </div>
      <div className="bg-white">{children}</div>
    </div>
  );
}

const FEATURES: readonly { icon: IconName; title: string; text: string }[] = [
  { icon: "kit", title: "أطقم تُجمَّع وتُفكَّك", text: "طقم سفرة 18 قطعة من صحونه وأكوابه في خطوة واحدة، ويُفكّ إن أراد الزبون قطعاً منفردة — والأرصدة صحيحة دائماً." },
  { icon: "shield", title: "أجهزة برقمها وكفالتها", text: "كل غلاية وخلاط برقم تسلسلي: تعرف متى بيع ولمن، ومدة كفالته، عند أي مراجعة." },
  { icon: "tag", title: "ألوان وسعات بباركود", text: "طنجرة 24 و28 سم، أسود وبيج — كل نسخة برمزها وباركودها وحد طلبها." },
  { icon: "history", title: "حجوزات الزبائن", text: "احجز الطقم لمن دفع العربون، فلا يُباع لغيره، ويظهر المتاح الحقيقي للبيع." },
  { icon: "arrow", title: "بين الفروع والمخزن", text: "انقل من مخزن الكراتين لصالة العرض أو لفرع آخر، وتابع البضاعة «في الطريق» حتى تصل." },
  { icon: "report", title: "جرد وأعمار المخزون", text: "جرد رف واحد دون إغلاق المتجر، واعرف القطع الراكدة منذ أشهر قبل أن تتكدس." },
  { icon: "labels", title: "ملصقات وباركود", text: "اطبع ملصقات الأسعار والباركود على طابعة حرارية أو ورق A4، وبِع بالمسح." },
  { icon: "scan", title: "بالصوت وحتى دون إنترنت", text: "سجّل البيع والاستلام بصوتك بالعربية أو بالمسح، ويُحفظ كل شيء على الجهاز إن انقطع الاتصال ثم يتزامن وحده." },
];

const STEPS: readonly { n: string; title: string; text: string }[] = [
  { n: "1", title: "أنشئ متجرك", text: "اسم وحساب فقط، واختر «بيانات تجريبية» لترى متجراً كاملاً فوراً." },
  { n: "2", title: "رتّب أصنافك", text: "صالة العرض والمخزن والفروع، والأصناف بألوانها وأطقمها وأجهزتها." },
  { n: "3", title: "بِع واستلم بالمسح", text: "كل بيع واستلام ونقل وجرد حركة مسجّلة — والنقص يُنبّهك قبل أن ينفد." },
];

const FACTS: readonly { value: string; label: string }[] = [
  { value: "0", label: "تعديل يدوي للأرصدة — كل تغيير حركة مسجلة" },
  { value: "35", label: "يوماً يعمل فيها كل جهاز دون اتصال بترخيصه" },
  { value: "3", label: "أدوار: مالك، مدير، موظف — بصلاحيات مفروضة" },
  { value: "4", label: "أنواع باركود: EAN-13 وCode 128 وQR وGS1-128" },
];

export function HomewareLanding() {
  const items = homewareShowcase();
  const cards = items.filter((i) => ["set", "kettle", "pot", "vase", "blender", "pan"].includes(i.shape)).slice(0, 6);
  return (
    <div className="space-y-20 sm:space-y-28">
      {/* البطل: الوعد ودعوة التسجيل، ثم المعرض ثلاثي الأبعاد */}
      <section className="hw-night relative -mx-4 -mt-8 overflow-hidden px-4 py-12 text-white sm:-mx-6 sm:mt-0 sm:rounded-[2rem] sm:px-10 sm:py-16 lg:mx-0">
        <div aria-hidden="true" className="pointer-events-none absolute -top-40 start-[-8rem] size-[32rem] rounded-full bg-[#1f5fae]/40 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-48 end-[-10rem] size-[30rem] rounded-full bg-[#c98a3a]/25 blur-3xl" />
        <div className="hero-in relative space-y-6 text-center">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/[0.04] px-4 py-1.5 text-sm font-medium text-brand-300 ring-1 ring-brand-300/30">
            <span className="size-1.5 rounded-full bg-brand-300" aria-hidden="true" />
            نظام القطع والأدوات المنزلية
          </span>
          <h1 className="mx-auto max-w-4xl text-[2.1rem] font-bold leading-[1.2] text-balance sm:text-5xl sm:leading-[1.12] lg:text-[3.4rem]">
            آلاف الأصناف الصغيرة… <span className="text-brand-300">تحت السيطرة</span>.
          </h1>
          <div className="mx-auto max-w-2xl space-y-5">
            <p className="text-base leading-relaxed text-white/70 sm:text-lg">
              مخزون متجر الأدوات المنزلية والكهربائيات الصغيرة بالعربية: الألوان والسعات، الأطقم، أرقام الأجهزة وكفالاتها،
              وحجوزات الزبائن — بالمسح أو بالصوت، وحتى دون إنترنت.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <Link href="/signup" className={CTA}>
                ابدأ تجربتك المجانية
              </Link>
              <Link href="#features" className="rounded-xl px-5 py-3 text-sm font-medium text-white ring-1 ring-white/15 transition-colors hover:bg-white/[0.06]">
                شاهد الميزات
              </Link>
            </div>
            <p className="text-xs text-white/45">10 أيام بكل الميزات · متجر تجريبي جاهز بالأصناف بنقرة واحدة · بلا بطاقة دفع</p>
          </div>
        </div>
        <div className="relative mx-auto mt-10 max-w-5xl sm:mt-12">
          <AppWindow title={`${EDITION.name} · صالة العرض`}>
            <Showroom3D items={items} />
          </AppWindow>
        </div>
      </section>

      {/* بطاقات القطع: ميلان ثلاثي الأبعاد مع عمق للطبقات */}
      <section aria-labelledby="pieces-title" className="space-y-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-sm font-semibold text-brand-600">من المتجر التجريبي</p>
          <h2 id="pieces-title" className="text-2xl font-bold text-ink-900 sm:text-3xl">
            قطع حقيقية بأسعارها وألوانها
          </h2>
          <p className="text-ink-600">هذه بعض أصناف المتجر التجريبي الذي تحصل عليه عند التسجيل. حرّك المؤشر أو اسحب البطاقة.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((item) => (
            <Tilt3D key={item.sku} className="h-full">
              <article className="relative flex h-full flex-col overflow-hidden rounded-3xl bg-white p-5 shadow-card ring-1 ring-ink-900/5">
                <div aria-hidden="true" className="absolute inset-x-0 top-0 h-32 bg-[radial-gradient(70%_100%_at_50%_0%,#e3ecf8,transparent)]" />
                <div data-depth="3" className="relative flex h-28 items-end justify-center">
                  <ShapeIcon shape={item.shape} color={item.swatches[0] ?? "#8f9db3"} className="h-28 w-28" />
                </div>
                <div data-depth="1" className="relative mt-4 flex-1 space-y-1">
                  <p className="text-xs font-medium text-brand-600">{item.category}</p>
                  <h3 className="font-bold leading-snug text-ink-900">{item.name}</h3>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {item.swatches.map((s) => (
                      <span key={s} className="size-3.5 rounded-full ring-1 ring-ink-900/15" style={{ background: s }} aria-hidden="true" />
                    ))}
                    <span className="text-xs text-ink-500">{item.colors.join(" · ")}</span>
                  </div>
                </div>
                <div data-depth="2" className="relative mt-4 flex items-end justify-between gap-2">
                  <p className="text-xl font-bold text-ink-900">
                    {money.format(Number(item.price))} <span className="text-xs font-normal text-ink-500">ر.س</span>
                  </p>
                  {item.shape === "set" ? (
                    <span className="rounded-full bg-brand-500/10 px-2.5 py-1 text-xs font-medium text-brand-600">طقم 18 قطعة</span>
                  ) : item.serial ? (
                    <span className="rounded-full bg-brand-500/10 px-2.5 py-1 text-xs font-medium text-brand-600">كفالة {item.warrantyMonths} شهراً</span>
                  ) : null}
                </div>
              </article>
            </Tilt3D>
          ))}
        </div>
      </section>

      {/* حقائق النظام (ليست أرقام عملاء) */}
      <PlayOnView as="section" aria-label="حقائق النظام" className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl bg-ink-900/10 ring-1 ring-ink-900/10 lg:grid-cols-4">
        {FACTS.map((f, i) => (
          <div key={f.label} className="how-step bg-white p-5 sm:p-6" style={{ animationDelay: `${i * 120}ms` }}>
            <p className="ltr-value text-3xl font-bold text-ink-900 sm:text-4xl">{f.value}</p>
            <p className="mt-2 text-sm leading-relaxed text-ink-600">{f.label}</p>
          </div>
        ))}
      </PlayOnView>

      <section id="features" aria-labelledby="features-title" className="scroll-mt-24 space-y-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-sm font-semibold text-brand-600">مصمم لمتاجر البيت</p>
          <h2 id="features-title" className="text-2xl font-bold text-ink-900 sm:text-3xl">
            كل ما يحتاجه متجر الأدوات المنزلية
          </h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <Tilt3D key={f.title} max={6} className="h-full">
              <div className="h-full rounded-2xl bg-white p-5 shadow-card ring-1 ring-ink-900/5">
                <span data-depth="2" className="flex size-11 items-center justify-center rounded-xl bg-brand-600 text-white">
                  <Icon name={f.icon} />
                </span>
                <h3 data-depth="1" className="mt-4 font-bold text-ink-900">
                  {f.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-600">{f.text}</p>
              </div>
            </Tilt3D>
          ))}
        </div>
      </section>

      <section id="how" aria-labelledby="how-title" className="scroll-mt-24 space-y-6">
        <h2 id="how-title" className="text-2xl font-bold text-ink-900 sm:text-3xl">
          تبدأ خلال دقيقة
        </h2>
        <PlayOnView as="ol" className="grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.n} className="how-step rounded-2xl bg-white p-6 shadow-card ring-1 ring-ink-900/5" style={{ animationDelay: `${i * 140}ms` }}>
              <span className="flex size-9 items-center justify-center rounded-full bg-brand-500/15 font-bold text-brand-600">{s.n}</span>
              <h3 className="mt-3 font-bold text-ink-900">{s.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-ink-600">{s.text}</p>
            </li>
          ))}
        </PlayOnView>
      </section>

      {/* دعوة ختامية */}
      <section className="hw-night relative overflow-hidden rounded-[2rem] px-6 py-14 text-center text-white sm:px-12">
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 start-1/2 size-[30rem] -translate-x-1/2 rounded-full bg-[#c98a3a]/25 blur-3xl rtl:translate-x-1/2" />
        <div className="relative mx-auto max-w-xl space-y-5">
          <h2 className="text-2xl font-bold sm:text-3xl">جاهز ترتّب متجرك؟</h2>
          <p className="text-white/80">أنشئ حسابك، واختر «تعبئة ببيانات تجريبية»، وتجوّل في متجر كامل خلال دقيقة.</p>
          <Link href="/signup" className={`${CTA} inline-block`}>
            ابدأ تجربتك — 10 أيام بكل الميزات
          </Link>
        </div>
      </section>
    </div>
  );
}
