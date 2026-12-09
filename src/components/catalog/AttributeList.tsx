// عرض قيم attributes بأسماء الحقول العربية من الـ preset.
import type { AttributeValue, Attributes, FieldDef, SectorPreset } from "@/core/presets";

function format(field: FieldDef | undefined, value: AttributeValue): string {
  if (typeof value === "boolean") return value ? "نعم" : "لا";
  if (typeof value === "object") return `${value.length} × ${value.width} × ${value.height}${field?.unit ? ` ${field.unit}` : ""}`;
  const label = field?.options?.find((o) => o.value === value)?.label ?? String(value);
  return field?.unit && typeof value === "number" ? `${label} ${field.unit}` : label;
}

export function AttributeList({ preset, attributes, level }: { preset: SectorPreset; attributes: Attributes; level: FieldDef["level"] }) {
  const entries = Object.entries(attributes);
  if (entries.length === 0) return <span className="text-ink-400">—</span>;
  return (
    <span className="flex flex-wrap gap-1.5">
      {entries.map(([key, value]) => {
        const field = preset.fields.find((f) => f.level === level && f.key === key);
        return (
          <span key={key} className="rounded-full bg-ink-100 px-2 py-0.5 text-xs">
            <span className="text-ink-500">{field?.label ?? key}:</span> {format(field, value)}
          </span>
        );
      })}
    </span>
  );
}
