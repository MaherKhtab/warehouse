// عناصر عرض مشتركة (Server-safe) بهوية "المستودع".
import { TERMS } from "@/core/edition";
import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/shell/icons";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  icon,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  eyebrow?: string;
  icon?: IconName;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 items-start gap-4">
        {icon ? (
          <span className="ph-tile hidden size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-600 text-white shadow-[0_10px_24px_-10px_rgb(var(--brand-shadow-rgb)/0.8)] sm:flex">
            <Icon name={icon} className="size-6" />
          </span>
        ) : null}
        <div className="min-w-0 space-y-1.5">
          {eyebrow ? <p className="text-xs font-medium tracking-wide text-brand-600">{eyebrow}</p> : null}
          <h1 className="ph-title text-2xl font-bold text-ink-900 sm:text-[1.75rem]">{title}</h1>
          {description ? <p className="max-w-3xl text-sm leading-relaxed text-ink-600">{description}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function Card({
  title,
  description,
  icon,
  action,
  children,
  className = "",
  id,
}: {
  title?: string;
  description?: ReactNode;
  icon?: IconName;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`spot scroll-mt-20 space-y-4 rounded-[1.5rem] bg-white p-5 shadow-card ring-1 ring-ink-900/[0.04] ${className}`}>
      {title ? (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            {icon ? (
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-brand-500/10 text-brand-600">
                <Icon name={icon} className="size-4" />
              </span>
            ) : null}
            <div className="min-w-0">
              <h2 className="text-[0.95rem] font-semibold text-ink-900">{title}</h2>
              {description ? <p className="mt-0.5 text-xs leading-relaxed text-ink-500">{description}</p> : null}
            </div>
          </div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function NoStoreNotice() {
  return (
    <div className="rounded-2xl border border-dashed border-ink-300 bg-white p-8 text-center">
      <p className="text-ink-600">لا يوجد {TERMS.place} نشط.</p>
      <Link href="/stores" className="mt-3 inline-block text-sm font-medium text-ink-900 underline">
        أنشئ {TERMS.placeAcc} أو اختر واحداً
      </Link>
    </div>
  );
}

export function EmptyState({ children, icon }: { children: ReactNode; icon?: IconName }) {
  return (
    <div className="empty-state flex flex-col items-center gap-3 rounded-xl border border-dashed border-ink-300/70 p-7 text-center text-sm text-ink-600">
      {icon ? (
        <span className="empty-icon relative flex size-12 items-center justify-center rounded-2xl bg-ink-950 text-brand-300 shadow-lift">
          {/* هالة ثابتة حول الأيقونة (لا حركة دائمة) */}
          <span aria-hidden="true" className="absolute -inset-2 rounded-[1.25rem] ring-1 ring-brand-400/25" />
          <span aria-hidden="true" className="absolute -inset-4 rounded-[1.6rem] ring-1 ring-brand-400/10" />
          <Icon name={icon} className="relative size-5" />
        </span>
      ) : null}
      <div className="max-w-md leading-relaxed">{children}</div>
    </div>
  );
}

// ── تنبيهات داخل الصفحة: نبرة دلالية + أيقونة + نص بشري ──
const NOTICE: Record<"info" | "success" | "warning" | "danger", { box: string; mark: string; glyph: string }> = {
  info: { box: "bg-sky-50 text-sky-900 ring-sky-600/15", mark: "bg-sky-500", glyph: "i" },
  success: { box: "bg-emerald-50 text-emerald-900 ring-emerald-600/15", mark: "bg-emerald-500", glyph: "✓" },
  warning: { box: "bg-amber-50 text-amber-900 ring-amber-600/20", mark: "bg-amber-500", glyph: "!" },
  danger: { box: "bg-rose-50 text-rose-900 ring-rose-600/15", mark: "bg-rose-500", glyph: "!" },
};

export function Notice({
  tone = "info",
  title,
  children,
  action,
}: {
  tone?: keyof typeof NOTICE;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  const t = NOTICE[tone];
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={`flex items-start gap-3 rounded-xl px-3.5 py-3 text-sm ring-1 ${t.box}`}>
      <span aria-hidden="true" className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white ${t.mark}`}>
        {t.glyph}
      </span>
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div className={title ? "mt-0.5 opacity-90" : ""}>{children}</div>
      </div>
      {action}
    </div>
  );
}

// ── هياكل التحميل: بنفس شكل الصفحة حتى لا يقفز التخطيط عند وصول البيانات ──
function Bone({ className = "" }: { className?: string }) {
  return <div className={`skeleton rounded-xl ${className}`} />;
}

function CardBones({ rows = 6, className = "" }: { rows?: number; className?: string }) {
  return (
    <div className={`space-y-4 rounded-2xl bg-white p-5 shadow-card ring-1 ring-ink-900/5 ${className}`}>
      <div className="flex items-center gap-3">
        <Bone className="size-8 rounded-lg" />
        <div className="flex-1 space-y-2">
          <Bone className="h-3.5 w-40" />
          <Bone className="h-2.5 w-64 max-w-full" />
        </div>
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: rows }, (_, i) => (
          <Bone key={i} className="h-9" />
        ))}
      </div>
    </div>
  );
}

/**
 * variant: split (محتوى + نموذج جانبي)، stock (مؤشرات + split)، table (بطاقة جدول)، list (بطاقتان)، stats (مؤشرات + جدول)،
 * lines (أسطر قصيرة داخل بطاقة).
 */
export function Loading({ variant = "split" }: { variant?: "split" | "stock" | "table" | "list" | "stats" | "lines" }) {
  if (variant === "lines") {
    return (
      <div className="space-y-4" aria-busy="true">
        <span className="sr-only">جارٍ التحميل...</span>
        <Bone className="h-10" />
        <Bone className="h-10" />
        <Bone className="h-10 w-24" />
      </div>
    );
  }
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <span className="sr-only">جارٍ التحميل...</span>
      {variant === "stats" || variant === "stock" ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-card ring-1 ring-ink-900/5">
              <Bone className="size-9" />
              <div className="flex-1 space-y-2">
                <Bone className="h-2.5 w-20" />
                <Bone className="h-4 w-14" />
              </div>
            </div>
          ))}
        </div>
      ) : null}
      {variant === "split" || variant === "stock" ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
          <CardBones rows={8} />
          <CardBones rows={5} />
        </div>
      ) : variant === "list" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <CardBones rows={3} />
          <CardBones rows={3} />
        </div>
      ) : (
        <CardBones rows={8} />
      )}
    </div>
  );
}
