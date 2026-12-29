"use client";
// سعر الصنف: الدولار أولاً ويتبع سعر الصرف (سعر المتجر يُحسب وحده)، أو سعر ثابت بعملة المتجر.
// إن لم يُحفظ سعر صرف بعد يُسأل عنه هنا مع أول سعر بالدولار، بلا انتقال إلى صفحة أخرى.
import { useState } from "react";
import { convertedPrice, parseAmount, type PriceFx } from "@/core/usd-pricing";
import { Field } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";

export function PriceFields({
  label,
  name = "price",
  required = false,
  fx,
  usd: initialUsd = "",
  local: initialLocal = "",
  emptyHint,
}: {
  label: string;
  name?: "price" | "basePrice";
  required?: boolean;
  fx: PriceFx;
  usd?: string;
  local?: string;
  emptyHint?: string;
}) {
  const [usd, setUsd] = useState(initialUsd);
  const [local, setLocal] = useState(initialLocal);
  const [rate, setRate] = useState("");
  const linked = usd.trim() !== "";
  const amount = parseAmount(usd);
  const used = fx.rate ?? parseAmount(rate);
  const converted = linked && amount !== null && used ? String(convertedPrice(amount, used, fx.step)) : "";
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="سعر البيع بالدولار $" hint={fx.rate ? `1 دولار = ${fx.rate} ${fx.unit}` : "يتبع سعر الصرف"}>
        <input name="priceUsd" value={usd} onChange={(e) => setUsd(e.target.value)} inputMode="decimal" placeholder="0" className={`${inputClass} ltr-value`} />
      </Field>
      <Field label={`${label} (${fx.unit})`} hint={linked ? "محسوب من الدولار" : emptyHint}>
        <input
          name={name}
          required={required}
          readOnly={linked}
          value={linked ? converted : local}
          onChange={(e) => setLocal(e.target.value)}
          inputMode="decimal"
          placeholder="0"
          className={`${inputClass} ltr-value read-only:text-ink-500`}
        />
      </Field>
      {linked && !fx.rate ? (
        <div className="col-span-2">
          <Field label={`سعر الصرف: 1 دولار = كم ${fx.unit}؟`} hint="يُحفظ مرة واحدة لكل الأصناف، وتغيّره لاحقاً من صفحة سعر الصرف والأسعار">
            <input name="usdRate" required value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" className={`${inputClass} ltr-value`} />
          </Field>
        </div>
      ) : null}
    </div>
  );
}
