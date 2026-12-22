import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { DEMO_DOCK } from "@/core/dashboard/demo-dock";
import { EDITION, TERMS } from "@/core/edition";
import { getShowroomItems } from "@/core/services/showroom";
import { HomewareLanding } from "@/components/marketing/HomewareLanding";
import { AccountingLanding } from "@/components/marketing/AccountingLanding";
import { Tilt3D } from "@/components/motion3d/Tilt3D";
import { Showroom3D } from "@/components/showroom3d/Showroom3D";
import { hasRole, type MemberRole } from "@/core/roles";
import { getDailyFlow, getDockData } from "@/core/services/dashboard";
import { listLowStock } from "@/core/services/inventory";
import { getTowerData } from "@/core/services/tower";
import { zonedMinutes } from "@/core/time";
import { requestTime } from "@/server/clock";
import { Stat, StatStrip } from "@/components/ui/kit";
import { listLocations } from "@/core/services/locations";
import { LivePulse } from "@/components/dashboard/LivePulse";
import { Warehouse3D } from "@/components/dashboard/Warehouse3D";
import { SeedDemo } from "@/components/dashboard/SeedDemo";
import { WarehouseLive } from "@/components/warehouse3d/WarehouseLive";
import type { DockData } from "@/core/dashboard/dock-layout";

/** أرقام المسرح من نفس لقطة الدفتر، دون أي رقم مختلق. */
const figuresOf = (d: DockData) => ({
  days: d.days,
  totalMovements: d.totalMovements,
  internalTransfers: d.internalTransfers,
  itemsOnHand: d.itemsOnHand,
  racksTotal: d.racksTotal,
  discrepancies: d.discrepancies,
});
const DEMO_FIGURES = figuresOf(DEMO_DOCK);
import { PlayOnView } from "@/components/marketing/PlayOnView";
import { EnterpriseSuite, FeatureShowcase, HowItWorks } from "@/components/marketing/Showcase";
import { LowStockAlert } from "@/components/stock/LowStockAlert";
import { Icon, type IconName } from "@/components/shell/icons";
import { Loading, PageHeader } from "@/components/ui/layout";
import { getSession, getStoreContext, isPlatformAdmin } from "@/server/auth/session";
import { getUiMode } from "@/server/ui-mode";

const ACTIONS: readonly { href: string; title: string; text: string; icon: IconName; min: MemberRole }[] = [
  { href: "/stock", title: "تسجيل حركة", text: "استلام، صرف، نقل، جرد — بالمسح أو الكاميرا أو الصوت، ودون اتصال.", icon: "scan", min: "staff" },
  EDITION.id === "homeware"
    ? { href: "/catalog", title: "الأصناف", text: "الأصناف بألوانها وسعاتها ووحداتها، والباركود والسعر لكل نسخة.", icon: "box", min: "staff" }
    : { href: "/catalog", title: "الكتالوج", text: "الأصناف ونسخها بالعبوة والمقاس، والباركود لكل نسخة.", icon: "catalog", min: "staff" },
  { href: "/labels", title: "طباعة الملصقات", text: "EAN-13 وCode 128 وQR وGS1-128، حراري أو A4.", icon: "labels", min: "staff" },
  { href: "/reports", title: "التقارير", text: `مؤشرات ${TERMS.thePlace}، أصناف تحت حد الطلب، وتقرير مطبوع منظم.`, icon: "report", min: "staff" },
];

// الوضع البسيط: المهام اليومية بكلمات يقولها صاحب المخزن نفسه، كل زر يفتح النموذج الصحيح جاهزاً.
const TASKS: readonly { href: string; title: string; text: string; icon: IconName; tone: string }[] = [
  { href: "/stock?kind=receipt#movement-form", title: "وصلتني بضاعة", text: "سجّل ما استلمته من المورد", icon: "box", tone: "bg-emerald-500 text-white" },
  { href: "/stock?kind=issue#movement-form", title: "بعت أو صرفت", text: "سجّل ما خرج من المخزن", icon: "truck", tone: "bg-rose-500 text-white" },
  { href: "/stock?kind=transfer#movement-form", title: "نقلت بضاعة لمكان آخر", text: "من رف إلى رف أو لمستودع آخر", icon: "arrow", tone: "bg-sky-500 text-white" },
  { href: "/stock?kind=count#movement-form", title: "عددت المخزون", text: "اكتب ما وجدته، والفرق يُحسب وحده", icon: "tasks", tone: "bg-violet-500 text-white" },
  { href: "/catalog", title: "أضف صنفاً أو ابحث عنه", text: "اسمه وسعره وباركوده", icon: "catalog", tone: "bg-brand-400 text-ink-950" },
  { href: "/reports", title: "كم عندي؟ وماذا ينقصني؟", text: "ملخص المخزون وما يحتاج شراء", icon: "report", tone: "bg-ink-900 text-brand-300" },
];

