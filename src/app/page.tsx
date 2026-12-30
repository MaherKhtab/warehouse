import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { DESKTOP, EDITION, TERMS } from "@/core/edition";
import { HomewareLanding } from "@/components/marketing/HomewareLanding";
import { AccountingLanding } from "@/components/marketing/AccountingLanding";
import { WarehouseLanding } from "@/components/marketing/WarehouseLanding";
import { hasRole, type MemberRole } from "@/core/roles";
import { getDockData } from "@/core/services/dashboard";
import { listLowStock } from "@/core/services/inventory";
import { getTowerData } from "@/core/services/tower";
import { zonedMinutes } from "@/core/time";
import { requestTime } from "@/server/clock";
import { Stat, StatStrip } from "@/components/ui/kit";
import { listLocations } from "@/core/services/locations";
import { SeedDemoCard } from "@/components/dashboard/SeedDemoCard";

import { LowStockAlert } from "@/components/stock/LowStockAlert";
import { Icon, type IconName } from "@/components/shell/icons";
import { Loading, PageHeader } from "@/components/ui/layout";
import { LiveFlow } from "@/components/flow/LiveFlow";
import { stockFlow, stockStamp } from "@/core/flow/models";
import { getSession, getStoreContext, isPlatformAdmin } from "@/server/auth/session";
import { getUiMode } from "@/server/ui-mode";

const ACTIONS: readonly { href: string; title: string; text: string; icon: IconName; min: MemberRole }[] = [
  { href: "/stock", title: "تسجيل حركة", text: DESKTOP ? "استلام، صرف، نقل، جرد — بالكتابة أو المسح أو الكاميرا." : "استلام، صرف، نقل، جرد — بالمسح أو الكاميرا أو الصوت، ودون اتصال.", icon: "scan", min: "staff" },
  EDITION.id === "homeware"
    ? { href: "/catalog", title: "الأصناف", text: "الأصناف بألوانها وسعاتها ووحداتها، والباركود والسعر لكل نسخة.", icon: "box", min: "staff" }
    : { href: "/catalog", title: "الكتالوج", text: "الأصناف ونسخها بالعبوة والمقاس، والباركود لكل نسخة.", icon: "catalog", min: "staff" },
  { href: "/labels", title: "طباعة الملصقات", text: "EAN-13 وCode 128 وQR وGS1-128، حراري أو A4.", icon: "labels", min: "staff" },
  { href: "/reports", title: "التقارير", text: `مؤشرات ${TERMS.thePlace}، أصناف تحت حد الطلب، وتقرير مطبوع منظم.`, icon: "report", min: "staff" },
];

// الوضع البسيط: المهام اليومية بكلمات يقولها صاحب المخزن نفسه، كل زر يفتح النموذج الصحيح جاهزاً.
const TASKS: readonly { href: string; title: string; text: string; icon: IconName; tone: string }[] = [
  { href: "/stock?kind=receipt#movement-form", title: "وصلتني بضاعة", text: "سجّل ما استلمته من المورد", icon: "box", tone: "bg-gold text-night" },
  { href: "/stock?kind=issue#movement-form", title: "بعت أو صرفت", text: "سجّل ما خرج من المخزن", icon: "truck", tone: "bg-night text-white" },
  { href: "/stock?kind=transfer#movement-form", title: "نقلت بضاعة لمكان آخر", text: "من رف إلى رف أو لمستودع آخر", icon: "arrow", tone: "bg-canvas text-ink-900 ring-1 ring-ink-900/10" },
  { href: "/stock?kind=count#movement-form", title: "عددت المخزون", text: "اكتب ما وجدته، والفرق يُحسب وحده", icon: "tasks", tone: "bg-canvas text-ink-900 ring-1 ring-ink-900/10" },
  { href: "/catalog", title: "أضف صنفاً أو ابحث عنه", text: "اسمه وسعره وباركوده", icon: "catalog", tone: "bg-canvas text-ink-900 ring-1 ring-ink-900/10" },
  { href: "/reports", title: "كم عندي؟ وماذا ينقصني؟", text: "ملخص المخزون وما يحتاج شراء", icon: "report", tone: "bg-canvas text-ink-900 ring-1 ring-ink-900/10" },
];

