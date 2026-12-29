// عناصر مشتركة لصفحات المحاسبة (Server-safe): تبويبات الوحدة حسب المستوى والدور، عرض المبالغ، ورسائل المنع.
import Link from "next/link";
import type { ReactNode } from "react";
import { currencyShort } from "@/core/accounting/currency";
import { UI_LEVEL_LABELS, type UiLevel } from "@/core/accounting/types";
import { PLAIN } from "@/core/edition";
import { ROLE_LABELS, type MemberRole } from "@/core/roles";
import { Notice } from "@/components/ui/layout";
import { FeatureLocked } from "@/components/wms/common";
import type { AccountingGate } from "@/server/accounting-page";

const LEVEL_RANK: Readonly<Record<UiLevel, number>> = { basic: 1, standard: 2, advanced: 3 };

const TABS: readonly { href: string; label: string; min: UiLevel; ownerOnly?: boolean }[] = [
  { href: "/accounting", label: "نظرة عامة", min: "basic" },
  { href: "/accounting/pos", label: "نقطة البيع", min: "basic" },
  { href: "/accounting/invoices", label: "الفواتير", min: "basic" },
  { href: "/accounting/quotes", label: "عروض الأسعار", min: "basic" },
  { href: "/accounting/vouchers", label: "القبض والدفع", min: "basic" },
  { href: "/accounting/treasury", label: "الصناديق والعملات", min: "basic" },
  { href: "/accounting/cheques", label: "الشيكات", min: "basic" },
  { href: "/accounting/installments", label: "الأقساط", min: "basic" },
  { href: "/accounting/parties", label: "العملاء والموردون", min: "basic" },
  { href: "/accounting/reports", label: "التقارير", min: "basic" },
  { href: "/accounting/accounts", label: "شجرة الحسابات", min: "standard" },
  { href: "/accounting/journal", label: "القيود والإقفال", min: "advanced" },
  { href: "/accounting/settings", label: "الإعدادات", min: "basic", ownerOnly: true },
];

export function AccountingTabs({ level, isOwner, current }: { level: UiLevel; isOwner: boolean; current: string }) {
  // القائمة الجانبية تحمل الباقي: لا شريط يكررها. يبقى للمحاسب ما ليس فيها
  const tabs = TABS.filter((t) => !PLAIN || t.min !== "basic").filter((t) => LEVEL_RANK[level] >= LEVEL_RANK[t.min] && (!t.ownerOnly || isOwner));
  if (!tabs.length) return null;
  return (
    <nav aria-label="أقسام المحاسبة" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
      {tabs.map((t) => {
        const active = t.href === current;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap rounded-xl px-3 py-1.5 text-sm transition-colors ${
              active ? "bg-gold font-semibold text-night" : "text-ink-600 hover:bg-ink-900/5 hover:text-ink-900"
            }`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** مبلغ بخانات العملة وفواصل الآلاف (الأرقام لاتينية معزولة LTR داخل النص العربي). */
export function formatAmount(value: string | number, decimals = 2): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return String(value);
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
}

export function Amount({ value, decimals = 2, currency, tone }: { value: string | number; decimals?: number; currency?: string; tone?: "auto" }) {
  const n = Number(value);
  const color = tone === "auto" ? (n < 0 ? "text-rose-700" : n > 0 ? "text-ink-900" : "text-ink-400") : "";
  return (
    <span className={`whitespace-nowrap tabular-nums ${color}`}>
      <span className="ltr-value">{formatAmount(value, decimals)}</span>
      {currency ? <bdi className="ms-1 text-[0.8em] text-ink-500">{currencyShort(currency)}</bdi> : null}
    </span>
  );
}

/** رصيد طرف بلغة بسيطة: «له» أو «عليه» بدل مدين ودائن. */
export function PartyBalance({ value, decimals = 2, currency }: { value: string; decimals?: number; currency?: string }) {
  const n = Number(value);
  if (n === 0) return <span className="text-ink-400">مسدَّد</span>;
  return (
    <span className={n > 0 ? "text-ink-900" : "text-sky-800"}>
      <Amount value={Math.abs(n)} decimals={decimals} currency={currency} /> <span className="text-xs text-ink-500">{n > 0 ? "عليه" : "له"}</span>
    </span>
  );
}

/** رسالة المنع حين لا تُفتح الصفحة. */
export function GateNotice({ gate }: { gate: Extract<AccountingGate, { ok: false }> }): ReactNode {
  if (gate.reason === "feature") return <FeatureLocked feature="accounting" />;
  if (gate.reason === "role") {
    return (
      <Notice tone="warning" title="المحاسبة للإدارة">
        هذه الصفحة تحتاج دور «{ROLE_LABELS[gate.need as MemberRole]}» أو أعلى.
      </Notice>
    );
  }
  return (
    <Notice tone="info" title="غير متاحة في المستوى الحالي">
      هذه الأداة في المستوى «{UI_LEVEL_LABELS[gate.need as UiLevel]}». يغيّر المالك مستوى المحاسبة من صفحة الإعدادات.
    </Notice>
  );
}

export function Dir({ children }: { children: ReactNode }) {
  return <span className="ltr-value">{children}</span>;
}

/** زر واتساب: يفتح محادثة الرقم برسالة جاهزة يراجعها المرسل. بلا رقم: يختار جهة الاتصال. */
export function WhatsAppLink({ href, label = "واتساب", size = "sm" }: { href: string; label?: string; size?: "xs" | "sm" }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-1.5 rounded-xl bg-[#25D366]/10 font-medium text-[#7be8a6] ring-1 ring-[#25D366]/30 transition-colors hover:bg-[#25D366]/20 ${
        size === "xs" ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm"
      }`}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className={size === "xs" ? "size-3.5" : "size-4"} fill="currentColor">
        <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.5l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
      </svg>
      {label}
    </a>
  );
}

/** شارة حالة بلون ثابت لكل نوع. */
export function StatusPill({ tone, children }: { tone: "emerald" | "amber" | "rose" | "sky" | "neutral" | "brand"; children: ReactNode }) {
  const tones = {
    emerald: "bg-emerald-50 text-emerald-800 ring-emerald-600/20",
    amber: "bg-amber-50 text-amber-800 ring-amber-600/20",
    rose: "bg-rose-50 text-rose-800 ring-rose-600/20",
    sky: "bg-sky-50 text-sky-800 ring-sky-600/20",
    brand: "bg-brand-500/10 text-brand-700 ring-brand-600/20",
    neutral: "bg-ink-900/5 text-ink-700 ring-ink-900/10",
  } as const;
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${tones[tone]}`}>{children}</span>;
}
