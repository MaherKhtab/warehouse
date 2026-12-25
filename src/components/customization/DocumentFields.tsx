"use client";
// رأس مستند (أمر استلام، حجز، مرتجع) بعد تخصيص المتجر: خاناته الأساسية ثم المخصصة، بترتيب المتجر وتسمياته.
import type { FormId, TenantCustomization } from "@/core/customization";
import { Field } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";
import { CustomizedFields, fieldLabel, type CoreRenderers } from "./CustomizedFields";

type DocumentForm = Extract<FormId, "receiving" | "reservation" | "rma">;

const input = (name: string, props: { placeholder?: string; type?: string; ltr?: boolean } = {}): CoreRenderers[string] =>
  function DocumentInput(f) {
    return (
      <Field label={fieldLabel(f)}>
        <input name={name} type={props.type} required={f.required} placeholder={props.placeholder} className={props.ltr ? `${inputClass} ltr-value` : inputClass} />
      </Field>
    );
  };

const CORE: Readonly<Record<DocumentForm, CoreRenderers>> = {
  receiving: { reference: input("reference", { placeholder: "PO-3001", ltr: true }), expected_on: input("expectedOn", { type: "date", ltr: true }), supplier: input("supplier") },
  reservation: { order_ref: input("orderRef", { placeholder: "SO-6001", ltr: true }), customer: input("customer") },
  rma: { reference: input("reference", { placeholder: "RMA-2001", ltr: true }), customer: input("customer"), reason: input("reason") },
};

export function DocumentFields({ form, customization }: { form: DocumentForm; customization: TenantCustomization }) {
  return <CustomizedFields form={form} customization={customization} core={CORE[form]} />;
}
