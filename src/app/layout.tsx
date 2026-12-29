import { SITE_URL } from "@/server/site-url";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PLAIN, DESKTOP, EDITION, TERMS } from "@/core/edition";
import { countActiveVariants } from "@/core/services/catalog-board";
import { ROLE_LABELS, hasRole, type MemberRole } from "@/core/services/memberships";
import { SyncIndicator } from "@/components/offline/SyncIndicator";
import { ServiceWorkerRegistrar } from "@/components/offline/ServiceWorkerRegistrar";
import { SoundToggle } from "@/components/ui/SoundToggle";
import { VoiceAssistant } from "@/components/voice/VoiceAssistant";
import { MobileNav, SideNav, type NavItem } from "@/components/shell/Navigation";
import { BrandMark, Icon, type IconName } from "@/components/shell/icons";
import { signOutAction } from "@/server/actions/auth";
import { setUiModeAction } from "@/server/actions/ui-mode";
import { getUiMode } from "@/server/ui-mode";
import { getFeatures, getSession, getStoreContext, getTrialLock, isPlatformAdmin } from "@/server/auth/session";
import type { FeatureId } from "@/core/features";
import { displayArabic, displayLatin, plexArabic, plexLatin } from "./fonts";
import { MotionRuntime } from "@/components/motion/MotionRuntime";
import { SectionKeeper } from "@/components/shell/SectionKeeper";
import { NumericInputs } from "@/components/ui/NumericInputs";
import { SectionSwitch } from "@/components/shell/SectionSwitch";
import { BottomTabs } from "@/components/shell/BottomTabs";
import { TrialBanner } from "@/components/shell/TrialBanner";
import { TrialGate } from "@/components/shell/TrialGate";
import { LicenseBoundary } from "@/components/license/LicenseBoundary";
import "./globals.css";

// وصف المشاركة: يظهر في معاينة الرابط على واتساب وتيليجرام وتويتر (صورة الغلاف + الشعار + العنوان).
// APP_URL = العنوان العام للموقع (روابط الصور في المعاينة يجب أن تكون مطلقة).
// كل ما فيها من الإصدار الجاري (editions.ts): لكل موقع اسمه وصورته وأيقونته.
const SHARE_TITLE = EDITION.shareTitle;
const SHARE_DESCRIPTION = EDITION.shareDescription;

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL || SITE_URL || "http://localhost:3100"),
  title: { default: EDITION.fullName, template: `%s · ${EDITION.name}` },
  description: SHARE_DESCRIPTION,
  applicationName: EDITION.name,
  icons: { icon: [{ url: EDITION.icons.svg, type: "image/svg+xml" }], apple: EDITION.icons.apple },
  // تثبيت التطبيق على iOS (بيان التطبيق نفسه في app/manifest.ts)
  appleWebApp: { capable: true, title: EDITION.name, statusBarStyle: "default" },
  openGraph: {
    type: "website",
    locale: "ar_SA",
    siteName: EDITION.name,
    title: SHARE_TITLE,
    description: SHARE_DESCRIPTION,
    url: "/",
    images: [{ url: EDITION.ogImage, width: 1200, height: 630, alt: EDITION.ogAlt }],
  },
  twitter: { card: "summary_large_image", title: SHARE_TITLE, description: SHARE_DESCRIPTION, images: [EDITION.ogImage] },
};

export const viewport = { themeColor: EDITION.themeColor };

