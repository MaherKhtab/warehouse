"use client";
// نموذج حي بتخصيص القالب: خاناته وتسمياتها وإلزامها وشروط ظهورها كما ستعمل عند الزبون. لا يُرسل شيئاً.
import { CORE_FIELDS, type FormId, type TenantCustomization } from "@/core/customization";
import type { SectorPreset } from "@/core/presets";
import { CustomizedFields, fieldLabel, type CoreRenderers } from "@/components/customization/CustomizedFields";
import { Field } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";

const EXAMPLES: Readonly<Record<string, string>> = { reference: "PO-3001", order_ref: "SO-6001", sku: "A-1024", code: "A-01" };
const NUMERIC = new Set(["base_price", "base_cost", "price", "cost", "reorder_point"]);

function coreInputs(form: FormId, preset: SectorPreset): CoreRenderers {
  return Object.fromEntries(
    CORE_FIELDS[form].map(({ key }) => [
      key,
      (f) => (
        <Field label={fieldLabel(f)}>
          {key === "unit" ? (
            <select name={key} defaultValue={preset.defaultUnit} className={inputClass}>{preset.units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select>
          ) : (
            <input name={key} type={key === "expected_on" ? "date" : "text"} inputMode={NUMERIC.has(key) ? "decimal" : undefined} placeholder={EXAMPLES[key]} className={inputClass} autoComplete="off" />
          )}
        </Field>
      ),
    ]),
  );
}

export function TemplatePreview({ form, preset, customization }: { form: FormId; preset: SectorPreset; customization: TenantCustomization }) {
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <CustomizedFields form={form} preset={form === "template" || form === "variant" ? preset : undefined} customization={customization} core={coreInputs(form, preset)} />
    </form>
  );
}
