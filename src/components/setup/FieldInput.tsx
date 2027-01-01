"use client";
import type { FieldDef } from "@/core/presets";
import { inputClass } from "@/components/ui/styles";

interface Props {
  field: FieldDef;
  value: unknown;
  error?: string;
  onChange: (value: unknown) => void;
}

type DimensionDraft = Partial<Record<"length" | "width" | "height", string>>;

/** حقل إدخال واحد يُرسم من تعريف الحقل في الـ preset. */
export function FieldInput({ field, value, error, onChange }: Props) {
  const id = `field-${field.level}-${field.key}`;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-ink-700">
        {field.label}
        {field.unit ? <span className="ms-1 text-xs text-ink-400">({field.unit})</span> : null}
        {field.required ? <span className="ms-1 text-rose-600">*</span> : null}
      </label>
      <Control id={id} field={field} value={value} onChange={onChange} />
      {error ? <p className="text-xs text-rose-600">{error}</p> : null}
    </div>
  );
}

function Control({ id, field, value, onChange }: Omit<Props, "error"> & { id: string }) {
  switch (field.type) {
    case "boolean":
      return (
        <input id={id} type="checkbox" className="size-4" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
      );
    case "enum":
      return (
        <select id={id} className={inputClass} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          {field.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case "dimensions": {
      const dims = (typeof value === "object" && value !== null ? value : {}) as DimensionDraft;
      const axes = [
        ["length", "الطول"],
        ["width", "العرض"],
        ["height", "الارتفاع"],
      ] as const;
      return (
        <div id={id} className="grid grid-cols-3 gap-2">
          {axes.map(([axis, label]) => (
            <input
              key={axis}
              aria-label={label}
              placeholder={label}
              inputMode="decimal"
              className={`${inputClass} ltr-value`}
              value={dims[axis] ?? ""}
              onChange={(e) => {
                const next = { ...dims, [axis]: e.target.value };
                onChange(Object.values(next).every((v) => !v) ? undefined : next);
              }}
            />
          ))}
        </div>
      );
    }
    default:
      return (
        <input
          id={id}
          type={field.type === "date" ? "date" : "text"}
          // رقم قطعة مثل 61100-KGA يُقرأ كما كُتب، والعربي يبقى من اليمين
          dir={field.type === "text" && typeof value === "string" && /^[\x20-\x7e]+$/.test(value) ? "ltr" : undefined}
          inputMode={field.type === "number" ? "decimal" : field.type === "integer" ? "numeric" : undefined}
          className={`${inputClass} ${field.type === "text" ? "" : "ltr-value"}`}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}
