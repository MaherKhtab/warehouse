// الانتقال بين الأقسام الثلاثة حين تعمل على خدمة واحدة (scripts/sections.mjs). في المواقع المنفصلة لا يظهر.
// <a> عادي عمداً: كل قسم تطبيق مستقل، فالانتقال تحميل كامل يختار الموزّع نسخته.
import { COMBINED, EDITION, type EditionId } from "@/core/edition";

export const SECTIONS: readonly { id: EditionId; href: string; label: string }[] = [
  { id: "warehouse", href: "/almustawda", label: "المستودع" },
  { id: "homeware", href: "/manzili", label: "منزلي" },
  { id: "accounting", href: "/kairos-accounting", label: "المحاسبة" },
];

export function SectionSwitch({ className = "" }: { className?: string }) {
  if (!COMBINED) return null;
  return (
    <nav aria-label="أقسام كايروس" className={`flex gap-1 text-sm ${className}`}>
      {SECTIONS.map((s) => (
        <a
          key={s.id}
          href={s.href}
          aria-current={s.id === EDITION.id ? "true" : undefined}
          className={`rounded-lg px-3 py-1.5 transition-colors ${s.id === EDITION.id ? "bg-ink-900/10 font-semibold text-ink-900" : "text-ink-600 hover:bg-ink-900/5 hover:text-ink-900"}`}
        >
          {s.label}
        </a>
      ))}
    </nav>
  );
}
