"use client";
// محرر سطور متعددة (فاتورة أو قيد يدوي): كل عمود حقل بالاسم نفسه مكرراً، والخادم يقرأها بـ getAll.
import { useState } from "react";
import { inputClass } from "@/components/ui/styles";

export type LineColumn =
  | { name: string; label: string; kind: "select"; options: readonly { value: string; label: string }[]; placeholder?: string; width?: string }
  | { name: string; label: string; kind: "number" | "text"; placeholder?: string; width?: string };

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
  const template = columns.map((c) => c.width ?? "minmax(0,1fr)").join(" ");

  return (
    <div className="space-y-2">
      <div className="hidden gap-2 px-1 text-xs text-ink-500 sm:grid" style={{ gridTemplateColumns: `${template} 2rem` }}>
        {columns.map((c) => (
          <span key={c.name}>{c.label}</span>
        ))}
        <span />
      </div>
      {ids.map((id) => (
        <div key={id} className="grid gap-2 sm:items-center" style={{ gridTemplateColumns: `${template} 2rem` }}>
          {columns.map((c) =>
            c.kind === "select" ? (
              <select key={c.name} name={c.name} aria-label={c.label} defaultValue={initialValues?.[id]?.[c.name] ?? ""} className={inputClass}>
                <option value="">{c.placeholder ?? "—"}</option>
                {c.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                key={c.name}
                name={c.name}
                aria-label={c.label}
                inputMode={c.kind === "number" ? "decimal" : "text"}
                placeholder={c.placeholder}
                defaultValue={initialValues?.[id]?.[c.name]}
                className={`${inputClass} ltr-value`}
              />
            ),
          )}
          <button
            type="button"
            aria-label="حذف السطر"
            onClick={() => setIds((s) => (s.length > 1 ? s.filter((x) => x !== id) : s))}
            className="rounded-lg px-2 py-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-700"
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
