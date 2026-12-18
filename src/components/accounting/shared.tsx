// عناصر مشتركة لصفحات المحاسبة (Server-safe): تبويبات الوحدة حسب المستوى والدور، عرض المبالغ، ورسائل المنع.
import Link from "next/link";
import type { ReactNode } from "react";
import { UI_LEVEL_LABELS, type UiLevel } from "@/core/accounting/types";
import { ROLE_LABELS, type MemberRole } from "@/core/roles";
import { Notice } from "@/components/ui/layout";
import { FeatureLocked } from "@/components/wms/common";
import type { AccountingGate } from "@/server/accounting-page";

const LEVEL_RANK: Readonly<Record<UiLevel, number>> = { basic: 1, standard: 2, advanced: 3 };

const TABS: readonly { href: string; label: string; min: UiLevel; ownerOnly?: boolean }[] = [
  { href: "/accounting", label: "نظرة عامة", min: "basic" },
  { href: "/accounting/invoices", label: "الفواتير", min: "basic" },
  { href: "/accounting/vouchers", label: "القبض والدفع", min: "basic" },
  { href: "/accounting/parties", label: "العملاء والموردون", min: "basic" },
  { href: "/accounting/reports", label: "التقارير", min: "basic" },
  { href: "/accounting/accounts", label: "شجرة الحسابات", min: "standard" },
  { href: "/accounting/journal", label: "القيود والفترات", min: "advanced" },
  { href: "/accounting/settings", label: "الإعدادات", min: "basic", ownerOnly: true },
];

export function AccountingTabs({ level, isOwner, current }: { level: UiLevel; isOwner: boolean; current: string }) {
  const tabs = TABS.filter((t) => LEVEL_RANK[level] >= LEVEL_RANK[t.min] && (!t.ownerOnly || isOwner));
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
              active ? "bg-brand-600 font-semibold text-white" : "text-ink-600 hover:bg-ink-900/5 hover:text-ink-900"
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
    <span className={`ltr-value tabular-nums ${color}`}>
      {formatAmount(value, decimals)}
      {currency ? <span className="ms-1 text-[0.8em] text-ink-500">{currency}</span> : null}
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