// التنقل مجمّع حسب دورة المستودع؛ كل صفحة ميزة تختفي إن قُفلت ميزتها لهذا المتجر.
const NAV: readonly { href: string; label: string; icon: IconName; min: MemberRole; section: string; feature?: FeatureId }[] = [
  { section: "الرئيسية", href: "/", label: "لوحة التحكم", icon: "dashboard", min: "staff" },
  { section: "الرئيسية", href: "/tower", label: "برج المراقبة", icon: "tower", min: "staff", feature: "control_tower" },
  { section: "الرئيسية", href: "/floor", label: "التشغيل الميداني", icon: "scan", min: "staff", feature: "floor_mode" },
  { section: "الرئيسية", href: "/tasks", label: "المهام والإنتاجية", icon: "tasks", min: "staff", feature: "labor" },
  { section: "الوارد", href: "/yard", label: "الأرصفة والشاحنات", icon: "truck", min: "staff", feature: "dock" },
  { section: "الوارد", href: "/inbound", label: "الاستلام والتسكين", icon: "box", min: "staff", feature: "inbound" },
  { section: "الوارد", href: "/returns", label: "المرتجعات", icon: "history", min: "staff", feature: "returns" },
  { section: "المخزون", href: "/stock", label: "المخزون والحركات", icon: "stock", min: "staff" },
  { section: "المخزون", href: "/locations", label: "المواقع", icon: "locations", min: "staff" },
  { section: "المخزون", href: "/controls", label: "الحجر والسعة", icon: "shield", min: "staff", feature: "quarantine" },
  { section: "المخزون", href: "/reservations", label: "الحجوزات والمتاح", icon: "tag", min: "staff", feature: "reservations" },
  { section: "المخزون", href: "/transfers", label: "التحويلات", icon: "arrow", min: "staff", feature: "transfers" },
  { section: "المخزون", href: "/counts", label: "الجرد الدوري", icon: "history", min: "staff", feature: "cycle_counts" },
  { section: "المخزون", href: "/lpn", label: "الطبليات ووحدات القياس", icon: "pallet", min: "staff", feature: "lpn" },
  { section: "الصادر", href: "/waves", label: "الموجات والدفعات", icon: "waves", min: "staff", feature: "waves" },
  { section: "الصادر", href: "/picking", label: "التجهيز", icon: "scan", min: "staff", feature: "picking" },
  { section: "الصادر", href: "/packing", label: "محطة التغليف", icon: "package", min: "staff", feature: "packing" },
  { section: "الصادر", href: "/shipping", label: "الشحن والنقل", icon: "truck", min: "staff", feature: "shipping" },
  { section: "الأصناف", href: "/catalog", label: "الكتالوج", icon: "catalog", min: "staff" },
  { section: "الأصناف", href: "/catalog/pricing", label: "سعر الصرف والأسعار", icon: "percent", min: "manager" },
  { section: "الأصناف", href: "/labels", label: "الملصقات", icon: "labels", min: "staff", feature: "labels" },
  { section: "التحليل", href: "/reports", label: "التقارير", icon: "report", min: "staff" },
  { section: "التحليل", href: "/slotting", label: "تحسين المواقع", icon: "locations", min: "manager", feature: "slotting" },
  { section: "التحليل", href: "/audit", label: "سجل التدقيق", icon: "history", min: "manager", feature: "audit_log" },
  { section: "التكامل", href: "/integrations", label: "API والتكامل", icon: "plug", min: "manager", feature: "api" },
  { section: "التكامل", href: "/billing", label: "فوترة 3PL", icon: "receipt", min: "manager", feature: "billing" },
  { section: "المالية", href: "/accounting", label: "المحاسبة", icon: "receipt", min: "manager", feature: "accounting" },
  { section: "المالية", href: "/accounting/pos", label: "نقطة البيع", icon: "cart", min: "staff", feature: "accounting" },
  { section: "الإدارة", href: "/settings/members", label: "الفريق", icon: "members", min: "staff" },
  { section: "الإدارة", href: "/settings/license", label: "الاشتراك والترخيص", icon: "shield", min: "staff" },
];

/** الشاشات التي تُخزن مسبقاً للعمل دون اتصال حتى لو لم تُفتح بعد (إن كانت ضمن تنقل المستخدم). */
const OFFLINE_ESSENTIALS = ["/floor", "/stock", "/"] as const;

