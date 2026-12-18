"use client";
// تعديل قيم الخانات المخصصة لسجل موجود (صنف، نسخة، موقع). القيم الفارغة تُحذف.
import { useState } from "react";
import { validateCustomValues, type CustomValues, type FormId, type TenantCustomization } from "@/core/customization";
import { customFieldDef } from "@/core/customization";
import { setCustomValuesAction } from "@/server/actions/customization";
import { FieldInput } from "@/components/setup/FieldInput";
import { FormStatus, SubmitButton } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";

export function CustomValuesForm({
  form,
  recordId,
  customization,
  initial,
  revalidate,
}: {
  form: FormId;
  recordId: string;
  customization: TenantCustomization;
  initial: CustomValues | undefined;
  /** مسار الصفحة لإعادة تحميلها بعد الحفظ. */
  revalidate: string;
}) {
  const { state, pending, onSubmit } = useFormAction(setCustomValuesAction);
  const fields = customization.customFields.filter((f) => f.form === form && f.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(Object.entries(initial ?? {}).map(([k, v]) => [k, typeof v === "number" ? String(v) : v])),
  );
  const result = validateCustomValues(form, customization, values);
  const errors = result.ok ? {} : Object.fromEntries(result.issues.map((i) => [i.key, i.message]));
  if (fields.length === 0) return null;
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <input type="hidden" name="form" value={form} />
      <input type="hidden" name="recordId" value={recordId} />
      <input type="hidden" name="revalidate" value={revalidate} />
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => (
          <FieldInput
            key={f.id}
            field={{ ...customFieldDef(f), key: `cf_${f.key}` }}
            value={values[f.key]}
            error={errors[f.key]}
            onChange={(v) =>
              setValues((prev) => {
                const next = { ...prev };
                if (v === undefined || v === "" || v === false) delete next[f.key];
                else next[f.key] = v;
                return next;
              })
            }
          />
        ))}
      </div>
      <input type="hidden" name="custom" value={JSON.stringify(values)} />
      <FormStatus state={state} />
      <SubmitButton pending={pending}>حفظ الخانات</SubmitButton>
    </form>
  );
}
