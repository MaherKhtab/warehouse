"use client";
// حقول «جرد الصندوق»: الفرق يظهر أثناء الكتابة قبل أي قيد.
import { useState } from "react";
import { currencyShort } from "@/core/accounting/currency";
import { numberText } from "@/lib/numbers";
import { Field } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";

export interface CountBox {
  id: string;
  name: string;
  currency: string;
  /** رصيد الدفتر بعملة الصندوق. */
  book: string;
}

const fmt = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);

export function CashCountFields({ boxes }: { boxes: readonly CountBox[] }) {
  const [id, setId] = useState(boxes[0]?.id ?? "");
  const [raw, setRaw] = useState("");
  const box = boxes.find((b) => b.id === id);
  if (!box) return null;
  const value = numberText(raw);
  const valid = /^\d+(\.\d+)?$/.test(value);
  const diff = valid ? Math.round((Number(value) - Number(box.book)) * 100) / 100 : null;
  return (
    <>
      <input type="hidden" name="expected" value={box.book} />
      <input type="hidden" name="counted" value={value} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="الصندوق">
          <select name="cashAccountId" value={id} onChange={(e) => setId(e.target.value)} className={inputClass}>
            {boxes.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({currencyShort(b.currency)})
              </option>
            ))}
          </select>
        </Field>
        <Field label="عددتُ في الدرج">
          <input required inputMode="decimal" value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="0" className={`${inputClass} ltr-value`} />
        </Field>
      </div>
      <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-ink-600" aria-live="polite">
        <span>
          في الدفتر <span className="ltr-value font-semibold text-ink-900">{fmt(Number(box.book))}</span>
        </span>
        {diff === null ? null : diff === 0 ? (
          <span className="font-semibold text-emerald-700">مطابق تماماً</span>
        ) : (
          <span className={`font-semibold ${diff > 0 ? "text-sky-700" : "text-rose-700"}`}>
            {diff > 0 ? "زيادة" : "عجز"} <span className="ltr-value">{fmt(Math.abs(diff))}</span>
          </span>
        )}
      </p>
    </>
  );
}
