"use client";
// محرر سطور متعددة (القيد اليدوي): كل عمود حقل بالاسم نفسه مكرراً، والخادم يقرأها بـ getAll.
// يتكيّف مع عرض مكانه لا عرض الشاشة: جدول حين يتسع، وبطاقة لكل سطر حين يضيق (الجوال أو عمود جانبي).
import { useState, type CSSProperties } from "react";
import { Picker, type PickOption } from "@/components/ui/Picker";
import { inputClass } from "@/components/ui/styles";

export type LineColumn =
  /** قائمة طويلة يُبحث فيها بالكتابة أو الصوت. */
  | { name: string; label: string; kind: "pick"; options: readonly PickOption[]; placeholder?: string; width?: string }
  | { name: string; label: string; kind: "select"; options: readonly { value: string; label: string }[]; placeholder?: string; width?: string }
  | { name: string; label: string; kind: "number" | "text"; placeholder?: string; width?: string };

// أصناف كاملة (لا تُركَّب ديناميكياً) ليراها Tailwind. few: حتى 4 أعمدة، many: أكثر.
const LAYOUT = {
  few: {
    head: "@lg:grid",
    row: "@lg:grid-cols-(--cols) @lg:items-center @lg:bg-transparent @lg:p-0 @lg:ring-0",
    cell: "@lg:order-none @lg:col-auto",
    label: "@lg:hidden",
  },
  many: {
    head: "@3xl:grid",
    row: "@3xl:grid-cols-(--cols) @3xl:items-center @3xl:bg-transparent @3xl:p-0 @3xl:ring-0",
    cell: "@3xl:order-none @3xl:col-auto",
    label: "@3xl:hidden",
  },
} as const;

export function LineEditor({
  columns,
  initialRows = 2,
  addLabel = "سطر آخر",
  initialValues,
}: {
  columns: readonly LineColumn[];
  initialRows?: number;
  addLabel?: string;
  /** قيم ابتدائية لكل سطر (للتعديل): مفتاحها اسم العمود. */
  initialValues?: readonly Readonly<Record<string, string>>[];
}) {
  const start = initialValues?.length ? initialValues.length : initialRows;
  const [ids, setIds] = useState(() => Array.from({ length: start }, (_, i) => i));
  const [next, setNext] = useState(start);
  const cols = { "--cols": `${columns.map((c) => c.width ?? "minmax(0,1fr)").join(" ")} 2rem` } as CSSProperties;
  const ui = columns.length > 4 ? LAYOUT.many : LAYOUT.few;

  return (
    <div className="@container space-y-2">
      <div className={`hidden grid-cols-(--cols) gap-2 px-1 text-xs text-ink-500 ${ui.head}`} style={cols}>
        {columns.map((c) => (
          <span key={c.name}>{c.label}</span>
        ))}
        <span />
      </div>
      {ids.map((id) => (
        <div key={id} className={`grid grid-cols-6 items-end gap-2 rounded-xl bg-canvas/50 p-3 ring-1 ring-ink-900/5 ${ui.row}`} style={cols}>
          {columns.map((c, i) => (
            <label key={c.name} className={`block min-w-0 ${i === 0 ? "order-1 col-span-5" : "order-3 col-span-3 @sm:col-span-2"} ${ui.cell}`}>
              <span aria-hidden="true" className={`mb-1 block text-xs text-ink-500 ${ui.label}`}>
                {c.label}
              </span>
              {c.kind === "pick" ? (
                <Picker name={c.name} options={c.options} label={c.label} placeholder={c.placeholder} defaultValue={initialValues?.[id]?.[c.name] ?? ""} />
              ) : c.kind === "select" ? (
                <select name={c.name} aria-label={c.label} defaultValue={initialValues?.[id]?.[c.name] ?? ""} className={inputClass}>
                  <option value="">{c.placeholder ?? "—"}</option>
                  {c.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  name={c.name}
                  aria-label={c.label}
                  inputMode={c.kind === "number" ? "decimal" : "text"}
                  placeholder={c.placeholder}
                  defaultValue={initialValues?.[id]?.[c.name]}
                  className={`${inputClass} ltr-value`}
                />
              )}
            </label>
          ))}
          <button
            type="button"
            aria-label="حذف السطر"
            onClick={() => setIds((s) => (s.length > 1 ? s.filter((x) => x !== id) : s))}
            className={`order-2 rounded-lg px-2 py-2 text-ink-400 hover:bg-rose-50 hover:text-rose-700 ${ui.cell}`}
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => {
          setIds((s) => [...s, next]);
          setNext((n) => n + 1);
        }}
        className="rounded-xl px-3 py-1.5 text-sm text-brand-700 hover:bg-brand-500/10"
      >
        + {addLabel}
      </button>
    </div>
  );
}