// «منزلي»: نفس المهام بلغة متجر الأدوات المنزلية.
const HOME_TASKS: readonly (typeof TASKS)[number][] = [
  { href: "/stock?kind=receipt#movement-form", title: "وصلتني بضاعة", text: "سجّل ما استلمته من المورد", icon: "box", tone: "bg-emerald-500 text-white" },
  { href: "/stock?kind=issue#movement-form", title: "بعت لزبون", text: "طنجرة، طقم، أو جهاز برقمه", icon: "tag", tone: "bg-rose-500 text-white" },
  { href: "/stock?kind=transfer#movement-form", title: "نقلت لصالة العرض أو لفرع", text: "من مخزن الكراتين إلى الرف أو الفرع", icon: "arrow", tone: "bg-sky-500 text-white" },
  { href: "/stock?kind=count#movement-form", title: "عددت رفاً", text: "اكتب ما وجدته، والفرق يُحسب وحده", icon: "tasks", tone: "bg-violet-500 text-white" },
  { href: "/catalog", title: "أضف صنفاً أو طقماً", text: "بألوانه وسعاته وباركوده", icon: "catalog", tone: "bg-brand-400 text-ink-950" },
  { href: "/reports", title: "كم عندي؟ وماذا ينقصني؟", text: "ملخص المتجر وما يحتاج شراء", icon: "report", tone: "bg-ink-900 text-brand-300" },
];

function TaskCard({ href, title, text, icon, tone }: (typeof TASKS)[number]) {
  return (
    <Link
      href={href}
      className="spot spot-lift group flex items-center gap-4 rounded-2xl bg-white p-5 shadow-card ring-1 ring-ink-900/5 hover:ring-brand-400/60"
    >
      <span className={`flex size-14 shrink-0 items-center justify-center rounded-2xl transition-transform duration-300 group-hover:scale-105 motion-reduce:group-hover:scale-100 ${tone}`}>
        <Icon name={icon} className="size-7" />
      </span>
      <span className="min-w-0">
        <span className="block text-lg font-bold text-ink-900">{title}</span>
        <span className="block text-sm text-ink-500">{text}</span>
      </span>
    </Link>
  );
}

function ActionCard({ href, title, text, icon }: { href: string; title: string; text: string; icon: IconName }) {
  return (
    <Link
      href={href}
      className="group relative flex flex-col gap-3 rounded-2xl bg-white p-5 shadow-card ring-1 ring-ink-900/5 transition-[transform,box-shadow] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-lift motion-reduce:transition-none motion-reduce:hover:translate-y-0"
    >
      <span className="flex size-10 items-center justify-center rounded-xl bg-ink-900 text-brand-300 transition-colors duration-300 group-hover:bg-brand-400 group-hover:text-ink-950">
        <Icon name={icon} />
      </span>
      <span className="font-semibold text-ink-900">{title}</span>
      <span className="text-sm leading-relaxed text-ink-600">{text}</span>
      <Icon
        name="arrow"
        className="absolute end-5 top-6 size-4 text-ink-300 transition-[translate,color] duration-300 group-hover:text-ink-700 rtl:group-hover:-translate-x-1 ltr:rotate-180 ltr:group-hover:translate-x-1 motion-reduce:transition-none"
      />
    </Link>
  );
}

/** تحية بحسب الساعة المحلية للمتجر. */
function greeting(minutes: number): string {
  const h = Math.floor(minutes / 60);
  return h < 5 ? "ليلة هادئة" : h < 12 ? "صباح الخير" : h < 18 ? "طاب يومك" : "مساء الخير";
}