// الوضع البسيط: ست صفحات بكلمات يومية لمن لم يستخدم نظام مستودعات من قبل. كل ما سواها في «الوضع الكامل».
const SIMPLE_NAV: readonly { href: string; label: string; icon: IconName; min: MemberRole; section: string; feature?: FeatureId }[] = [
  { section: "الرئيسية", href: "/", label: "ماذا أفعل الآن؟", icon: "dashboard", min: "staff" },
  { section: "العمل اليومي", href: "/stock", label: "سجّل دخول أو خروج بضاعة", icon: "scan", min: "staff" },
  { section: "العمل اليومي", href: "/catalog", label: "الأصناف", icon: "catalog", min: "staff" },
  { section: "العمل اليومي", href: "/catalog/pricing", label: "سعر الصرف والأسعار", icon: "percent", min: "manager" },
  { section: "العمل اليومي", href: "/locations", label: "أماكن التخزين", icon: "locations", min: "staff" },
  { section: "العمل اليومي", href: "/labels", label: "طباعة ملصقات", icon: "labels", min: "staff", feature: "labels" },
  { section: "المتابعة", href: "/accounting", label: "المحاسبة", icon: "receipt", min: "manager", feature: "accounting" },
  { section: "المتابعة", href: "/accounting/pos", label: "نقطة البيع", icon: "cart", min: "staff", feature: "accounting" },
  { section: "المتابعة", href: "/reports", label: "التقارير", icon: "report", min: "staff" },
  { section: "المتابعة", href: "/settings/members", label: "الفريق", icon: "members", min: "staff" },
  { section: "المتابعة", href: "/settings/license", label: "الاشتراك", icon: "shield", min: "staff" },
];

type NavDef = { href: string; label: string; icon: IconName; min: MemberRole; section: string; feature?: FeatureId; count?: boolean };

// «منزلي»: تنقل متجر الأدوات المنزلية — الرئيسية / المخزون / الإدارة (كما في التصميم المعتمد).
const HOME_NAV: readonly NavDef[] = [
  { section: "الرئيسية", href: "/", label: "لوحة التحكم", icon: "home", min: "staff" },
  { section: "الرئيسية", href: "/stock", label: "البيع والاستلام", icon: "cart", min: "staff" },
  { section: "المخزون", href: "/catalog", label: "الأصناف", icon: "box", min: "staff", count: true },
  { section: "المخزون", href: "/labels", label: "الباركود والملصقات", icon: "barcode", min: "staff", feature: "labels" },
  { section: "المخزون", href: "/catalog#prices", label: "تعديل الأسعار", icon: "percent", min: "manager" },
  { section: "المخزون", href: "/catalog/pricing", label: "سعر الصرف والأسعار", icon: "percent", min: "manager" },
  { section: "المخزون", href: "/counts", label: "الجرد", icon: "clipboard", min: "staff", feature: "cycle_counts" },
  { section: "المخزون", href: "/locations", label: "صالة العرض والمخازن", icon: "locations", min: "staff" },
  { section: "المخزون", href: "/transfers", label: "التحويل بين الفروع", icon: "truck", min: "staff", feature: "transfers" },
  { section: "المخزون", href: "/reservations", label: "حجوزات الزبائن", icon: "tag", min: "staff", feature: "reservations" },
  { section: "المخزون", href: "/returns", label: "المرتجعات", icon: "history", min: "staff", feature: "returns" },
  { section: "المخزون", href: "/controls", label: "الفحص والكسر", icon: "shield", min: "staff", feature: "quarantine" },
  { section: "الإدارة", href: "/accounting", label: "المحاسبة", icon: "receipt", min: "manager", feature: "accounting" },
  { section: "الإدارة", href: "/accounting/pos", label: "نقطة البيع", icon: "cart", min: "staff", feature: "accounting" },
  { section: "الإدارة", href: "/reports", label: "التقارير", icon: "report", min: "staff" },
  { section: "الإدارة", href: "/audit", label: "سجل التدقيق", icon: "history", min: "manager", feature: "audit_log" },
  { section: "الإدارة", href: "/settings/members", label: "الفريق", icon: "members", min: "staff" },
  { section: "الإدارة", href: "/settings/license", label: "الاشتراك والترخيص", icon: "shield", min: "staff" },
];

