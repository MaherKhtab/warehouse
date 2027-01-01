"use client";
// أقسام القطع في شاشة البيع: أزرار الأقسام، وخانات القسم المختار للصنف الجديد. كلها اختيارية ولا توقف البيع.
import { useState } from "react";
import { isShown } from "@/core/field-rules";
import { PART_FIELDS, PART_SECTIONS, SECTION_KEY, type PartSection } from "@/core/parts-sections";
import { PartIcon } from "@/components/alhadi/PartIcon";
import { Field } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";

const chip = (on: boolean) => `inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm ring-1 ring-ink-900/10 transition-colors ${on ? "bg-gold font-semibold text-night" : "text-ink-700"}`;

export function SectionChips({ value, onChange, all = true, label = "قسم القطع" }: { value: PartSection | null; onChange: (v: PartSection | null) => void; all?: boolean; label?: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {all ? <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} className={chip(value === null)}>الكل</button> : null}
      {PART_SECTIONS.map((s) => (
        <button key={s} type="button" aria-pressed={value === s} onClick={() => onChange(value === s ? null : s)} className={chip(value === s)}><PartIcon section={s} className="size-4.5" />{s}</button>
      ))}
    </div>
  );
}

export function PartFields() {
  const [values, setValues] = useState<Record<string, string>>({});
  const section = (values[SECTION_KEY] as PartSection | undefined) ?? null;
  const all = Object.fromEntries(Object.entries(values).map(([k, v]) => [`cf:${k}`, v]));
  return (
    <div className="space-y-3">
      <Field label="رقم القطعة (اختياري)"><input name="partNumber" maxLength={40} autoComplete="off" className={`${inputClass} ltr-value`} /></Field>
      <div className="space-y-2">
        <p className="text-sm font-medium text-ink-700">القسم (اختياري)</p>
        <SectionChips label="قسم الصنف الجديد" all={false} value={section} onChange={(s) => setValues(s ? { [SECTION_KEY]: s } : {})} />
        <input type="hidden" name={`part.${SECTION_KEY}`} value={section ?? ""} />
      </div>
      {section ? (
        <div className="grid grid-cols-2 gap-3">
          {PART_FIELDS.filter((f) => f.key !== SECTION_KEY && isShown(f.rules, all)).map((f) => {
            const props = { name: `part.${f.key}`, value: values[f.key] ?? "", className: inputClass, onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [f.key]: e.target.value })) };
            return (
              <Field key={f.key} label={f.label}>
                {f.type === "select" ? (
                  <select {...props}><option value="">—</option>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
                ) : (
                  <input {...props} maxLength={200} autoComplete="off" inputMode={f.type === "integer" ? "numeric" : undefined} />
                )}
              </Field>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/** ما كُتب في خانات القطعة، من النموذج نفسه. */
export function partOf(fd: FormData): { partNumber?: string; custom?: Record<string, string> } {
  const custom = Object.fromEntries([...fd].flatMap(([k, v]) => (k.startsWith("part.") && typeof v === "string" && v.trim() ? [[k.slice(5), v.trim()]] : [])));
  return { partNumber: String(fd.get("partNumber") ?? "").trim() || undefined, custom: Object.keys(custom).length ? custom : undefined };
}