async function Dashboard() {
  const ctx = await getStoreContext();
  if (!ctx) redirect((await isPlatformAdmin()) ? "/admin" : "/stores");
  const home = EDITION.id === "homeware";
  const [data, daily, lowStock, tower, showroom] = await Promise.all([
    getDockData(ctx.db, ctx.tenant.id, 30),
    getDailyFlow(ctx.db, ctx.tenant.id, 30),
    listLowStock(ctx.db, ctx.tenant.id),
    getTowerData(ctx.db, ctx.tenant.id, 7),
    home ? getShowroomItems(ctx.db, ctx.tenant.id) : Promise.resolve([]),
  ]);
  const session = await getSession();
  const simple = (await getUiMode()) === "simple";
  const firstName = session?.user.name.trim().split(/\s+/)[0] ?? "";
  // مستودع جديد بلا مواقع ولا حركات: نعرض التعبئة التجريبية للمدير/المالك
  const empty =
    data.totalMovements === 0 &&
    hasRole(ctx.role, "manager") &&
    (await listLocations(ctx.db, ctx.tenant.id)).every((l) => l.isVirtual);
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={`${greeting(zonedMinutes(new Date(requestTime())))}${firstName ? `، ${firstName}` : ""} · ${ctx.tenant.name}`}
        title={simple ? (home ? "أهلاً بك في متجرك" : "أهلاً بك في مخزنك") : "لوحة التحكم"}
        description={
          simple
            ? `اختر ما حدث في ${home ? "متجرك" : "مخزنك"} من الأزرار بالأسفل، وسنفتح لك النموذج المناسب جاهزاً. كل شيء يُحفظ حتى دون إنترنت.`
            : `حركة المخزون كما سجّلها الدفتر: ما دخل من الموردين، وما خرج ${home ? "للزبائن" : "للعملاء"}، وما عدّلته الجرود والتجميع.`
        }
      />
      {empty ? <SeedDemo /> : null}
      {simple && !empty ? (
        <section aria-labelledby="tasks-title" className="space-y-4">
          <h2 id="tasks-title" className="text-xl font-bold text-ink-900">
            ماذا تريد أن تفعل الآن؟
          </h2>
          <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {(EDITION.id === "homeware" ? HOME_TASKS : TASKS).map((t) =>
              EDITION.id === "homeware" ? (
                <Tilt3D key={t.href} max={6} glare={false}>
                  <TaskCard {...t} />
                </Tilt3D>
              ) : (
                <TaskCard key={t.href} {...t} />
              ),
            )}
          </div>
        </section>
      ) : null}
      {simple && !empty ? <LowStockAlert rows={lowStock} compact /> : null}
      {!empty && !simple && home ? (
        <StatStrip label="حال المتجر الآن">
          <Stat icon="tag" tone="brand" label="حجوزات الزبائن" value={tower.figures.ordersInFlight} hint="طلبات محجوزة تنتظر التسليم" />
          <Stat icon="box" label="أصناف بالرصيد" value={Number(data.itemsOnHand)} hint="في الصالة والمخزن والفروع" />
          <Stat icon="arrow" tone="violet" label="نقل داخلي" value={data.internalTransfers} hint="خلال 30 يوماً" />
          <Stat icon="report" tone={lowStock.length ? "amber" : "emerald"} label="تحت حد إعادة الطلب" value={lowStock.length} hint={lowStock.length ? "تحتاج شراء" : "كل الأرصدة فوق حدها"} />
        </StatStrip>
      ) : null}
      {!empty && !simple && !home ? (
        <StatStrip label="نبض المستودع الآن">
          <Stat icon="tag" tone="brand" label="طلبات قيد التنفيذ" value={tower.figures.ordersInFlight} hint="محجوزة أو تُجهَّز أو تُغلَّف" />
          <Stat icon="truck" label="شاحنات اليوم" value={tower.figures.trucksToday} hint={tower.figures.lateTrucks ? `${tower.figures.lateTrucks} متأخرة` : "لا تأخير"} />
          <Stat icon="tasks" tone="violet" label="مهام مفتوحة" value={tower.figures.openTasks} hint="في طابور العمال" />
          <Stat icon="box" tone={lowStock.length ? "amber" : "emerald"} label="تحت حد إعادة الطلب" value={lowStock.length} hint={lowStock.length ? "تحتاج توريداً" : "كل الأرصدة فوق حدها"} />
        </StatStrip>
      ) : null}
      <LivePulse daily={daily} itemsOnHand={data.itemsOnHand} internalTransfers={data.internalTransfers} discrepancies={data.discrepancies} />
      {/* مستودعك حيّاً بثلاثة أبعاد (بدل خزانة الأدراج): مناطق أرضية ومنصات وعمال ورافعات من بيانات الدفتر */}
      {/* «منزلي»: معرض ثلاثي الأبعاد لأصناف المتجر نفسه (أكثرها حضوراً في المخزون) بأسعارها وألوانها */}
      {!empty && home && showroom.length ? (
        <section aria-labelledby="showroom-title" className="space-y-3">
          <h2 id="showroom-title" className="text-lg font-bold text-ink-900">
            معرض متجرك
          </h2>
          <Showroom3D items={showroom} variant="panel" />
        </section>
      ) : null}
      {!empty && !home ? <WarehouseLive data={data} figures={figuresOf(data)} fallback={<Warehouse3D data={data} figures={figuresOf(data)} />} /> : null}
      {!simple ? <LowStockAlert rows={lowStock} compact /> : null}
      {simple ? null : (
      <section aria-label="إجراءات سريعة" className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {ACTIONS.filter((a) => hasRole(ctx.role, a.min)).map((a) => (
          <ActionCard key={a.href} {...a} />
        ))}
      </section>
      )}
    </div>
  );
}