const HOME_SIMPLE_NAV: readonly NavDef[] = [
  { section: "الرئيسية", href: "/", label: "ماذا أفعل الآن؟", icon: "home", min: "staff" },
  { section: "العمل اليومي", href: "/stock", label: "سجّل بيعاً أو استلاماً", icon: "cart", min: "staff" },
  { section: "العمل اليومي", href: "/catalog", label: "الأصناف", icon: "box", min: "staff", count: true },
  { section: "العمل اليومي", href: "/catalog/pricing", label: "سعر الصرف والأسعار", icon: "percent", min: "manager" },
  { section: "العمل اليومي", href: "/labels", label: "طباعة ملصقات", icon: "barcode", min: "staff", feature: "labels" },
  { section: "العمل اليومي", href: "/counts", label: "الجرد", icon: "clipboard", min: "staff", feature: "cycle_counts" },
  { section: "المتابعة", href: "/accounting", label: "المحاسبة", icon: "receipt", min: "manager", feature: "accounting" },
  { section: "المتابعة", href: "/accounting/pos", label: "نقطة البيع", icon: "cart", min: "staff", feature: "accounting" },
  { section: "المتابعة", href: "/reports", label: "التقارير", icon: "report", min: "staff" },
  { section: "المتابعة", href: "/settings/members", label: "الفريق", icon: "members", min: "staff" },
  { section: "المتابعة", href: "/settings/license", label: "الاشتراك", icon: "shield", min: "staff" },
];

const HOME = EDITION.id === "homeware";
const ACC = EDITION.id === "accounting";

// «كايروس للمحاسبة»: قائمة واحدة قصيرة بلغة صاحب المحل — البيع والمال أولاً، والمخزون بقدر ما تحتاجه الفاتورة.
// ما يُفتح كل يوم أولاً، والنادر آخراً.
const ACC_NAV: readonly NavDef[] = [
  { section: "كل يوم", href: "/accounting", label: "الرئيسية", icon: "dashboard", min: "manager", feature: "accounting" },
  { section: "كل يوم", href: "/accounting/pos", label: "بيع", icon: "cart", min: "staff", feature: "accounting" },
  { section: "كل يوم", href: "/accounting/vouchers", label: "قبض ودفع", icon: "receipt", min: "manager", feature: "accounting" },
  { section: "كل يوم", href: "/accounting/parties", label: "الزبائن والموردون", icon: "members", min: "manager", feature: "accounting" },
  { section: "كل يوم", href: "/accounting/invoices", label: "الفواتير", icon: "receipt", min: "manager", feature: "accounting" },
  { section: "البضاعة", href: "/catalog", label: "الأصناف", icon: "catalog", min: "staff" },
  { section: "البضاعة", href: "/catalog/pricing", label: "سعر الدولار والأسعار", icon: "percent", min: "manager" },
  { section: "البضاعة", href: "/stock", label: "المخزون", icon: "stock", min: "staff" },
  { section: "المال", href: "/accounting/reports", label: "الأرباح", icon: "report", min: "manager", feature: "accounting" },
  { section: "المال", href: "/accounting/treasury", label: "الصناديق", icon: "percent", min: "manager", feature: "accounting" },
  { section: "المال", href: "/accounting/installments", label: "الأقساط", icon: "history", min: "manager", feature: "accounting" },
  { section: "المال", href: "/accounting/cheques", label: "الشيكات", icon: "clipboard", min: "manager", feature: "accounting" },
  { section: "المال", href: "/accounting/quotes", label: "عروض الأسعار", icon: "tag", min: "manager", feature: "accounting" },
  // على جهاز الزبون الحسابات تُفتح من كايروس وحدها: لا فريق يُدار هنا
  ...(DESKTOP ? [] : [{ section: "الإعدادات", href: "/settings/members", label: "الفريق", icon: "members", min: "staff" } as const]),
  { section: "الإعدادات", href: "/settings/license", label: DESKTOP ? "النسخ الاحتياطي" : "الاشتراك", icon: "shield", min: "staff" },
  { section: "الإعدادات", href: "/accounting/settings", label: "الإعدادات", icon: "setup", min: "owner", feature: "accounting" },
];

