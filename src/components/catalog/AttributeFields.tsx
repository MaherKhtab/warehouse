"use client";
// حقول الخصائص التخصصية لمستوى (قالب/نسخة) تُرسم من الـ preset.
// تتحقق فورياً بنفس دالة الخادم، وترسل القيم الخام في حقل مخفي (JSON) ليُعاد التحقق على الخادم.
import { useState } from "react";
import { getActiveFields, validateAttributes, type FieldLevel, type SectorPreset } from "@/core/presets";
import { FieldInput } from "@/components/setup/FieldInput";

interface Props {
  preset: SectorPreset;
  level: FieldLevel;
  /** اسم الحقل المخفي في FormData. */
  name?: string;
  /** عرض قيمة JSONB الناتجة (لصفحة التهيئة). */
  showPreview?: boolean;
}

export function AttributeFields({ preset, level, name = "attributes", showPreview = false }: Props) {
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [touched, setTouched] = useState(false);
  const fields = getActiveFields(preset, level);
  const result = validateAttributes(preset, level, values);
  const errors: Record<string, string> = result.ok
    ? {}
    : Object.fromEntries(result.issues.map((i) => [i.key, i.message]));

  if (fields.length === 0) return <input type="hidden" name={name} value="{}" />;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => (
          <FieldInput
            key={f.key}
            field={f}
            value={values[f.key]}
            error={touched ? errors[f.key] : undefined}
            onChange={(v) => {
              setTouched(true);
              setValues((prev) => {
                const next = { ...prev };
                if (v === undefined || v === "" || v === false) delete next[f.key];
                else next[f.key] = v;
                return next;
              });
            }}
          />
        ))}
      </div>
      <input type="hidden" name={name} value={JSON.stringify(values)} />
      {showPreview && (
        <div>
          <p className="mb-1 text-xs font-medium text-ink-500">
            {result.ok ? "✓ صالح — القيمة المخزنة في attributes:" : "يحتاج تصحيحاً قبل الحفظ"}
          </p>
          <pre className="ltr-value overflow-x-auto rounded-lg bg-ink-900 p-3 text-start text-xs text-ink-100">
            {JSON.stringify(result.ok ? result.value : values, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}