const FACTS: readonly { value: string; label: string }[] = [
  { value: "4", label: "أنواع باركود: EAN-13 وCode 128 وQR وGS1-128" },
  { value: "0", label: "تعديل يدوي للأرصدة — كل تغيير حركة مسجلة" },
  { value: "3", label: "أدوار بصلاحيات مفروضة في قاعدة البيانات" },
  { value: "5", label: "أنواع حركات يومية تُسجَّل دون اتصال وتتزامن لاحقاً" },
];

const INCLUDED: readonly string[] = [
  "مستودعات متعددة بمواقع حتى الرف والخانة",
  "استلام، صرف، نقل، جرد، ومرتجعات بالقيد المزدوج",
  "مسح بالقارئ أو الكاميرا، وإدخال صوتي بالعربية",
  "تتبع بالتشغيلة والصلاحية أو بالرقم التسلسلي",
  "تجميع الأطقم وتفكيكها في عملية ذرية واحدة",
  "تنبيهات حد إعادة الطلب، وتصدير CSV وتقرير مطبوع",
  "عمل دون اتصال مع مزامنة تلقائية بلا تكرار",
  "فريق بأدوار: مالك، مدير، موظف مخزن",
];

const CTA_PRIMARY =
  "rounded-xl bg-brand-400 px-6 py-3 text-sm font-semibold text-ink-950 shadow-glow transition-[transform,background-color] duration-150 hover:bg-brand-300 active:scale-[0.98] motion-reduce:active:scale-100";

