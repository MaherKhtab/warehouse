// عناصر مشتركة لصفحات منظومة المستودعات (Server-safe): قوائم الأصناف والمواقع، سطور متعددة، وحالة الميزة المقفلة.
import { TERMS } from "@/core/edition";
import type { ReactNode } from "react";
import { featureLabel, type FeatureId } from "@/core/features";
import type { StockableVariant } from "@/core/services/catalog";
import { Field } from "@/components/ui/form";
import { Notice } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";

export interface LocationOption {
  id: string;
  path: string;
  name: string;
  isVirtual?: boolean;
  onHold?: boolean;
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
  const select = (
    <select name={name} required={required} defaultValue={defaultValue} className={inputClass} aria-label={bare ? label : undefined}>
      <option value="">{required ? "— اختر —" : "—"}</option>
      {variants.map((v) => (
        <option key={v.id} value={v.id}>
          {v.sku} — {v.fullName}
        </option>
      ))}
    </select>
  );
  return bare ? select : <Field label={label}>{select}</Field>;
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
  const select = (
    <select name={name} required={required} defaultValue={defaultValue} className={inputClass} aria-label={bare ? label : undefined}>
      <option value="">{required ? "— اختر —" : "—"}</option>
      {locations
        .filter((l) => !l.isVirtual)
        .map((l) => (
          <option key={l.id} value={l.id}>
            {l.path} — {l.name}
            {l.onHold ? " (محجور)" : ""}
          </option>
        ))}
    </select>
  );
  return bare ? select : <Field label={label}>{select}</Field>;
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

const fmt = new Intl.DateTimeFormat("ar", { dateStyle: "medium" });
export function formatDate(d: Date | string | null): string {
  if (!d) return "—";
  return fmt.format(d instanceof Date ? d : new Date(d));
}
