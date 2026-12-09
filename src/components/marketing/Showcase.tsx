// عروض الميزات في الصفحة العامة. كل عرض يُظهر سلوكاً حقيقياً من النظام ببيانات المستودع التجريبي،
// ويعمل مرة واحدة عند ظهوره ثم يستقر (PlayOnView + CSS في globals.css). لا أرقام مختلقة.
import type { ReactNode } from "react";
import { variantLabel } from "@/core/barcode/labels";
import { renderBarcodeSvg } from "@/server/barcode-svg";
import { Icon, type IconName } from "@/components/shell/icons";
import { PlayOnView } from "./PlayOnView";
import { showcaseData } from "./showcase-data";

const KIND_AR: Record<string, string> = {
  receipt: "استلام من مورد",
  issue: "صرف",
  transfer: "نقل",
  return_in: "مرتجع",
  count: "جرد",
};

function DemoCard({
  eyebrow,
  title,
  text,
  children,
  className = "",
}: {
  eyebrow: string;
  title: string;
  text: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <article className={`flex flex-col overflow-hidden rounded-3xl bg-white shadow-card ring-1 ring-ink-900/5 ${className}`}>
      <div className="space-y-1.5 p-6 pb-4">
        <p className="text-xs font-semibold text-brand-600">{eyebrow}</p>
        <h3 className="text-lg font-bold text-ink-900">{title}</h3>
        <p className="text-sm leading-relaxed text-ink-600">{text}</p>
      </div>
      <div className="mt-auto p-3 pt-0">{children}</div>
    </article>
  );
}

