// واجهة «كايروس للمحاسبة» للزائر: جملة واحدة واضحة، مشهد حي من يوم المحل (فاتورة، صندوقان بالليرة والدولار،
// شيك، تذكير واتساب) بعمق ثلاثي الأبعاد يتبع المؤشر، ثم ما يميزنا عمّا في السوق بلغة صاحب المحل — بلا مصطلحات.
import Link from "next/link";
import { Tilt3D } from "@/components/motion3d/Tilt3D";

const STRENGTHS: readonly { title: string; text: string; mark: string }[] = [
  { title: "الليرة والدولار معاً", text: "لكل عملة صندوقها، والصرافة بينهما بضغطة، وقيمة دولاراتك تُحدَّث بسعر اليوم تلقائياً.", mark: "$" },
  { title: "الشيكات بلا دفتر", text: "شيك العميل في الحافظة حتى يُحصَّل أو يرتد، وتظهيره لمورد — مع تذكير قبل موعده.", mark: "✓" },
  { title: "البيع بالتقسيط", text: "جدول أقساط لكل فاتورة، والمتأخر يظهر أولاً، والتذكير برسالة واتساب جاهزة.", mark: "٪" },
  { title: "قلها بصوتك", text: "«تنين طقم كاسات» تضيفها للفاتورة، و«رصيد أبو أحمد» يجيبك فوراً، و«مية دولار بالليرة» يحسبها.", mark: "◉" },
  { title: "نقطة بيع بالباركود", text: "امسح وبِع، والباقي للزبون محسوب، والموظف يبيع ويقبض دون أن يرى حساباتك.", mark: "▦" },
  { title: "أرباحك الحقيقية", text: "تكلفة كل قطعة بالمتوسط، والربح لكل صنف وكل شهر، والسنة كلها في مجسّم أمامك.", mark: "↗" },
];

function Receipt() {
  return (
    <div data-depth="2" className="w-64 rounded-3xl bg-white p-4 text-ink-900 shadow-2xl ring-1 ring-black/5">
      <p className="flex items-center justify-between text-xs text-ink-500">
        <span>فاتورة بيع</span>
        <span className="ltr-value">S-1284</span>
      </p>
      <ul className="mt-3 space-y-1.5 text-sm">
        <li className="flex justify-between"><span>طقم كاسات ×2</span><span className="ltr-value">50,000</span></li>
        <li className="flex justify-between"><span>إبريق شاي</span><span className="ltr-value">18,500</span></li>
        <li className="flex justify-between text-ink-500"><span>خصم</span><span className="ltr-value">−3,500</span></li>
      </ul>
      <p className="mt-3 flex items-end justify-between border-t border-dashed border-ink-200 pt-3">
        <span className="text-xs text-ink-500">المجموع</span>
        <span className="ltr-value text-2xl font-bold">65,000</span>
      </p>
    </div>
  );
}

