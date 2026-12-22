"use client";
// شريط التبويب السفلي للجوال: أربعة أزرار كبيرة في متناول الإبهام + «المزيد» يفتح القائمة الكاملة.
// على غرار تطبيقات الهاتف: أهم ما يحتاجه العامل على بعد لمسة واحدة، بنص وأيقونة معاً.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { EDITION } from "@/core/edition";
import { Icon, type IconName } from "./icons";

// «كايروس للمحاسبة»: أهم أربع شاشات لصاحب المحل في متناول الإبهام
const ACC_TABS: readonly { href: string; label: string; icon: IconName }[] = [
  { href: "/accounting", label: "الحسابات", icon: "dashboard" },
  { href: "/accounting/pos", label: "بيع", icon: "cart" },
  { href: "/accounting/vouchers", label: "قبض ودفع", icon: "receipt" },
  { href: "/accounting/parties", label: "الزبائن", icon: "members" },
];

const WMS_TABS: readonly { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "الرئيسية", icon: "dashboard" },
  { href: "/stock", label: "سجّل حركة", icon: "scan" },
  { href: "/catalog", label: "الأصناف", icon: "catalog" },
  { href: "/reports", label: "التقارير", icon: "report" },
];

const TABS = EDITION.id === "accounting" ? ACC_TABS : WMS_TABS;

function active(pathname: string, href: string) {
  if (href === "/" || href === "/accounting") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function BottomTabs() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="التنقل السريع"
      className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-ink-900/5 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg lg:hidden"
    >
      <ul className="mx-auto grid max-w-lg grid-cols-5">
        {TABS.map((t) => {
          const on = active(pathname, t.href);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={`flex flex-col items-center gap-1 px-1 pb-2 pt-2.5 text-[11px] font-medium transition-colors ${on ? "text-brand-600" : "text-ink-500"}`}
              >
                <span
                  className={`flex h-8 w-14 items-center justify-center rounded-full transition-[background-color,transform] duration-200 active:scale-95 motion-reduce:active:scale-100 ${
                    on ? "bg-brand-500/15" : ""
                  }`}
                >
                  <Icon name={t.icon} className="size-[1.35rem]" />
                </span>
                {t.label}
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={() => document.getElementById("mobile-menu-button")?.click()}
            className="flex w-full flex-col items-center gap-1 px-1 pb-2 pt-2.5 text-[11px] font-medium text-ink-500"
          >
            <span className="flex h-8 w-14 items-center justify-center rounded-full">
              <Icon name="menu" className="size-[1.35rem]" />
            </span>
            المزيد
          </button>
        </li>
      </ul>
    </nav>
  );
}
