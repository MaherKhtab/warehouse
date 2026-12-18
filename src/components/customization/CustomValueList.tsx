// عرض قيم الخانات المخصصة لسجل بتسمياتها في هذا المتجر (مكوّن خادم).
import { formatCustomValue, type CustomFieldDef, type CustomValues, type FormId } from "@/core/customization";

export function CustomValueList({
  form,
  fields,
  values,
  className = "bg-ink-100",
}: {
  form: FormId;
  fields: readonly CustomFieldDef[];
  values: CustomValues | undefined;
  className?: string;
}) {
  const shown = fields.filter((f) => f.form === form && f.active && values?.[f.key] !== undefined);
  if (shown.length === 0) return <span className="text-ink-400">—</span>;
  return (
    <span className="flex flex-wrap gap-1.5">
      {shown.map((f) => (
        <span key={f.id} className={`rounded-full px-2 py-0.5 text-xs ${className}`}>
          <span className="opacity-70">{f.label}:</span> {formatCustomValue(f, values![f.key]!)}
        </span>
      ))}
    </span>
  );
}