export function AccountingLanding() {
  return (
    <div className="space-y-24 pb-10">
      <section className="relative -mx-4 -mt-8 overflow-hidden rounded-b-[2.5rem] bg-[#0e2a47] px-6 pb-16 pt-14 text-white sm:-mx-6 sm:px-10">
        <div aria-hidden="true" className="pointer-events-none absolute -start-24 -top-24 size-96 rounded-full bg-teal-400/20 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 end-0 size-[28rem] rounded-full bg-amber-300/15 blur-3xl" />
        <div className="relative grid items-center gap-12 lg:grid-cols-[1.05fr_1fr]">
          <div className="space-y-6">
            <p className="inline-flex rounded-full bg-white/10 px-3 py-1 text-xs text-teal-100 ring-1 ring-white/15">من كايروس · تجربة كاملة 10 أيام</p>
            <h1 className="text-4xl font-bold leading-[1.25] sm:text-5xl">
              حسابات محلّك كلها
              <br />
              <span className="text-teal-200">بالليرة والدولار، في جيبك.</span>
            </h1>
            <p className="max-w-xl text-lg leading-8 text-white/75">
              بِع بالباركود أو بصوتك، واعرف كم في صندوقك وكم لك على الزبائن، وذكّرهم بالأقساط والشيكات بواتساب — بلا محاسب ولا دفاتر.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="/signup" className="rounded-2xl bg-white px-6 py-3 font-semibold text-[#0e2a47] shadow-lg transition hover:-translate-y-0.5 hover:shadow-xl">
                ابدأ مجاناً الآن
              </Link>
              <Link href="/login" className="rounded-2xl px-6 py-3 font-medium text-white ring-1 ring-white/30 transition hover:bg-white/10">
                لديّ حساب
              </Link>
            </div>
            <p className="text-sm text-white/55">يعمل على الجوال والكمبيوتر · بالعربية بالكامل · يكمل البيع حتى إن انقطع الإنترنت</p>
          </div>

          <Tilt3D className="mx-auto w-full max-w-md" max={10}>
            <div className="relative h-[30rem] [perspective:1100px]">
              <div className="absolute end-0 top-4" data-depth="1">
                <div className="w-56 rounded-3xl bg-gradient-to-br from-teal-500 to-teal-700 p-4 shadow-2xl">
                  <p className="text-xs text-white/70">صندوق الليرة</p>
                  <p className="ltr-value mt-1 text-2xl font-bold">4,820,000</p>
                  <p className="mt-3 text-xs text-white/70">صندوق الدولار</p>
                  <p className="ltr-value text-xl font-bold">$ 1,250</p>
                  <p className="mt-1 text-[11px] text-teal-100">بسعر اليوم 148 · ربح صرف +12,400</p>
                </div>
              </div>
              <div className="absolute start-0 top-40">
                <Receipt />
              </div>
              <div className="absolute -bottom-2 end-2" data-depth="3">
                <div className="w-60 rounded-2xl rounded-ee-sm bg-[#dcf8c6] p-3 text-sm text-[#0b3d1f] shadow-xl">
                  مرحباً أبو أحمد، نذكّركم بموعد القسط رقم 3 بتاريخ 2027-01-05. المبلغ: 150,000 ل.س
                  <span className="mt-1 block text-end text-[10px] text-[#3b7a52]">واتساب · ✓✓</span>
                </div>
              </div>
              <div className="absolute -bottom-10 start-4" data-depth="2">
                <div className="w-48 rotate-[-4deg] rounded-xl bg-amber-50 p-3 text-xs text-amber-950 shadow-xl ring-1 ring-amber-900/10">
                  <p className="font-semibold">شيك رقم 445566</p>
                  <p className="text-amber-800">يستحق بعد 3 أيام · في الحافظة</p>
                </div>
              </div>
            </div>
          </Tilt3D>
        </div>
      </section>

      <section aria-labelledby="why" className="space-y-8">
        <div className="max-w-2xl space-y-2">
          <h2 id="why" className="text-3xl font-bold text-ink-900">ما لا تجده في برامج المحاسبة الأخرى</h2>
          <p className="text-ink-600">بُني لمحلات سوريا كما تعمل فعلاً: دفع بالعملتين، شيكات مؤجلة، تقسيط، وزبائن على واتساب.</p>
        </div>
        <ul className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {STRENGTHS.map((f) => (
            <li key={f.title} className="group rounded-3xl bg-white p-6 shadow-card ring-1 ring-ink-900/[0.05] transition duration-300 hover:-translate-y-1 hover:shadow-xl">
              <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-2xl bg-[#0e2a47] text-lg font-bold text-teal-200 transition group-hover:rotate-[-6deg]">
                {f.mark}
              </span>
              <h3 className="mt-4 text-lg font-semibold text-ink-900">{f.title}</h3>
              <p className="mt-1.5 leading-7 text-ink-600">{f.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="levels" className="grid items-center gap-8 rounded-[2rem] bg-white p-8 shadow-card ring-1 ring-ink-900/[0.05] lg:grid-cols-2">
        <div className="space-y-3">
          <h2 id="levels" className="text-2xl font-bold text-ink-900">بسيط لصاحب المحل، كامل للمحاسب</h2>
          <p className="leading-7 text-ink-600">
            تبدأ بثلاثة أزرار: بِع، اقبض، اصرف. وحين تكبر تفتح شجرة الحسابات والقيود والإقفال السنوي من الإعدادات — نفس الدفاتر، بلا نقل بيانات.
          </p>
        </div>
        <ol className="grid gap-3 sm:grid-cols-3">
          {[
            ["بسيط", "فواتير وقبض ودفع، «له» و«عليه» بدل مدين ودائن"],
            ["متوسط", "شجرة الحسابات ودفتر الأستاذ وميزان المراجعة"],
            ["متقدم", "قيود يدوية وإقفال الفترات والسنة المالية"],
          ].map(([t, d], i) => (
            <li key={t} className="rounded-2xl bg-canvas p-4">
              <span className="ltr-value text-xs text-ink-400">0{i + 1}</span>
              <p className="font-semibold text-ink-900">{t}</p>
              <p className="mt-1 text-sm text-ink-600">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="rounded-[2rem] bg-gradient-to-l from-[#0e2a47] to-[#16466f] px-8 py-12 text-center text-white">
        <h2 className="text-3xl font-bold">جرّبه على محلّك اليوم</h2>
        <p className="mx-auto mt-2 max-w-xl text-white/70">عشرة أيام بكل الميزات، بلا بطاقة ولا التزام. نساعدك في إدخال أصنافك وأرصدتك الأولى.</p>
        <Link href="/signup" className="mt-6 inline-block rounded-2xl bg-white px-8 py-3 font-semibold text-[#0e2a47] shadow-lg transition hover:-translate-y-0.5">
          ابدأ الآن
        </Link>
      </section>
    </div>
  );
}
