// شريط «كيف أستخدم هذه الصفحة؟» — يظهر في الوضع البسيط فقط، لمن لم يستخدم نظام مستودعات من قبل.
// جملة تشرح الغرض بكلمات يومية، وثلاث خطوات مرقّمة. بلا مصطلحات (لا FEFO ولا SKU ولا قيد مزدوج).
import { DESKTOP, EDITION, PLAIN, TERMS } from "@/core/edition";
import { getUiMode } from "@/server/ui-mode";
import { Icon, type IconName } from "@/components/shell/icons";

export type GuidePage = "stock" | "catalog" | "locations" | "labels" | "reports" | "members";

const HOME = EDITION.id === "homeware";

const GUIDES: Readonly<Record<GuidePage, { icon: IconName; purpose: string; steps: readonly string[]; tip?: string }>> = {
  stock: {
    icon: "scan",
    purpose: "هنا تسجّل كل ما يدخل المخزن أو يخرج منه، والكميات تتحدث تلقائياً.",
    steps: [
      "اختر ما حدث: «استلام» إن وصلتك بضاعة، «صرف/بيع» إن خرجت، «نقل» إن غيّرت مكانها، «جرد» إن عددتها.",
      "اختر الصنف ومكانه — أو امسح الباركود بالقارئ أو بكاميرا الهاتف.",
      "اكتب الكمية واضغط «تسجيل». انتهى!",
    ],
    tip: "أخطأت؟ لا تقلق: زر «عكس» في آخر الحركات يلغي أي حركة بحركة معاكسة.",
  },
  catalog: {
    icon: "catalog",
    purpose: "قائمة كل ما تخزّنه: اسمه، سعره، وباركوده.",
    steps: [
      DESKTOP ? "ابحث عن صنف بالاسم أو الباركود." : "ابحث عن صنف بالاسم أو الباركود — أو قلها بصوتك بالضغط على الميكروفون.",
      "لإضافة صنف جديد: املأ «صنف جديد» على الجانب (الاسم والفئة يكفيان للبداية).",
      "اضغط على أي صنف لترى مقاساته أو عبواته وكمياته.",
    ],
  },
  locations: {
    icon: "locations",
    purpose: HOME
      ? "أماكن البضاعة مرتبة كما في الواقع: المتجر ← صالة العرض أو المخزن ← الرف."
      : "أماكن التخزين مرتبة كما في الواقع: المستودع ← الممر ← الرف.",
    steps: [
      HOME ? "أنشئ المتجر أولاً، ثم صالة العرض والمخزن داخله، ثم الرفوف داخل كل منهما." : "أنشئ المستودع أولاً، ثم الممرات داخله، ثم الرفوف داخل كل ممر.",
      "أعطِ كل مكان رمزاً قصيراً تكتبه على الرف (مثل A1).",
      "اطبع ملصقاً لكل رف من «طباعة ملصقات» لتمسحه بدل الكتابة.",
    ],
  },
  labels: {
    icon: "labels",
    purpose: "اطبع ملصقات بباركود للأصناف والرفوف، فيصبح العمل مسحاً بدل الكتابة.",
    steps: ["اختر الأصناف أو الرفوف التي تريد ملصقاتها.", "اختر مقاس الطابعة (حرارية صغيرة أو ورق A4) واضغط «معاينة».", "اضغط «طباعة»."],
  },
  reports: {
    icon: "report",
    purpose: `ملخص ${TERMS.yourPlace} في صفحة واحدة: ماذا عندك، وماذا ينقصك.`,
    steps: ["راجع الأرقام في الأعلى.", "انظر «أصناف تحتاج إعادة طلب» لتعرف ماذا تشتري.", "اضغط «طباعة التقرير» لحفظه PDF أو طباعته."],
  },
  members: {
    icon: "members",
    purpose: "أضف من يعمل معك وحدد ماذا يستطيع أن يفعل.",
    steps: ["اطلب من زميلك إنشاء حساب أولاً.", "أضف بريده هنا واختر دوره: «موظف مخزن» للعمل اليومي، «مدير» للإعدادات.", `يستطيع الدخول فوراً ورؤية هذا ${TERMS.thePlace}.`],
  },
};

export async function SimpleGuide({ page }: { page: GuidePage }) {
  if (PLAIN || (await getUiMode()) !== "simple") return null; // «كايروس للمحاسبة»: الصفحة نفسها بسيطة
  const g = GUIDES[page];
  return (
    <section aria-label="كيف أستخدم هذه الصفحة؟" className="no-print rounded-2xl bg-paper p-4 ring-1 ring-ink-900/10 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-400 text-night">
          <Icon name={g.icon} className="size-5" />
        </span>
        <div className="min-w-0 space-y-3">
          <p className="font-semibold text-ink-900">{g.purpose}</p>
          <ol className="grid gap-2 md:grid-cols-3">
            {g.steps.map((step, i) => (
              <li key={i} className="flex gap-2 text-sm leading-relaxed text-ink-700">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-night text-xs font-bold text-brand-300">{i + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          {g.tip ? <p className="text-xs text-ink-500">💡 {g.tip}</p> : null}
        </div>
      </div>
    </section>
  );
}