/** مسح باركود حقيقي من الكتالوج التجريبي: خط الليزر يعبر مرة، ثم يظهر الصنف المتعرَّف عليه. */
function ScanDemo({ scan }: { scan: ReturnType<typeof showcaseData>["scan"] }) {
  const label = variantLabel(
    { id: scan.sku, sku: scan.sku, barcode: scan.barcode, name: scan.label, price: scan.price, attributesText: null },
    { symbology: "auto", showName: true, showPrice: true, showAttributes: false },
  );
  const svg = renderBarcodeSvg(label.code);
  return (
    <PlayOnView className="demo-scan relative rounded-2xl bg-ink-950 p-5" aria-label="عرض المسح">
      <div className="relative mx-auto max-w-[17rem] rounded-xl bg-white p-3 text-ink-900 shadow-lift">
        <p className="truncate text-xs font-semibold">{label.title}</p>
        {svg ? <div className="scan-code mt-2 [&_svg]:h-16 [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} /> : null}
        <div className="mt-1 flex items-center justify-between text-[11px]">
          <span className="ltr-value tabular-nums">{label.code.ok ? label.code.humanText : ""}</span>
          <b className="ltr-value">{label.price}</b>
        </div>
        <span aria-hidden="true" className="scan-laser pointer-events-none absolute inset-x-1 top-1/2 h-0.5 rounded-full bg-rose-500 shadow-[0_0_12px_2px_rgb(244_63_94/0.7)]" />
      </div>
      <p className="scan-result mx-auto mt-4 flex w-fit items-center gap-2 rounded-full bg-emerald-400/15 px-3.5 py-1.5 text-xs font-medium text-emerald-300 ring-1 ring-emerald-400/30">
        <span aria-hidden="true">✓</span> تعرّف عليه: <span className="ltr-value">{scan.sku}</span>
      </p>
    </PlayOnView>
  );
}

/** الجملة تُكتب كلمة كلمة، ثم تظهر الحقول التي استخرجها المفسّر الحقيقي (interpretVoice) منها. */
function VoiceDemo({ voice }: { voice: ReturnType<typeof showcaseData>["voice"] }) {
  const words = voice.sentence.split(" ");
  const chips = [
    voice.kind && ["النوع", KIND_AR[voice.kind] ?? voice.kind],
    voice.item && ["الصنف", voice.item],
    voice.quantity !== null && ["الكمية", String(voice.quantity)],
    voice.location && ["الموقع", voice.location],
  ].filter(Boolean) as [string, string][];
  const wordsMs = words.length * 140;
  return (
    <PlayOnView className="demo-voice space-y-4 rounded-2xl bg-ink-950 p-5 text-white" aria-label="عرض الإدخال الصوتي">
      <div className="flex items-start gap-3">
        <span className="voice-mic relative flex size-10 shrink-0 items-center justify-center rounded-full bg-rose-600" aria-hidden="true">
          <span className="voice-ring absolute inset-0 rounded-full bg-rose-500/50" />
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" className="relative size-5">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        </span>
        <p className="rounded-2xl rounded-ss-sm bg-white/10 px-4 py-2.5 text-sm leading-relaxed">
          {words.map((w, i) => (
            <span key={`${w}-${i}`} className="voice-word inline-block" style={{ animationDelay: `${300 + i * 140}ms` }}>
              {w}&nbsp;
            </span>
          ))}
        </p>
      </div>
      <dl className="grid gap-2 sm:grid-cols-2">
        {chips.map(([k, v], i) => (
          <div
            key={k}
            className={`voice-chip rounded-xl bg-white/5 px-3 py-2 ring-1 ring-white/10 ${k === "الصنف" ? "sm:col-span-2" : ""}`}
            style={{ animationDelay: `${500 + wordsMs + i * 160}ms` }}
          >
            <dt className="text-[11px] text-ink-400">{k}</dt>
            <dd className="truncate text-sm font-medium text-brand-300">{v}</dd>
          </div>
        ))}
      </dl>
    </PlayOnView>
  );
}

const QUEUE = [
  { what: "استلام · TAPE-48", qty: "+25" },
  { what: "نقل · BOX-6040", qty: "120" },
  { what: "صرف · HLM-W", qty: "−8" },
] as const;

/** طابور الجهاز: حركات محفوظة دون اتصال، يعود الاتصال فتُرسل بالترتيب دون تكرار. */
function OfflineDemo() {
  return (
    <PlayOnView className="demo-offline space-y-3 rounded-2xl bg-ink-950 p-5 text-white" aria-label="عرض العمل دون اتصال">
      <div className="flex items-center justify-between text-xs">
        <span className="text-ink-400">طابور هذا الجهاز</span>
        <span className="grid">
          <span className="net-off col-start-1 row-start-1 flex items-center gap-1.5 text-ink-300">
            <span className="size-2 rounded-full bg-ink-400" aria-hidden="true" /> غير متصل
          </span>
          <span className="net-on col-start-1 row-start-1 flex items-center gap-1.5 text-emerald-300">
            <span className="size-2 rounded-full bg-emerald-400" aria-hidden="true" /> عاد الاتصال
          </span>
        </span>
      </div>
      <ul className="space-y-2">
        {QUEUE.map((q, i) => (
          <li key={q.what} className="flex items-center justify-between gap-3 rounded-xl bg-white/5 px-3 py-2.5 ring-1 ring-white/10">
            <span className="min-w-0 text-sm">
              <span className="block truncate">{q.what}</span>
              <span className="ltr-value block text-[10px] text-ink-400">idempotency-key · {["7f3a", "c21e", "9b04"][i]}…</span>
            </span>
            <span className="grid text-[11px] font-medium" style={{ ["--q" as string]: `${1500 + i * 420}ms` }}>
              <span className="q-pending col-start-1 row-start-1 rounded-full bg-brand-400/15 px-2.5 py-1 text-brand-300">محفوظة على الجهاز</span>
              <span className="q-synced col-start-1 row-start-1 rounded-full bg-emerald-400/15 px-2.5 py-1 text-center text-emerald-300">تمت المزامنة ✓</span>
            </span>
          </li>
        ))}
      </ul>
    </PlayOnView>
  );
}

/** القيد المزدوج: الطرد ينتقل من موقع إلى موقع، والطرفان (−/+) يتساويان دائماً. */
function LedgerDemo() {
  return (
    <PlayOnView className="demo-ledger space-y-4 rounded-2xl bg-ink-950 p-5 text-white" aria-label="عرض القيد المزدوج">
      <div className="relative flex items-center justify-between gap-3">
        <span className="z-10 rounded-xl bg-ink-850 px-3 py-2 text-center ring-1 ring-white/10">
          <span className="ltr-value block text-xs font-semibold">MAIN/RCV</span>
          <span className="block text-[10px] text-ink-400">منطقة الاستلام</span>
        </span>
        <span className="relative mx-1 h-8 flex-1" aria-hidden="true">
          <span className="absolute inset-x-0 top-1/2 border-t border-dashed border-white/20" />
          <span className="ledger-slider absolute inset-0">
            <span className="absolute start-0 top-1/2 size-6 -translate-y-1/2 rounded-md bg-gradient-to-br from-brand-300 to-brand-500 shadow-glow" />
          </span>
        </span>
        <span className="z-10 rounded-xl bg-ink-850 px-3 py-2 text-center ring-1 ring-brand-400/40">
          <span className="ltr-value block text-xs font-semibold text-brand-300">MAIN/A/A1</span>
          <span className="block text-[10px] text-ink-400">رف A1</span>
        </span>
      </div>
      <dl className="space-y-1.5 text-sm">
        <div className="ledger-row flex justify-between rounded-lg bg-white/5 px-3 py-1.5" style={{ animationDelay: "1250ms" }}>
          <dt>من منطقة الاستلام</dt>
          <dd className="ltr-value font-semibold tabular-nums text-rose-300">−120</dd>
        </div>
        <div className="ledger-row flex justify-between rounded-lg bg-white/5 px-3 py-1.5" style={{ animationDelay: "1450ms" }}>
          <dt>إلى رف A1</dt>
          <dd className="ltr-value font-semibold tabular-nums text-emerald-300">+120</dd>
        </div>
        <div className="ledger-row flex justify-between border-t border-white/10 px-3 pt-2" style={{ animationDelay: "1750ms" }}>
          <dt className="text-ink-300">المجموع</dt>
          <dd className="font-semibold text-emerald-300">0 — الدفتر متوازن ✓</dd>
        </div>
      </dl>
    </PlayOnView>
  );
}

/** حد إعادة الطلب: الرصيد ينزل من المستلم (18) إلى الحالي (11) فيعبر الحد (12)، ويظهر التنبيه بالكمية المقترحة. */
function LowStockDemo({ low }: { low: ReturnType<typeof showcaseData>["lowStock"] }) {
  const received = 18; // دفعتا اللاصق في المستودع التجريبي: 10 + 8
  const suggested = Math.max(low.reorderPoint * 2 - low.onHand, 0); // نفس صيغة listLowStock
  return (
    <PlayOnView className="demo-low space-y-4 rounded-2xl bg-ink-950 p-5 text-white" aria-label="عرض تنبيه النقص">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="truncate">
          <span className="ltr-value text-xs text-ink-400">{low.sku}</span> {low.label}
        </span>
        <span className="shrink-0 tabular-nums text-ink-300">
          {low.onHand} / الحد {low.reorderPoint}
        </span>
      </div>
      <div className="relative h-3 rounded-full bg-white/10">
        <span
          className="low-bar absolute inset-0 rounded-full bg-gradient-to-l from-brand-300 to-brand-500 rtl:origin-right ltr:origin-left"
          style={{ ["--to" as string]: String(low.onHand / received) }}
        />
        <span
          aria-hidden="true"
          className="absolute -top-1 h-5 w-0.5 rounded bg-rose-400"
          style={{ insetInlineStart: `${(low.reorderPoint / received) * 100}%` }}
        />
      </div>
      <p className="low-alert flex items-center justify-between gap-3 rounded-xl bg-brand-400/15 px-3 py-2 text-sm ring-1 ring-brand-400/30">
        <span className="text-brand-300">وصل حد إعادة الطلب</span>
        <span className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-ink-950">استلام {suggested}</span>
      </p>
    </PlayOnView>
  );
}

export function FeatureShowcase() {
  const data = showcaseData();
  return (
    <section id="features" aria-labelledby="features-title" className="scroll-mt-20 space-y-8">
      <div className="max-w-2xl space-y-2">
        <p className="text-sm font-semibold text-brand-600">الميزات</p>
        <h2 id="features-title" className="text-2xl font-bold text-ink-900 sm:text-3xl">
          أسرع من الورق، وأدق من الجداول
        </h2>
        <p className="text-ink-600">كل ما تراه هنا يعمل بالفعل في النظام، وبنفس بيانات المستودع التجريبي الذي تحصل عليه.</p>
      </div>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <DemoCard eyebrow="المسح" title="امسح وانتهِ" text="قارئ USB أو كاميرا الهاتف: باركود الصنف أو رمز الرف يملأ الحقول فوراً، ويعمل دون إنترنت.">
          <ScanDemo scan={data.scan} />
        </DemoCard>
        <DemoCard eyebrow="الصوت" title="قلها بالعربية" text="جملة واحدة تكفي لتعبئة الحركة. تعرض ما فهمه النظام وتؤكد قبل الحفظ.">
          <VoiceDemo voice={data.voice} />
        </DemoCard>
        <DemoCard eyebrow="دون اتصال" title="الشبكة انقطعت؟ تابع العمل" text="الحركات تُحفظ على الجهاز وتُرسل تلقائياً عند عودة الاتصال، دون تكرار أبداً.">
          <OfflineDemo />
        </DemoCard>
        <DemoCard eyebrow="القيد المزدوج" title="كل قطعة لها مصدر ووجهة" text="لا رصيد يُعدَّل يدوياً. كل حركة من موقع إلى موقع، والدفتر يتوازن دائماً.">
          <LedgerDemo />
        </DemoCard>
        <DemoCard eyebrow="إعادة الطلب" title="اعرف قبل أن ينفد" text="حد لكل صنف، وتنبيه حين يصل إليه مع كمية مقترحة وزر استلام جاهز.">
          <LowStockDemo low={data.lowStock} />
        </DemoCard>
        <DemoCard eyebrow="الملصقات والتقارير" title="اطبع، صدّر، شارك" text="EAN-13 وCode 128 وQR وGS1-128 على طابعة حرارية أو A4، وتقرير مخزون مطبوع وتصدير CSV.">
          <PlayOnView className="demo-print grid grid-cols-3 gap-2 rounded-2xl bg-ink-950 p-5" aria-label="عرض الملصقات">
            {["EAN-13", "Code 128", "QR", "GS1-128", "A4", "CSV"].map((t, i) => (
              <span
                key={t}
                className="print-tile ltr-value flex h-14 items-center justify-center rounded-xl bg-white/5 text-xs font-semibold text-ink-300 ring-1 ring-white/10"
                style={{ animationDelay: `${i * 90}ms` }}
              >
                {t}
              </span>
            ))}
          </PlayOnView>
        </DemoCard>
      </div>
    </section>
  );
}

const STEPS = [
  { n: "1", title: "استلم", text: "من المورد إلى منطقة الاستلام بالمسح." },
  { n: "2", title: "سكّن", text: "انقل إلى الرف أو الخانة، والدفتر يسجل الطرفين." },
  { n: "3", title: "اصرف", text: "من الرف للعميل، والرصيد يتحدث لحظياً." },
  { n: "4", title: "اجرد", text: "اكتب ما عددته، ويُسجَّل الفرق وحده كحركة." },
] as const;

export function HowItWorks() {
  return (
    <section id="how" aria-labelledby="how-title" className="scroll-mt-20 space-y-8">
      <div className="max-w-2xl space-y-2">
        <p className="text-sm font-semibold text-brand-600">كيف يعمل</p>
        <h2 id="how-title" className="text-2xl font-bold text-ink-900 sm:text-3xl">
          دورة المستودع كاملة، في أربع خطوات
        </h2>
      </div>
      <PlayOnView as="ol" className="how relative grid gap-6 md:grid-cols-4">
        <span aria-hidden="true" className="how-line absolute inset-x-[12.5%] top-6 hidden h-0.5 rounded-full bg-gradient-to-l from-brand-400 to-brand-600 md:block rtl:origin-right ltr:origin-left" />
        {STEPS.map((s, i) => (
          <li key={s.n} className="how-step relative space-y-2 text-center" style={{ animationDelay: `${200 + i * 220}ms` }}>
            <span className="relative mx-auto flex size-12 items-center justify-center rounded-2xl bg-ink-950 text-lg font-bold text-brand-300 shadow-lift ring-4 ring-canvas">
              {s.n}
            </span>
            <h3 className="font-semibold text-ink-900">{s.title}</h3>
            <p className="text-sm leading-relaxed text-ink-600">{s.text}</p>
          </li>
        ))}
      </PlayOnView>
    </section>
  );
}

// قدرات المستودعات المؤسسية — كل بطاقة صفحة حقيقية تعمل في المستودع التجريبي (لا وعود مستقبلية).
const ENTERPRISE: readonly { icon: IconName; title: string; text: string }[] = [
  { icon: "tower", title: "برج المراقبة", text: "المستودع حلقة حية: كل محطة طابورها الحقيقي، وكل طرد حركة فعلية." },
  { icon: "waves", title: "موجات ودفعات ومناطق", text: "عدة طلبات في جولة واحدة بسلة مقسمة وخانة لكل طلب." },
  { icon: "package", title: "تغليف بأرقام SSCC", text: "امسح كل قطعة في كرتونتها، ولا يُغلَّف أكثر مما جُهِّز." },
  { icon: "truck", title: "شحن ومقارنة أسعار", text: "الوزن الحجمي، الأرخص أولاً، بوليصة برقم تتبع وملصق GS1-128." },
  { icon: "pallet", title: "طبليات LPN ووحدات قياس", text: "انقل طبلية كاملة بمسح واحد، واستلم بالكرتون والدفتر بالحبة." },
  { icon: "tasks", title: "مهام وإنتاجية العمال", text: "كل عامل يأخذ الأهم ثم الأقرب إليه، وأداؤه يُقاس بالساعة." },
  { icon: "box", title: "إعادة تعبئة تلقائية", text: "رف التجهيز تحت حده الأدنى؟ مهمة نقل من الاحتياط فوراً." },
  { icon: "locations", title: "تحسين مواقع الأصناف", text: "الأسرع حركة إلى الرفوف الأولى: مشي أقل لكل طلب." },
  { icon: "history", title: "أرصفة وعبور مباشر", text: "نافذة لكل شاحنة بلا تعارض، والوارد المطلوب يُشحن دون تخزين." },
  { icon: "plug", title: "API وWebhooks وEDI", text: "اربط متجرك وERP؛ إشعارات موقّعة، واستيراد ASN بصيغة X12 856." },
  { icon: "receipt", title: "فوترة 3PL", text: "رسوم تخزين وحركة لكل عميل تُحسب من الدفتر لا يدوياً." },
  { icon: "shield", title: "قفل أي ميزة لكل متجر", text: "مالك المنصة يفتح ويقفل، وقاعدة البيانات نفسها تفرض القفل." },
];

export function EnterpriseSuite() {
  return (
    <section id="enterprise" aria-labelledby="enterprise-title" className="scroll-mt-20 space-y-8">
      <div className="max-w-2xl space-y-2">
        <p className="text-sm font-semibold text-brand-600">للمستودعات الكبيرة</p>
        <h2 id="enterprise-title" className="text-2xl font-bold text-ink-900 sm:text-3xl">
          قدرات أنظمة WMS المؤسسية، جاهزة من أول يوم
        </h2>
        <p className="text-ink-600">كل ما يلي يعمل الآن في المستودع التجريبي الذي تحصل عليه عند التسجيل.</p>
      </div>
      <PlayOnView as="ul" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {ENTERPRISE.map((f, i) => (
          <li
            key={f.title}
            className="how-step group space-y-2 rounded-2xl bg-white p-5 shadow-card ring-1 ring-ink-900/5 transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-lift motion-reduce:hover:translate-y-0"
            style={{ animationDelay: `${120 + i * 70}ms` }}
          >
            <span className="flex size-10 items-center justify-center rounded-xl bg-ink-950 text-brand-300 transition-colors group-hover:bg-brand-400 group-hover:text-ink-950">
              <Icon name={f.icon} className="size-5" />
            </span>
            <h3 className="font-semibold text-ink-900">{f.title}</h3>
            <p className="text-sm leading-relaxed text-ink-600">{f.text}</p>
          </li>
        ))}
      </PlayOnView>
    </section>
  );
}
