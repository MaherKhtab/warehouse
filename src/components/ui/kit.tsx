// مكونات عرض موحّدة بهوية "المستودع" (Server-safe): شارات، أرقام، جداول، صور رمزية، وبطاقات مؤشرات.
// قاعدة الألوان (DESIGN.md): الكهرماني للعلامة فقط؛ بقية الألوان دلالية (وارد/صادر/جرد/تجميع/خطأ).
import type { ReactNode } from "react";
import { CountUp } from "@/components/motion/CountUp";
import { Icon, type IconName } from "@/components/shell/icons";

export type Tone = "neutral" | "brand" | "emerald" | "rose" | "sky" | "violet" | "amber";

const BADGE_TONES: Record<Tone, string> = {
  neutral: "bg-ink-100 text-ink-700 ring-ink-900/5",
  brand: "bg-brand-400/15 text-brand-600 ring-brand-500/20",
  emerald: "bg-emerald-50 text-emerald-700 ring-emerald-600/15",
  rose: "bg-rose-50 text-rose-700 ring-rose-600/15",
  sky: "bg-sky-50 text-sky-700 ring-sky-600/15",
  violet: "bg-violet-50 text-violet-700 ring-violet-600/15",
  amber: "bg-amber-50 text-amber-800 ring-amber-600/20",
};

export function Badge({ tone = "neutral", children, dot = false }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${BADGE_TONES[tone]}`}>
      {dot ? <span className="size-1.5 rounded-full bg-current opacity-70" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

/** رمز صنف/موقع بخط ثابت العرض واتجاه LTR. */
export function Code({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return (
    <span
      className={`ltr-value inline-block rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium ${
        muted ? "text-ink-500" : "bg-ink-100 text-ink-800"
      }`}
    >
      {children}
    </span>
  );
}

const qtyFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

/** كمية بلا أصفار زائدة (120.0000 ← 120) بأرقام جدولية. signed يضيف +/−. */
export function formatQty(value: string | number, signed = false): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  const s = qtyFmt.format(Math.abs(n));
  if (!signed) return n < 0 ? `−${s}` : s;
  return n > 0 ? `+${s}` : n < 0 ? `−${s}` : s;
}

export function Qty({ value, signed = false, className = "" }: { value: string | number; signed?: boolean; className?: string }) {
  return <span className={`ltr-value tabular-nums ${className}`}>{formatQty(value, signed)}</span>;
}

/** صورة رمزية بالحرف الأول، بلون ثابت مشتق من النص (بلا عشوائية). */
export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  const palette = ["bg-ink-900 text-brand-300", "bg-brand-400 text-ink-950", "bg-emerald-600 text-white", "bg-sky-700 text-white", "bg-violet-700 text-white"];
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const sizes = { sm: "size-7 text-xs", md: "size-9 text-sm", lg: "size-12 text-lg" } as const;
  return (
    <span aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-xl font-semibold ${sizes[size]} ${palette[h % palette.length]}`}>
      {name.trim().slice(0, 1) || "؟"}
    </span>
  );
}

/** بطاقة مؤشر واحد. */
export function Stat({
  label,
  value,
  hint,
  icon,
  tone = "neutral",
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: IconName;
  tone?: Tone;
}) {
  const iconTone: Record<Tone, string> = {
    neutral: "bg-brand-500/10 text-brand-600",
    brand: "bg-brand-400 text-ink-950",
    emerald: "bg-emerald-600 text-white",
    rose: "bg-rose-600 text-white",
    sky: "bg-sky-600 text-white",
    violet: "bg-violet-600 text-white",
    amber: "bg-amber-500 text-ink-950",
  };
  return (
    <div className="spot spot-lift flex items-start gap-3 rounded-[1.5rem] bg-white p-4 shadow-card ring-1 ring-ink-900/[0.04]">
      {icon ? (
        <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${iconTone[tone]}`}>
          <Icon name={icon} className="size-[1.1rem]" />
        </span>
      ) : null}
      <div className="min-w-0">
        <p className="truncate text-xs text-ink-500">{label}</p>
        <p className="ltr-value mt-0.5 text-xl font-bold tabular-nums text-ink-900">
          {typeof value === "number" ? <CountUp value={value}>{value}</CountUp> : value}
        </p>
        {hint ? <p className="mt-0.5 truncate text-[11px] text-ink-500">{hint}</p> : null}
      </div>
    </div>
  );
}

export function StatStrip({ children, label }: { children: ReactNode; label: string }) {
  return (
    <section aria-label={label} className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
      {children}
    </section>
  );
}

// ── الجداول: أصناف موحّدة (غلاف تمرير أفقي، رأس هادئ، صفوف تتلون عند المرور) ──
export const table = {
  // relative: عناصر sr-only (absolute) داخل الجدول تُقص مع الحاوية بدل أن توسّع الصفحة
  wrap: "relative -mx-5 overflow-x-auto",
  table: "w-full text-sm",
  head: "border-y border-ink-900/5 bg-ink-50/80 text-xs text-ink-500",
  th: "whitespace-nowrap px-5 py-2.5 text-start font-medium first:ps-5 last:pe-5",
  row: "border-b border-ink-900/5 transition-colors duration-150 last:border-0 hover:bg-brand-400/[0.04]",
  td: "px-5 py-2.5 align-middle",
} as const;

export function DataTable({ head, children, label }: { head: readonly ReactNode[]; children: ReactNode; label?: string }) {
  return (
    <div className={table.wrap}>
      <table className={table.table} aria-label={label}>
        <thead className={table.head}>
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className={table.th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
