// أصناف تنسيق مشتركة — وحدة بلا "use client" حتى تُستورد في مكونات الخادم والعميل معاً.
// (ثابت مُصدَّر من وحدة "use client" يصل لمكونات الخادم كمرجع عميل لا كنص.)
export const inputClass =
  "w-full rounded-xl border border-ink-900/10 bg-white px-3 py-2 text-sm text-ink-900 shadow-[inset_0_1px_0_rgb(15_23_42/0.02)] transition-[border-color,box-shadow] duration-150 placeholder:text-ink-400 hover:border-ink-900/20 focus:border-brand-500 focus:shadow-[0_0_0_3px_rgb(var(--brand-ring-rgb)/0.25)] focus:outline-none disabled:bg-canvas";

export const primaryButtonClass =
  "btn-fx inline-flex items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-[0_1px_0_rgb(255_255_255/0.12)_inset,0_8px_18px_-8px_rgb(var(--brand-shadow-rgb)/0.7)] transition-[background-color,transform] duration-150 hover:bg-brand-500 active:scale-[0.98] disabled:opacity-60 motion-reduce:active:scale-100";

// ── الأزرار الموحّدة (انظر .claude/skills/warehouse-polish-states) ──
const BUTTON_BASE =
  "btn-fx inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-[background-color,box-shadow,color,transform] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-400/50";

export const buttonSize = {
  xs: "rounded-lg px-2.5 py-1 text-xs",
  sm: "rounded-xl px-3 py-1.5 text-sm",
  md: "rounded-xl px-4 py-2.5 text-sm",
} as const;

export const button = {
  /** الإجراء الأساسي في النموذج. */
  primary: `${BUTTON_BASE} bg-brand-600 font-semibold text-white shadow-[0_8px_18px_-8px_rgb(var(--brand-shadow-rgb)/0.7)] hover:bg-brand-500`,
  /** إجراء واحد بارز في الشاشة كلها (كهرماني). */
  brand: `${BUTTON_BASE} bg-brand-400 font-semibold text-ink-950 shadow-glow hover:bg-brand-300`,
  /** إجراءات مساندة. */
  secondary: `${BUTTON_BASE} bg-white text-ink-800 shadow-card ring-1 ring-ink-900/10 hover:ring-ink-900/25`,
  /** داخل البطاقات والقوائم. */
  ghost: `${BUTTON_BASE} text-ink-600 hover:bg-ink-900/5 hover:text-ink-900`,
  /** عكس/إزالة — دائماً مع تأكيد. */
  danger: `${BUTTON_BASE} text-rose-700 ring-1 ring-rose-600/20 hover:bg-rose-50`,
} as const;

export function btn(variant: keyof typeof button, size: keyof typeof buttonSize = "md"): string {
  return `${button[variant]} ${buttonSize[size]}`;
}
