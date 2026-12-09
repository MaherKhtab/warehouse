"use client";
// إضافة نسخة واحدة، أو توليد مصفوفة نسخ دفعة واحدة.
import { PRESETS, type SectorId } from "@/core/presets";
import { createMatrixAction, createVariantAction, setReorderPointAction } from "@/server/actions/catalog";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";
import { AttributeFields } from "./AttributeFields";
import { MatrixEditor } from "./MatrixEditor";
import { btn } from "@/components/ui/styles";

interface Props {
  templateId: string;
  sector: SectorId;
}

export function VariantForm({ templateId, sector }: Props) {
  const { state, pending, onSubmit } = useFormAction(createVariantAction);
  const preset = PRESETS[sector];
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <input type="hidden" name="templateId" value={templateId} />
      {/* إعادة ضبط الحقول بعد كل إضافة ناجحة */}
      <div key={state.status === "ok" ? state.at : "fields"} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={preset.terminology.sku}>
            <input name="sku" required className={`${inputClass} ltr-value`} />
          </Field>
          <Field label="الباركود">
            <input name="barcode" className={`${inputClass} ltr-value`} />
          </Field>
          <Field label="السعر" hint="فارغ = يرث السعر الأساسي">
            <input name="price" inputMode="decimal" className={`${inputClass} ltr-value`} />
          </Field>
          <Field label="التكلفة">
            <input name="cost" inputMode="decimal" className={`${inputClass} ltr-value`} />
          </Field>
          <Field label="حد إعادة الطلب" hint="تنبيه عندما يصل الرصيد إليه؛ فارغ = بلا تنبيه">
            <input name="reorderPoint" inputMode="decimal" className={`${inputClass} ltr-value`} />
          </Field>
        </div>
        <AttributeFields preset={preset} level="variant" />
      </div>
      <FormStatus state={state} />
      <SubmitButton pending={pending}>إضافة {preset.terminology.variant}</SubmitButton>
    </form>
  );
}

export function MatrixForm({ templateId, sector, defaultBaseSku }: Props & { defaultBaseSku: string }) {
  const { state, pending, onSubmit } = useFormAction(createMatrixAction);
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <input type="hidden" name="templateId" value={templateId} />
      <MatrixEditor
        key={state.status === "ok" ? state.at : "matrix"}
        preset={PRESETS[sector]}
        defaultBaseSku={defaultBaseSku}
        formNames={{ baseSku: "baseSku", axes: "axes" }}
      />
      <FormStatus state={state} />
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
