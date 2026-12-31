"use client";
// بيع صنف لم يُدخل من قبل: الاسم والسعر يكفيان. يدخل السلة فوراً، ويحفظه الخادم مع البيع للمرة القادمة.
import { useState, type FormEvent } from "react";
import { parseAmount, type PriceFx } from "@/core/usd-pricing";
import type { FreshItem } from "@/lib/offline/types";
import { PriceFields } from "@/components/pricing/PriceFields";
import { ALHADI } from "@/core/edition";
import { PartFields, partOf } from "./PartFields";
import { Icon } from "@/components/shell/icons";
import { Field } from "@/components/ui/form";
import { btn, inputClass } from "@/components/ui/styles";

export function QuickItem({
  name,
  barcode,
  fx,
  currency,
  first,
  onAdd,
  onClose,
}: {
  name: string;
  barcode: string;
  fx: PriceFx | null;
  currency: string;
  /** أول صنف في المتجر: نشرح أن لا إعداد مطلوباً. */
  first: boolean;
  onAdd: (item: FreshItem, price: number) => void;
  onClose?: () => void;
}) {
  const [error, setError] = useState("");
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    e.stopPropagation();
    const fd = new FormData(e.currentTarget);
    const read = (k: string) => String(fd.get(k) ?? "").trim();
    const price = parseAmount(read("price"));
    if (!read("name")) return setError("اكتب اسم الصنف");
    if (!price) return setError("اكتب سعر البيع");
    onAdd({ name: read("name"), barcode: barcode || undefined, priceUsd: read("priceUsd") || undefined, usdRate: read("usdRate") || undefined, ...(ALHADI ? partOf(fd) : {}) }, price);
  }
  return (
    <form onSubmit={submit} aria-label="صنف جديد" className="space-y-3 rounded-2xl bg-paper p-4 shadow-card ring-1 ring-gold/40">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-ink-900">{first ? "ابدأ البيع الآن" : "صنف جديد"}</h2>
          <p className="text-xs text-ink-600">{first ? "لا تحتاج إلى إدخال بضاعتك أولاً. اكتب ما تبيعه وسعره، ويُحفظ وحده للمرة القادمة." : "اكتب سعره وبِعه، ويُحفظ وحده للمرة القادمة."}</p>
        </div>
        {onClose ? (
          <button type="button" onClick={onClose} aria-label="إغلاق" className="-m-1 flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-400 hover:text-ink-900">
            <Icon name="x" className="size-4" />
          </button>
        ) : null}
      </div>
      <Field label="اسم الصنف" hint={barcode ? `يُحفظ معه الباركود ${barcode}` : undefined}>
        <input name="name" defaultValue={name} required maxLength={200} autoComplete="off" autoFocus={!first && !name} className={inputClass} />
      </Field>
      {fx ? (
        <PriceFields label="أو السعر" fx={fx} />
      ) : (
        <Field label={`السعر (${currency})`}>
          <input name="price" required inputMode="decimal" autoComplete="off" className={`${inputClass} ltr-value`} />
        </Field>
      )}
      {ALHADI ? <PartFields /> : null}
      {error ? <p role="alert" className="text-sm text-rose-700">{error}</p> : null}
      <button type="submit" className={`${btn("primary", "md")} w-full`}>أضف إلى السلة</button>
    </form>
  );
}