// صفحات المحاسبة الداخلية في بحث المساعد (حين تظهر «المحاسبة» في التنقل)
const ACCOUNTING_PAGES: readonly { href: string; label: string }[] = [
  { href: "/accounting/invoices", label: "الفواتير — بيع وشراء ومرتجعات" },
  { href: "/accounting/quotes", label: "عروض الأسعار" },
  { href: "/accounting/vouchers", label: "سند قبض أو صرف" },
  { href: "/accounting/treasury", label: "الصناديق والعملات والصرافة" },
  { href: "/accounting/cheques", label: "الشيكات" },
  { href: "/accounting/installments", label: "الأقساط والمتأخرات" },
  { href: "/accounting/parties", label: "العملاء والموردون وكشوف الحساب" },
  { href: "/accounting/reports", label: "التقارير المالية — الأرباح والميزانية" },
];
const countFmt = new Intl.NumberFormat("en-US");

/** عناصر التنقل حسب الجلسة الموثّقة والدور في المتجر النشط وميزاته. */
async function navItems(): Promise<NavItem[] | null> {
  const session = await getSession();
  if (!session) return null;
  const admin = await isPlatformAdmin();
  const adminItem: NavItem[] = admin
    ? [
        { href: "/admin", label: "إدارة المنصة", icon: "setup", section: "المنصة" },
        { href: "/admin/customers", label: "العملاء", icon: "members", section: "المنصة" },
      ]
    : [];
  if (await getTrialLock()) return adminItem; // انتهت التجربة: لا تنقل للعميل
  const ctx = await getStoreContext();
  if (!ctx) return admin ? adminItem : [{ href: "/stores", label: TERMS.myPlaces, icon: "stores" }];
  const features = await getFeatures();
  const simple = (await getUiMode()) === "simple";
  const source: readonly NavDef[] = ACC ? ACC_NAV : HOME ? (simple ? HOME_SIMPLE_NAV : HOME_NAV) : simple ? SIMPLE_NAV : NAV;
  const itemCount = HOME ? await countActiveVariants(ctx.db, ctx.tenant.id) : 0;
  return [
    ...source.filter((n) => hasRole(ctx.role, n.min) && (!n.feature || features.has(n.feature))).map(({ href, label, icon, section, count }) => ({
      href,
      label,
      icon,
      section,
      ...(count && itemCount ? { badge: countFmt.format(itemCount) } : {}),
    })),
    ...adminItem,
  ];
}

