"use client";
// التنقل الجانبي (سطح مكتب) والدرج (جوال).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { EDITION } from "@/core/edition";
import { Icon, type IconName } from "./icons";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /** عنوان المجموعة؛ يُعرض فوق أول عنصر فيها. */
  section?: string;
  /** شارة عدد بجانب العنصر (مثل عدد الأصناف). */
  badge?: string;
}

/** light: اللوحة العائمة (المستودع والمحاسبة). dark: الشريط بطول الشاشة (منزلي). */
export type NavTone = "light" | "dark";

function isActive(pathname: string, href: string): boolean {
  if (href.includes("#")) return false; // روابط لقسم داخل صفحة (مثل تعديل الأسعار) لا تُبرز كصفحة نشطة
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function NavList({ items, onNavigate, tone = "light" }: { items: readonly NavItem[]; onNavigate?: () => void; tone?: NavTone }) {
  const dark = tone === "dark";
  const pathname = usePathname();
  // الأدقّ يفوز: في /accounting/pos يُضاء «نقطة البيع» لا «لوحة الحسابات» (/accounting)
  const activeIndex = items.reduce(
    (best, i, k) => (isActive(pathname, i.href) && (best < 0 || i.href.length > items[best]!.href.length) ? k : best),
    -1,
  );

  return (
    <ul className="space-y-0.5">
      {items.map((item, i) => {
        const active = i === activeIndex;
        const heading = item.section && item.section !== items[i - 1]?.section ? item.section : null;
        return (
          <li key={item.href}>
            {heading ? <p className={`px-3 pb-1.5 pt-4 text-xs font-semibold ${dark ? "text-white/35" : "text-ink-400"}`}>{heading}</p> : null}
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={`group relative z-10 flex items-center gap-3 rounded-2xl px-3 py-2.5 text-[0.9rem] transition-colors duration-200 ${
                active
                  ? dark
                    ? "bg-white/[0.09] font-semibold text-white ring-1 ring-white/10"
                    : "bg-night font-semibold text-white"
                  : dark
                    ? "text-white/70 hover:bg-white/[0.06] hover:text-white"
                    : "text-ink-600 hover:bg-ink-900/[0.04] hover:text-ink-900"
              }`}
            >
              <Icon
                name={item.icon}
                className={`nav-icon size-5 shrink-0 transition-[color,transform] duration-200 ${
                  active ? "text-brand-300" : dark ? "text-white/45 group-hover:text-brand-300" : "text-ink-400 group-hover:text-brand-600"
                }`}
              />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.badge ? (
                <span
                  className={`ltr-value rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    dark ? (active ? "bg-white/15 text-white" : "bg-white/[0.07] text-white/60") : active ? "bg-white/20 text-white" : "bg-ink-900/[0.05] text-ink-500"
                  }`}
                >
                  {item.badge}
                </span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function SideNav({ items, tone = "light" }: { items: readonly NavItem[]; tone?: NavTone }) {
  return (
    <nav aria-label="التنقل الرئيسي">
      <NavList items={items} tone={tone} />
    </nav>
  );
}

const noopSubscribe = () => () => {};

/**
 * درج الجوال: ينزلق من بداية السطر (اليمين في RTL)، يغلق بـ Escape أو بالخلفية أو عند التنقل.
 * يُرسم في document.body (portal): الشريط العلوي يستخدم backdrop-filter، وهذا يجعله "الحاوية"
 * لأي عنصر position: fixed بداخله فيُحبس الدرج في ارتفاع الشريط.
 */
export function MobileNav({ items, footer }: { items: readonly NavItem[]; footer?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const pathname = usePathname();
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) {
      // إعادة التركيز لزر القائمة بعد الإغلاق (لا عند أول تحميل)
      if (wasOpen.current) menuRef.current?.focus();
      wasOpen.current = false;
      return;
    }
    wasOpen.current = true;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        ref={menuRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-controls="mobile-nav"
        id="mobile-menu-button"
        className="flex size-10 items-center justify-center rounded-xl text-ink-700 hover:bg-ink-900/5"
      >
        <Icon name="menu" />
        <span className="sr-only">القائمة</span>
      </button>
      {mounted
        ? createPortal(
            <>
      <div
        className={`no-print fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] transition-opacity duration-300 motion-reduce:transition-none ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />
      {/* حاوية قص ثابتة: الدرج المغلق (المزاح خارج الشاشة) لا يضيف تمريراً أفقياً للصفحة */}
      <div className="no-print pointer-events-none fixed inset-0 z-50 overflow-hidden">
      <div
        id="mobile-nav"
        role="dialog"
        aria-modal="true"
        aria-label="القائمة"
        className={`pointer-events-auto absolute inset-y-0 start-0 flex w-72 max-w-[85vw] flex-col bg-paper px-4 py-5 shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
          open ? "translate-x-0" : "ltr:-translate-x-full rtl:translate-x-full"
        }`}
        inert={!open}
      >
        <div className="mb-6 flex items-center justify-between">
          <span className="text-base font-bold text-ink-900">{EDITION.name}</span>
          <button
            ref={closeRef}
            type="button"
            onClick={() => setOpen(false)}
            className="flex size-10 items-center justify-center rounded-xl text-ink-500 hover:bg-ink-900/5 hover:text-ink-900"
          >
            <Icon name="close" />
            <span className="sr-only">إغلاق القائمة</span>
          </button>
        </div>
        <nav aria-label="التنقل الرئيسي" className="flex-1 overflow-y-auto">
          <NavList items={items} onNavigate={() => setOpen(false)} />
        </nav>
        {footer}
      </div>
      </div>
            </>,
            document.body,
          )
        : null}
    </div>
  );
}
