// عناصر مشتركة لصفحات منظومة المستودعات (Server-safe): قوائم الأصناف والمواقع، سطور متعددة، وحالة الميزة المقفلة.
import { WAREHOUSE_TZ } from "@/core/time";
import { formatDay } from "@/lib/format";
import { TERMS } from "@/core/edition";
import type { ReactNode } from "react";
import { featureLabel, type FeatureId } from "@/core/features";
import { factsHint } from "@/core/item-facts";
import type { StockableVariant } from "@/core/services/catalog";
import { Field } from "@/components/ui/form";
import { Notice } from "@/components/ui/layout";
import { Picker, type PickOption } from "@/components/ui/Picker";
import { inputClass } from "@/components/ui/styles";

export interface LocationOption {
  id: string;
  path: string;
  name: string;
  isVirtual?: boolean;
  onHold?: boolean;
}

export const variantOption = (v: StockableVariant): PickOption => ({ value: v.id, label: v.fullName, hint: factsHint(v.sku, v.facts), codes: [v.sku, v.barcode, ...v.facts.codes], words: v.facts.words });

// قائمة واحدة لكل مجموعة: الخانات المتعددة في الصفحة تتشارك الخيارات والفهرس، ولا تُرسل القائمة للمتصفح إلا مرة
const variantLists = new WeakMap<readonly StockableVariant[], PickOption[]>();
export function variantOptions(variants: readonly StockableVariant[]): PickOption[] {
  let list = variantLists.get(variants);
  if (!list) variantLists.set(variants, (list = variants.map((v) => variantOption(v))));
  return list;
}
const locationLists = new WeakMap<readonly LocationOption[], PickOption[]>();
export function locationOptions(locations: readonly LocationOption[]): PickOption[] {
  let list = locationLists.get(locations);
  if (!list) {
    list = locations.filter((l) => !l.isVirtual).map((l) => ({ value: l.id, label: `${l.name}${l.onHold ? " (محجور)" : ""}`, hint: l.path, codes: [l.path, l.path.split("/").at(-1)] }));
    locationLists.set(locations, list);
  }
  return list;
}

export function VariantSelect({
  variants,
  name = "variantId",
  label = "الصنف",
  required = true,
  defaultValue = "",
  bare = false,
}: {
  variants: readonly StockableVariant[];
  name?: string;
  label?: string;
  required?: boolean;
  defaultValue?: string;
  bare?: boolean;
}) {
  const pick = <Picker name={name} options={variantOptions(variants)} native={0} required={required} defaultValue={defaultValue} label={label} placeholder="اكتب الصنف أو قله أو امسحه" />;
  return bare ? pick : <Field label={label}>{pick}</Field>;
}

export function LocationSelect({
  locations,
  name = "locationId",
  label = "الموقع",
  required = true,
  defaultValue = "",
  bare = false,
}: {
  locations: readonly LocationOption[];
  name?: string;
  label?: string;
  required?: boolean;
  defaultValue?: string;
  bare?: boolean;
}) {
  const pick = <Picker name={name} options={locationOptions(locations)} native={12} required={required} defaultValue={defaultValue} label={label} placeholder="اكتب الموقع أو قله أو امسحه" />;
  return bare ? pick : <Field label={label}>{pick}</Field>;
}

/** سطور أصناف بعدد ثابت (الفارغ يُتجاهل) — بلا حالة على العميل، فتعمل مع أي نموذج إجراء. */
export function LineRows({
  count = 3,
  variants,
  extra,
  quantityLabel = "الكمية",
}: {
  count?: number;
  variants: readonly StockableVariant[];
  extra?: (index: number) => ReactNode;
  quantityLabel?: string;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-medium text-ink-800">الأصناف</legend>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_7rem] [&>*]:min-w-0">
          <VariantSelect variants={variants} required={i === 0} bare label={`الصنف ${i + 1}`} />
          <input name="quantity" inputMode="decimal" required={i === 0} placeholder={quantityLabel} aria-label={`${quantityLabel} ${i + 1}`} className={`${inputClass} ltr-value`} />
          {extra ? <div className="sm:col-span-2">{extra(i)}</div> : null}
        </div>
      ))}
    </fieldset>
  );
}

export function FeatureLocked({ feature }: { feature: FeatureId }) {
  return (
    <Notice tone="warning" title={`ميزة «${featureLabel(feature)}» غير مفعّلة ل${TERMS.yourPlace}`}>
      يمكن لإدارة المنصة تفعيلها لك. بقية النظام يعمل كالمعتاد.
    </Notice>
  );
}

/** يوم بتوقيت المحل: «26 كانون الأول 2026». */
export function formatDate(d: Date | string | null): string {
  return d ? formatDay(d, WAREHOUSE_TZ) : "—";
}