/** مفتاح الوضع: البسيط يعرض الأساسيات فقط، والكامل كل أدوات المستودعات الاحترافية. */
async function ModeSwitch({ dark = false }: { dark?: boolean }) {
  if (PLAIN) return null; // قائمة واحدة قصيرة: لا وضعان
  const mode = await getUiMode();
  const next = mode === "simple" ? "full" : "simple";
  return (
    <form action={setUiModeAction} className="px-1">
      <input type="hidden" name="mode" value={next} />
      <button
        className={`group flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-start text-xs transition-colors ${
          dark ? "text-white/60 ring-1 ring-white/10 hover:bg-white/[0.05]" : "text-ink-600 ring-1 ring-ink-900/[0.06] hover:bg-ink-900/[0.03]"
        }`}
        aria-label={mode === "simple" ? "الانتقال إلى الوضع الكامل: كل الأدوات المتقدمة" : "العودة إلى الوضع البسيط"}
      >
        <span className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${mode === "simple" ? "bg-brand-500" : dark ? "bg-white/20" : "bg-ink-200"}`} aria-hidden="true">
          <span className={`absolute top-0.5 size-3 rounded-full bg-white shadow ${mode === "simple" ? "start-0.5" : "start-3.5"}`} />
        </span>
        <span className="min-w-0">
          <span className={`block font-medium ${dark ? "text-white" : "text-ink-900"}`}>{mode === "simple" ? "الوضع البسيط" : "الوضع الكامل"}</span>
          <span className={`block truncate text-[11px] ${dark ? "text-white/45" : "text-ink-500"}`}>{mode === "simple" ? "اضغط لعرض كل الأدوات" : "اضغط للعودة للأساسيات فقط"}</span>
        </span>
      </button>
    </form>
  );
}

function StoreCard({ name, role }: { name: string; role: string }) {
  if (DESKTOP) return <p className="truncate px-3 py-2 text-sm font-semibold text-ink-900">{name}</p>; // محل واحد على الجهاز
  return (
    <Link
      href="/stores"
      className="group flex items-center gap-3 rounded-2xl bg-canvas p-3 transition-colors duration-200 hover:bg-brand-500/[0.08]"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gold text-night">
        <Icon name="stores" className="size-5" />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-ink-900">{name}</span>
        <span className="block text-xs text-ink-500">{role} · تبديل {TERMS.thePlace}</span>
      </span>
    </Link>
  );
}

/** «منزلي»: بطاقة المستخدم أسفل الشريط الكحلي — أحرف اسمه بالذهبي، ودوره، واسم المتجر للتبديل. */
function OwnerCard({ user, role, store }: { user: string; role: MemberRole; store: string }) {
  const initials = user.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("·");
  const roleLabel = role === "owner" ? "صاحب المحل" : ROLE_LABELS[role];
  return (
    <Link href="/stores" className="flex items-center gap-3 rounded-2xl p-2.5 transition-colors hover:bg-white/[0.06]">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-400 text-sm font-bold text-night">{initials}</span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-white">{user}</span>
        <span className="block truncate text-xs text-white/50">
          {roleLabel} · {store}
        </span>
      </span>
    </Link>
  );
}

async function HomeSidebar({ items }: { items: NavItem[] }) {
  const [ctx, session] = await Promise.all([getTrialLock().then((lock) => (lock ? null : getStoreContext())), getSession()]);
  return (
    // شريط كحلي ليلي بطول الشاشة: العلامة في الأعلى، الأقسام، ثم بطاقة صاحب المحل
    <aside className="no-print sticky top-0 hidden h-screen w-[17rem] shrink-0 lg:flex">
      <div className="flex w-full flex-col border-e border-white/5 bg-night px-3 py-5 text-white">
        <Link href="/" className="flex items-center gap-3 px-2 pb-5">
          <BrandMark className="size-10" />
          <span>
            <span className="block text-base font-bold">{EDITION.name}</span>
            <span className="block text-xs text-white/50">{EDITION.tagline}</span>
          </span>
        </Link>
        <div className="-mx-3 border-t border-white/[0.06]" />
        <div className="mt-2 flex-1 overflow-y-auto">
          <SideNav items={items} tone="dark" />
        </div>
        {ctx && session ? (
          <div className="space-y-2 border-t border-white/[0.06] pt-3">
            <ModeSwitch dark />
            <OwnerCard user={session.user.name} role={ctx.role} store={ctx.tenant.name} />
          </div>
        ) : null}
      </div>
    </aside>
  );
}

async function Sidebar() {
  const items = await navItems();
  if (!items) return null;
  if (HOME) return <HomeSidebar items={items} />;
  const ctx = (await getTrialLock()) ? null : await getStoreContext();
  return (
    // شريط جانبي عائم: لوحة بحواف مستديرة تطفو فوق الخلفية
    <aside className="no-print sticky top-0 hidden h-screen w-[17.5rem] shrink-0 p-3 lg:flex">
      <div className="flex w-full flex-col rounded-4xl bg-paper px-3.5 py-5 shadow-card ring-1 ring-ink-900/[0.04]">
      <Link href="/" className="flex items-center gap-3 px-2">
        <BrandMark className="size-10" />
        <span>
          <span className="block text-base font-bold text-ink-900">{EDITION.name}</span>
          <span className="block text-xs text-ink-500">{EDITION.tagline}</span>
        </span>
      </Link>
      <div className="mt-6 flex-1 overflow-y-auto">
        <SideNav items={items} />
      </div>
      {ctx ? (
        <div className="space-y-2">
          <ModeSwitch />
          <StoreCard name={ctx.tenant.name} role={ROLE_LABELS[ctx.role]} />
        </div>
      ) : null}
      </div>
    </aside>
  );
}

/** شريط التبويب السفلي للجوال — لمستخدم داخل مستودع فقط. */
async function MobileTabs() {
  const ctx = (await getTrialLock()) ? null : await getStoreContext();
  return ctx ? <BottomTabs /> : null;
}

async function TopBar() {
  const session = await getSession();
  if (!session) {
    return (
      <header className="no-print sticky top-0 z-30 border-b border-ink-900/5 bg-canvas/80 backdrop-blur">
        {/* بلا جلسة: يمسح الـ SW أي صفحات مخزنة لمستخدم سابق */}
        <ServiceWorkerRegistrar scope={null} warm={[]} />
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <BrandMark className="size-8" />
            <span className="text-base font-semibold">{EDITION.name}</span>
          </Link>
          {DESKTOP ? null : <>
          <nav aria-label="أقسام الصفحة" className="ms-6 hidden items-center gap-1 text-sm md:flex">
            <Link href="/#features" className="rounded-xl px-3 py-2 text-ink-600 transition-colors hover:bg-ink-900/5 hover:text-ink-900">
              الميزات
            </Link>
            <Link href="/#how" className="rounded-xl px-3 py-2 text-ink-600 transition-colors hover:bg-ink-900/5 hover:text-ink-900">
              كيف يعمل
            </Link>
            <Link href="/templates" className="rounded-xl px-3 py-2 text-ink-600 transition-colors hover:bg-ink-900/5 hover:text-ink-900">
              حسب مهنتك
            </Link>
          </nav>
          <span className="ms-auto flex items-center gap-2 text-sm">
            <Link href="/login" className="rounded-xl px-3 py-2 text-ink-700 hover:bg-ink-900/5">
              تسجيل الدخول
            </Link>
            <Link href="/signup" className="rounded-xl bg-gold px-4 py-2 font-semibold text-night hover:bg-gold-soft">
              اطلب تجربتك
            </Link>
          </span>
          </>}
        </div>
        <SectionSwitch className="mx-auto max-w-6xl px-4 pb-2.5 sm:px-6" />
      </header>
    );
  }
  const [store, items, lock, admin, features] = await Promise.all([getStoreContext(), navItems(), getTrialLock(), isPlatformAdmin(), getFeatures()]);
  const ctx = lock ? null : store;
  const initials = session.user.name.trim().slice(0, 1);
  // نطاق التخزين دون اتصال: تغيّر المستخدم أو المتجر يمسح الصفحات المخزنة على الجهاز
  const offlineScope = `${session.user.id}:${ctx?.tenant.id ?? ""}`;
  const offlineWarm = ctx ? OFFLINE_ESSENTIALS.filter((href) => items?.some((i) => i.href === href)) : [];
  return (
    <header className="no-print sticky top-0 z-30 border-b border-ink-900/5 bg-canvas/80 backdrop-blur">
      <ServiceWorkerRegistrar scope={offlineScope} warm={offlineWarm} />
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-3 sm:gap-3 sm:px-6">
        {items ? (
          <MobileNav
            items={items}
            footer={
              ctx ? (
                <div className="space-y-2">
                  <ModeSwitch />
                  <StoreCard name={ctx.tenant.name} role={ROLE_LABELS[ctx.role]} />
                </div>
              ) : null
            }
          />
        ) : null}
        <Link href="/" aria-label={`${EDITION.name} — الصفحة الرئيسية`} className="flex items-center gap-2 lg:hidden">
          <BrandMark className="size-8" />
        </Link>
        <div className="ms-auto flex min-w-0 items-center gap-1.5 sm:gap-3">
          {ctx ? <SyncIndicator userId={session.user.id} tenantId={ctx.tenant.id} /> : null}
          {ctx && items && features.has("voice") ? (
            <VoiceAssistant
              storeId={ctx.tenant.id}
              pages={[
                ...items.map((i) => ({ href: i.href, label: i.label })),
                ...(items.some((i) => i.href === "/accounting") ? ACCOUNTING_PAGES : []),
              ]}
            />
          ) : null}
          <SoundToggle />
          {DESKTOP ? null : admin && !ctx ? (
            <Link
              href="/admin"
              className="hidden rounded-full bg-gold px-3 py-1.5 text-xs font-semibold text-night hover:bg-gold-soft sm:inline-block"
            >
              مدير المنصة
            </Link>
          ) : (
            <Link
              href="/stores"
              className="hidden max-w-[14rem] truncate rounded-full bg-paper px-3 py-1.5 text-xs text-ink-700 shadow-card ring-1 ring-ink-900/5 hover:ring-ink-900/15 sm:inline-block"
            >
              {ctx ? `${ctx.tenant.name} · ${ROLE_LABELS[ctx.role]}` : `اختر ${TERMS.placeAcc}`}
            </Link>
          )}
          <span className="flex items-center gap-2 max-sm:hidden">
            <span
              className="flex size-8 items-center justify-center rounded-full bg-brand-500/15 text-xs font-bold text-brand-600"
              aria-hidden="true"
            >
              {initials}
            </span>
            <span className="hidden text-sm text-ink-700 md:inline">{session.user.name}</span>
          </span>
          <form action={signOutAction}>
            <button className="flex items-center gap-1.5 rounded-xl px-2 py-2 text-xs text-ink-600 transition-colors hover:bg-rose-50 hover:text-rose-700">
              <Icon name="logout" className="size-4" />
              <span className="max-sm:sr-only">خروج</span>
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar" dir="rtl" data-edition={EDITION.id} className={`${plexLatin.variable} ${plexArabic.variable} ${displayLatin.variable} ${displayArabic.variable} h-full antialiased`}>
      <body className="min-h-full">
        {/* هاتف على شبكة المحل يفتح http، حيث لا يعطي المتصفح randomUUID (مفاتيح منع التكرار تحتاجه) */}
        {DESKTOP ? <script dangerouslySetInnerHTML={{ __html: "crypto.randomUUID||(crypto.randomUUID=function(){var b=crypto.getRandomValues(new Uint8Array(16));b[6]=b[6]&15|64;b[8]=b[8]&63|128;var h=Array.from(b,function(x){return(x+256).toString(16).slice(1)}).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20)})" }} /> : null}
        {/* usePathname داخل Suspense حتى لا يمنع التصيير المسبق للمسارات الديناميكية */}
        <Suspense fallback={null}>
          <MotionRuntime />
        </Suspense>
        <SectionKeeper />
        <NumericInputs />
        <div className="app-frame flex min-h-screen">
          <Suspense fallback={null}>
            <Sidebar />
          </Suspense>
          <div className="app-column flex min-w-0 flex-1 flex-col">
            <Suspense fallback={<div className="h-16 border-b border-ink-900/5" />}>
              <TopBar />
            </Suspense>
            <Suspense fallback={null}>
              <TrialBanner />
            </Suspense>
            <main className="page-enter mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-8 sm:px-6 lg:pb-10">
              <Suspense fallback={null}>
                <LicenseBoundary>
                  <TrialGate>{children}</TrialGate>
                </LicenseBoundary>
              </Suspense>
            </main>
            <Suspense fallback={null}>
              <MobileTabs />
            </Suspense>
          </div>
        </div>
      </body>
    </html>
  );
}
