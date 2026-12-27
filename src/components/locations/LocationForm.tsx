"use client";
import { TERMS } from "@/core/edition";
import { createLocationAction } from "@/server/actions/locations";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";
import { useMemo } from "react";
import { Picker } from "@/components/ui/Picker";
import { useFormAction } from "@/components/ui/use-form-action";
import { EMPTY_CUSTOMIZATION, type TenantCustomization } from "@/core/customization";
import { CustomizedFields, fieldLabel, type CoreRenderers } from "@/components/customization/CustomizedFields";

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

export function LocationForm({
  parents,
  customization = EMPTY_CUSTOMIZATION,
}: {
  parents: readonly ParentOption[];
  customization?: TenantCustomization;
}) {
  const { state, pending, onSubmit } = useFormAction(createLocationAction);
  const options = useMemo(() => parents.map((p) => ({ value: p.id, label: p.name, hint: p.path, codes: [p.path] })), [parents]);
  const core: CoreRenderers = {
    parent_id: (f) => (
      <Field label={fieldLabel(f)} hint={f.required ? undefined : "اتركه فارغاً لموقع مستقل"}>
        <Picker name="parentId" required={f.required} empty="بلا موقع أعلى" options={options} native={12} label={fieldLabel(f)} />
      </Field>
    ),
    code: (f) => (
      <Field label={fieldLabel(f)}>
        <input name="code" required className={`${inputClass} ltr-value`} placeholder="A-01" />
      </Field>
    ),
    kind: (f) => (
      <Field label={fieldLabel(f)}>
        <select name="kind" className={inputClass} defaultValue="shelf">
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      </Field>
    ),
    name: (f) => (
      <Field label={fieldLabel(f)}>
        <input name="name" required className={inputClass} />
      </Field>
    ),
  };
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div key={state.status === "ok" ? state.at : "form"} className="space-y-4">
        <CustomizedFields form="location" customization={customization} core={core} />
      </div>
      <FormStatus state={state} pending={pending} />
      <SubmitButton pending={pending}>إضافة الموقع</SubmitButton>
    </form>
  );
}