// «منزلي»: نفس المهام بلغة متجر الأدوات المنزلية.
const HOME_TASKS: readonly (typeof TASKS)[number][] = [
  { href: "/stock?kind=receipt#movement-form", title: "وصلتني بضاعة", text: "سجّل ما استلمته من المورد", icon: "box", tone: "bg-gold text-night" },
  { href: "/stock?kind=issue#movement-form", title: "بعت لزبون", text: "طنجرة، طقم، أو جهاز برقمه", icon: "tag", tone: "bg-night text-white" },
  { href: "/stock?kind=transfer#movement-form", title: "نقلت لصالة العرض أو لفرع", text: "من مخزن الكراتين إلى الرف أو الفرع", icon: "arrow", tone: "bg-canvas text-ink-900 ring-1 ring-ink-900/10" },
  { href: "/stock?kind=count#movement-form", title: "عددت رفاً", text: "اكتب ما وجدته، والفرق يُحسب وحده", icon: "tasks", tone: "bg-canvas text-ink-900 ring-1 ring-ink-900/10" },
  { href: "/catalog", title: "أضف صنفاً أو طقماً", text: "بألوانه وسعاته وباركوده", icon: "catalog", tone: "bg-canvas text-ink-900 ring-1 ring-ink-900/10" },
  { href: "/reports", title: "كم عندي؟ وماذا ينقصني؟", text: "ملخص المتجر وما يحتاج شراء", icon: "report", tone: "bg-canvas text-ink-900 ring-1 ring-ink-900/10" },
];

function TaskCard({ href, title, text, icon, tone }: (typeof TASKS)[number]) {
  return (
    <Link
      href={href}
      className="spot spot-lift group flex items-center gap-4 rounded-2xl bg-paper p-5 shadow-card ring-1 ring-ink-900/5 hover:ring-brand-400/60"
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
      className="group relative flex flex-col gap-3 rounded-2xl bg-paper p-5 shadow-card ring-1 ring-ink-900/5 transition-[transform,box-shadow] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-lift motion-reduce:transition-none motion-reduce:hover:translate-y-0"
    >
      <span className="flex size-10 items-center justify-center rounded-xl bg-night text-brand-300 transition-colors duration-300 group-hover:bg-brand-400 group-hover:text-night">
        <Icon name={icon} />
      </span>
      <span className="font-semibold text-ink-900">{title}</span>
      <span className="text-sm leading-relaxed text-ink-600">{text}</span>
      <Icon
        name="arrow"
        className="absolute end-5 top-6 size-4 text-ink-400 transition-[translate,color] duration-300 group-hover:text-ink-700 rtl:group-hover:-translate-x-1 ltr:rotate-180 ltr:group-hover:translate-x-1 motion-reduce:transition-none"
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
  const [data, lowStock, tower] = await Promise.all([
    getDockData(ctx.db, ctx.tenant.id, 30),
    listLowStock(ctx.db, ctx.tenant.id),
    getTowerData(ctx.db, ctx.tenant.id, 7),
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
      {empty ? <SeedDemoCard db={ctx.db} tenantId={ctx.tenant.id} /> : null}
      {simple && !empty ? (
        <section aria-labelledby="tasks-title" className="space-y-4">
          <h2 id="tasks-title" className="text-xl font-bold text-ink-900">
            ماذا تريد أن تفعل الآن؟
          </h2>
          <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {(EDITION.id === "homeware" ? HOME_TASKS : TASKS).map((t) => (
              <TaskCard key={t.href} {...t} />
            ))}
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
      {/* «التدفّق الحيّ»: من أين دخلت البضاعة وإلى أين خرجت — بأرقام الدفتر */}
      {!empty ? (
        <section aria-label={`تدفّق ${TERMS.yourPlace}`} className="rounded-[var(--radius-4xl)] bg-night p-4 shadow-card sm:p-8">
          <LiveFlow model={stockFlow(data, home)} caption={`تدفّق ${TERMS.yourPlace}: ما دخل وما خرج وما بقي`} stamp={stockStamp(data)} className="mx-auto max-w-[46rem]" />
        </section>
      ) : null}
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
  if (DESKTOP) redirect("/login"); // لا صفحة تسويق على جهاز الزبون
  if (EDITION.id === "accounting") return <AccountingLanding />;
  return EDITION.id === "homeware" ? <HomewareLanding /> : <WarehouseLanding />;
}

export default function Home() {
  return (
    <Suspense fallback={<Loading variant="table" />}>
      <HomeContent />
    </Suspense>
  );
}
