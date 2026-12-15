"use client";
import { TERMS } from "@/core/edition";
import { createLocationAction } from "@/server/actions/locations";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";

export interface ParentOption {
  id: string;
  path: string;
  name: string;
}

const KINDS = [
  { value: "warehouse", label: TERMS.siteKind },
  { value: "zone", label: "منطقة" },
  { value: "shelf", label: "رف" },
  { value: "bin", label: "خانة" },
] as const;

export function LocationForm({ parents }: { parents: readonly ParentOption[] }) {
  const { state, pending, onSubmit } = useFormAction(createLocationAction);
  return (
    <form onSubmit={onSubmit} className="space-y-4" key={state.status === "ok" ? state.at : "form"}>
      <Field label="الموقع الأب" hint="فارغ = موقع جذري">
        <select name="parentId" className={inputClass} defaultValue="">
          <option value="">— بدون —</option>
          {parents.map((p) => (
            <option key={p.id} value={p.id}>
              {p.path} — {p.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="الرمز">
          <input name="code" required className={`${inputClass} ltr-value`} placeholder="A-01" />
        </Field>
        <Field label="النوع">
          <select name="kind" className={inputClass} defaultValue="shelf">
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="الاسم">
        <input name="name" required className={inputClass} />
      </Field>
      <FormStatus state={state} />
      <SubmitButton pending={pending}>إضافة الموقع</SubmitButton>
    </form>
  );
}
