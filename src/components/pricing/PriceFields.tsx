"use client";
// سعر النسخة بخانتين: دولار يتبع سعر الصرف (الليرة تُحسب وحدها)، أو ليرة ثابتة.
import { useState } from "react";
import { convertedPrice, parseAmount, type FxStep } from "@/core/usd-pricing";
import { Field } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";

export interface Fx {
  rate: number;
  step: FxStep;
}

export function PriceFields({ label, required, fx }: { label: string; required?: boolean; fx: Fx }) {
  const [usd, setUsd] = useState("");
  const [local, setLocal] = useState("");
  const amount = parseAmount(usd);
  const linked = usd.trim() !== "";
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="السعر بالدولار" hint="يتبع سعر الصرف">
        <input name="priceUsd" value={usd} onChange={(e) => setUsd(e.target.value)} inputMode="decimal" className={`${inputClass} ltr-value`} />
      </Field>
      <Field label={`${label} بالليرة`} hint={linked ? "محسوب من الدولار" : required ? undefined : "فارغ = السعر الأساسي"}>
        <input
          name="price"
          required={required}
          readOnly={linked}
          value={linked ? (amount === null ? "" : String(convertedPrice(amount, fx.rate, fx.step))) : local}
          onChange={(e) => setLocal(e.target.value)}
          inputMode="decimal"
          className={`${inputClass} ltr-value read-only:text-ink-500`}
        />
      </Field>
    </div>
  );
}
