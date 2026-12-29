"use client";
// طريقة الدفع وما تحتاجه: النقدي يسأل عن الصندوق، والآجل يسأل عن صاحب الحساب. لا تظهر خانة لا تلزم.
import Link from "next/link";
import { useMemo, useState } from "react";
import { Field } from "@/components/ui/form";
import { Picker } from "@/components/ui/Picker";
import { inputClass } from "@/components/ui/styles";

export interface PayParty {
  id: string;
  name: string;
  phone?: string | null;
}

export function PaymentFields({
  cashAccounts,
  parties,
  partyLabel = "العميل",
  anonymous = "زبون نقدي",
  defaultMode = "cash",
  defaultCashAccountId,
  labels = { cash: "نقدي", credit: "آجل (على الحساب)" },
  creditAllowed = true,
}: {
  cashAccounts: readonly { id: string; name: string }[];
  /** بلا قائمة: الطرف معروف مسبقاً (مرتجع، أو عرض لعميل مسجل). */
  parties?: readonly PayParty[];
  partyLabel?: string;
  /** من يشتري نقداً بلا حساب. */
  anonymous?: string;
  defaultMode?: "cash" | "credit";
  defaultCashAccountId?: string;
  labels?: { cash: string; credit: string };
  creditAllowed?: boolean;
}) {
  const [mode, setMode] = useState<"cash" | "credit">(defaultMode);
  const options = useMemo(() => (parties ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.phone ?? undefined, codes: [p.phone] })), [parties]);
  return (
    <>
      <Field label="طريقة الدفع">
        <select name="paymentMode" value={mode} onChange={(e) => setMode(e.target.value as "cash" | "credit")} className={inputClass}>
          <option value="cash">{labels.cash}</option>
          {creditAllowed ? <option value="credit">{labels.credit}</option> : null}
        </select>
      </Field>
      {parties ? (
        <div className="space-y-1">
          <Field label={partyLabel}>
            {/* المفتاح يبدّل حالة «إلزامي» دون أن يضيع الاختيار: القيمة نفسها تبقى في الخانة */}
            <Picker name="partyId" options={options} required={mode === "credit"} empty={mode === "credit" ? "اختر الاسم" : anonymous} label={partyLabel} />
          </Field>
          {mode === "credit" && !parties.length ? (
            <p className="text-xs text-amber-700">
              لا أسماء بعد.{" "}
              <Link href="/accounting/parties" className="underline underline-offset-4">
                أضف الأول
              </Link>
            </p>
          ) : null}
        </div>
      ) : null}
      {mode === "cash" && cashAccounts.length === 1 && cashAccounts[0] ? <input type="hidden" name="cashAccountId" value={cashAccounts[0].id} /> : mode === "cash" ? (
        <Field label="الصندوق أو البنك">
          <select name="cashAccountId" required defaultValue={defaultCashAccountId ?? cashAccounts[0]?.id ?? ""} className={inputClass}>
            {cashAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
    </>
  );
}