function Landing() {
  return (
    <div className="space-y-20 sm:space-y-28">
      {/* البطل: الوعد ودعوة التسجيل بجانب العنصر المميز */}
      <section className="relative -mx-4 -mt-8 overflow-hidden bg-ink-950 px-4 py-12 text-white sm:-mx-6 sm:mt-0 sm:rounded-[2rem] sm:px-10 sm:py-16 lg:mx-0">
        <div className="dock-floor pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
        <div aria-hidden="true" className="pointer-events-none absolute -top-32 end-[-8rem] size-[28rem] rounded-full bg-brand-400/20 blur-3xl" />
        <div className="hero-in relative grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-end lg:gap-12">
          <h1 className="text-[2.1rem] font-bold leading-[1.2] text-balance sm:text-5xl sm:leading-[1.12] lg:text-[3.4rem]">
            كل قطعة في مستودعك، <span className="text-brand-300">في مكانها الصحيح</span>.
          </h1>
          <div className="space-y-5">
            <p className="max-w-[58ch] text-base leading-relaxed text-ink-300 sm:text-lg">
              استلم وسكّن واصرف واجرد بالمسح أو بالصوت، حتى دون إنترنت — بدفتر قيد مزدوج لا يسمح لرصيد أن يتغير بلا
              حركة مسجلة.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="/signup" className={CTA_PRIMARY}>
                ابدأ تجربتك الآن
              </Link>
              <Link href="#features" className="rounded-xl px-5 py-3 text-sm font-medium text-white ring-1 ring-white/15 transition-colors hover:bg-white/5">
                شاهد الميزات
              </Link>
            </div>
            <p className="text-xs text-ink-400">
              {EDITION.tagline} · تجربة كاملة الميزات لمدة 10 أيام · مستودع جاهز بالبيانات بنقرة واحدة
            </p>
          </div>
        </div>
        {/* العنصر المميز: المستودع التجريبي الحقيقي حيّاً بثلاثة أبعاد، والرسم الثابت بديله إن غاب WebGL */}
        <div className="relative mt-10 sm:mt-12">
          <WarehouseLive variant="hero" showcase data={DEMO_DOCK} figures={DEMO_FIGURES} fallback={<Warehouse3D showcase data={DEMO_DOCK} figures={DEMO_FIGURES} />} />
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

      <FeatureShowcase />
      <HowItWorks />
      <EnterpriseSuite />

      <section aria-labelledby="included-title" className="grid gap-8 rounded-3xl bg-white p-6 shadow-card ring-1 ring-ink-900/5 sm:p-10 lg:grid-cols-[1fr_1.4fr]">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-brand-600">بلا أقفال</p>
          <h2 id="included-title" className="text-2xl font-bold text-ink-900">
            كل الميزات مفتوحة في التجربة
          </h2>
          <p className="text-sm leading-relaxed text-ink-600">جرّب المنتج كاملاً على بياناتك، أو على مستودع تجريبي جاهز بأصنافه ورفوفه وحركاته.</p>
        </div>
        <PlayOnView as="ul" className="grid gap-3 text-sm text-ink-700 sm:grid-cols-2">
          {INCLUDED.map((f, i) => (
            <li key={f} className="how-step flex gap-2.5" style={{ animationDelay: `${i * 70}ms` }}>
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-xs text-emerald-700" aria-hidden="true">
                ✓
              </span>
              {f}
            </li>
          ))}
        </PlayOnView>
      </section>

      {/* دعوة ختامية */}
      <section className="relative overflow-hidden rounded-[2rem] bg-ink-950 px-6 py-14 text-center text-white sm:px-12">
        <div className="dock-floor pointer-events-none absolute inset-0 opacity-50" aria-hidden="true" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 start-1/2 size-[30rem] -translate-x-1/2 rounded-full bg-brand-400/15 blur-3xl rtl:translate-x-1/2" />
        <div className="relative mx-auto max-w-xl space-y-5">
          <h2 className="text-2xl font-bold sm:text-3xl">جاهز ترتّب مستودعك؟</h2>
          <p className="text-ink-300">أنشئ حسابك، واختر «تعبئة ببيانات تجريبية»، وابدأ المسح خلال دقيقة.</p>
          <Link href="/signup" className={`${CTA_PRIMARY} inline-block`}>
            ابدأ تجربتك الآن — 10 أيام بكل الميزات
          </Link>
        </div>
      </section>
    </div>
  );
}

async function HomeContent() {
  const session = await getSession();
  if (session) {
    // إصدار بصفحة بداية خاصة (المحاسبة): المسجل يذهب إليها مباشرة متى كان داخل متجر
    if (EDITION.homePath) {
      const ctx = await getStoreContext();
      // الموظف يبدأ من نقطة البيع، والإدارة من لوحة الحسابات
      if (ctx) redirect(ctx.role === "staff" && EDITION.id === "accounting" ? "/accounting/pos" : EDITION.homePath);
    }
    return <Dashboard />;
  }
  if (EDITION.id === "accounting") return <AccountingLanding />;
  return EDITION.id === "homeware" ? <HomewareLanding /> : <Landing />;
}

export default function Home() {
  return (
    <Suspense fallback={<Loading variant="table" />}>
      <HomeContent />
    </Suspense>
  );
}
