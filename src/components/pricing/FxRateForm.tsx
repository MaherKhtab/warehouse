"use client";
// خانة سعر الصرف: «1 دولار = … ليرة». الحفظ يعيد تسعير كل صنف مسعَّر بالدولار دفعة واحدة.
import { useState } from "react";
import { convertedPrice, FX_STEPS, isFxStep, parseAmount } from "@/core/usd-pricing";
import { setUsdRateAction } from "@/server/actions/usd-pricing";
import { FormStatus } from "@/components/ui/form";
import { btn, inputClass } from "@/components/ui/styles";
import { useFormAction } from "@/components/ui/use-form-action";

const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function FxRateForm({ rate, roundTo, currency, full = false }: { rate: number | null; roundTo: number; currency: string; full?: boolean }) {
  const { state, pending, onSubmit } = useFormAction(setUsdRateAction);
  const [raw, setRaw] = useState(rate === null ? "" : String(rate));
  const [step, setStep] = useState(roundTo);
  const value = parseAmount(raw);
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
        <label className="flex items-center gap-2 text-sm font-medium text-ink-900">
          <span className="whitespace-nowrap">1 دولار =</span>
          <input name="rate" required value={raw} onChange={(e) => setRaw(e.target.value)} inputMode="decimal" aria-label="سعر صرف الدولار" placeholder="0" className={`${inputClass} ltr-value !w-32 text-center text-base font-bold`} />
          <span className="whitespace-nowrap">{currency}</span>
        </label>
        {full ? (
          <label className="flex items-center gap-2 text-sm text-ink-700">
            <span className="whitespace-nowrap">قرّب الأسعار إلى أقرب</span>
            <select name="roundTo" value={step} onChange={(e) => setStep(Number(e.target.value))} className={`${inputClass} !w-24`}>
              {FX_STEPS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <input type="hidden" name="roundTo" value={roundTo} />
        )}
        <button disabled={pending || !value} className={btn("primary", "sm")}>
          {pending ? "جارٍ التحديث…" : "حدّث الأسعار"}
        </button>
      </div>
      {full && value && isFxStep(step) ? (
        <p className="text-sm text-ink-600">
          مثال: صنف بـ <span className="ltr-value font-semibold text-gold">$10</span> يُباع بـ <span className="ltr-value font-semibold text-ink-900">{fmt.format(convertedPrice(10, value, step))}</span> {currency}
        </p>
      ) : null}
      <FormStatus state={state} pending={pending} />
    </form>
  );
}
