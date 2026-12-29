"use client";
// إضافة نسخة واحدة، أو توليد مصفوفة نسخ دفعة واحدة — بخانات حسب تخصيص المتجر.
import { EMPTY_CUSTOMIZATION, type TenantCustomization } from "@/core/customization";
import { PRESETS, type SectorId } from "@/core/presets";
import { createMatrixAction, createVariantAction, setReorderPointAction } from "@/server/actions/catalog";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";
import { CustomizedFields, fieldLabel, type CoreRenderers } from "@/components/customization/CustomizedFields";
import { MatrixEditor } from "./MatrixEditor";
import { PriceFields } from "@/components/pricing/PriceFields";
import type { PriceFx } from "@/core/usd-pricing";
import { btn } from "@/components/ui/styles";

interface Props {
  templateId: string;
  sector: SectorId;
  customization?: TenantCustomization;
}

export function VariantForm({ templateId, sector, customization = EMPTY_CUSTOMIZATION, fx = null }: Props & { fx?: PriceFx | null }) {
  const { state, pending, onSubmit } = useFormAction(createVariantAction);
  const preset = PRESETS[sector];
  const core: CoreRenderers = {
    sku: (f) => (
      <Field label={fieldLabel(f, preset.terminology.sku)}>
        <input name="sku" required className={`${inputClass} ltr-value`} />
      </Field>
    ),
    barcode: (f) => (
      <Field label={fieldLabel(f)}>
        <input name="barcode" required={f.required} className={`${inputClass} ltr-value`} />
      </Field>
    ),
    price: (f) =>
      fx ? (
        <PriceFields label={fieldLabel(f)} required={f.required} fx={fx} emptyHint={f.required ? undefined : "فارغ = السعر الأساسي"} />
      ) : (
        <Field label={fieldLabel(f)} hint={f.required ? undefined : "فارغ = يرث السعر الأساسي"}>
          <input name="price" required={f.required} inputMode="decimal" className={`${inputClass} ltr-value`} />
        </Field>
      ),
    cost: (f) => (
      <Field label={fieldLabel(f)}>
        <input name="cost" required={f.required} inputMode="decimal" className={`${inputClass} ltr-value`} />
      </Field>
    ),
    reorder_point: (f) => (
      <Field label={fieldLabel(f)} hint={f.required ? undefined : "تنبيه عندما يصل الرصيد إليه؛ فارغ = بلا تنبيه"}>
        <input name="reorderPoint" required={f.required} inputMode="decimal" className={`${inputClass} ltr-value`} />
      </Field>
    ),
  };
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <input type="hidden" name="templateId" value={templateId} />
      {/* إعادة ضبط الحقول بعد كل إضافة ناجحة */}
      <div key={state.status === "ok" ? state.at : "fields"} className="space-y-4">
        <CustomizedFields form="variant" preset={preset} customization={customization} core={core} wide={["price"]} />
      </div>
      <FormStatus state={state} pending={pending} />
      <SubmitButton pending={pending}>إضافة {preset.terminology.variant}</SubmitButton>
    </form>
  );
}

export function MatrixForm({ templateId, sector, defaultBaseSku, customization = EMPTY_CUSTOMIZATION }: Props & { defaultBaseSku: string }) {
  const { state, pending, onSubmit } = useFormAction(createMatrixAction);
  const hasCustom = customization.customFields.some((f) => f.form === "variant" && f.active);
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <input type="hidden" name="templateId" value={templateId} />
      <div key={state.status === "ok" ? state.at : "matrix"} className="space-y-4">
        <MatrixEditor preset={PRESETS[sector]} defaultBaseSku={defaultBaseSku} formNames={{ baseSku: "baseSku", axes: "axes" }} />
        {hasCustom ? (
          <div className="space-y-2 border-t border-ink-100 pt-4">
            <p className="text-xs text-ink-500">الخانات الإضافية تُطبَّق على كل النسخ المولّدة</p>
            <CustomizedFields form="variant" preset={PRESETS[sector]} customization={customization} only={["custom"]} />
          </div>
        ) : null}
      </div>
      <FormStatus state={state} pending={pending} />
      <SubmitButton pending={pending} pendingLabel="جارٍ التوليد...">توليد النسخ</SubmitButton>
    </form>
  );
}

/** تعديل سريع لحد إعادة الطلب داخل جدول النسخ. */
export function ReorderPointForm({ templateId, variantId, sku, value }: { templateId: string; variantId: string; sku: string; value: string | null }) {
  const { state, pending, onSubmit } = useFormAction(setReorderPointAction);
  return (
    <form onSubmit={onSubmit} className="flex items-center gap-1.5">
      <input type="hidden" name="templateId" value={templateId} />
      <input type="hidden" name="variantId" value={variantId} />
      <input
        name="reorderPoint"
        inputMode="decimal"
        defaultValue={value === null ? "" : String(Number(value))}
        aria-label={`حد إعادة الطلب لـ ${sku}`}
        placeholder="—"
        className={`${inputClass.replace("w-full", "w-20")} ltr-value py-1`}
      />
      <button
        disabled={pending}
        className={btn("secondary", "xs")}
      >
        {pending ? "…" : "حفظ"}
      </button>
      {state.status === "error" ? (
        <span role="alert" className="text-xs text-rose-700">
          {state.message}
        </span>
      ) : state.status === "ok" ? (
        <span key={state.at} role="status" className="pop-in text-xs text-emerald-700">
          ✓
        </span>
      ) : null}
    </form>
  );
}
