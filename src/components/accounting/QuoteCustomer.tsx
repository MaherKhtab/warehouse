"use client";
// لمن العرض: عميل مسجل (واسمه ورقمه محفوظان)، أو زبون عابر يُكتب اسمه ورقمه هنا.
import { useMemo, useState } from "react";
import { Field } from "@/components/ui/form";
import { Picker } from "@/components/ui/Picker";
import { inputClass } from "@/components/ui/styles";

export function QuoteCustomer({ parties, partyId, name, phone }: { parties: readonly { id: string; name: string; phone: string | null }[]; partyId: string; name: string; phone: string }) {
  const [picked, setPicked] = useState(partyId);
  const options = useMemo(() => parties.map((p) => ({ value: p.id, label: p.name, hint: p.phone ?? undefined, codes: [p.phone] })), [parties]);
  const known = parties.find((p) => p.id === picked);
  return (
    <>
      <Field label="العميل">
        <Picker name="partyId" options={options} value={picked} onChange={setPicked} empty="زبون غير مسجل" label="العميل" />
      </Field>
      {picked ? null : (
        <Field label="اسم الزبون">
          <input name="customerName" autoComplete="off" defaultValue={name} className={inputClass} />
        </Field>
      )}
      <Field label="هاتف الزبون" hint="لإرسال العرض بواتساب">
        <input name="customerPhone" inputMode="tel" autoComplete="off" defaultValue={phone} placeholder={known?.phone ?? undefined} className={`${inputClass} ltr-value`} />
      </Field>
    </>
  );
}
