"use client";
// تعديل الصنف ونسخه بعد الإنشاء (الاسم، الباركود، السعر…)، وحذفه أو إيقافه. كل زر يفتح نافذة بنموذج واحد.
import { ALHADI } from "@/core/edition";
import { useEffect, useRef, type ReactNode } from "react";
import type { ProductTemplate, ProductVariant } from "@/core/services/catalog";
import type { PriceFx } from "@/core/usd-pricing";
import { PriceFields } from "@/components/pricing/PriceFields";
import { Icon } from "@/components/shell/icons";
import { ActionButton } from "@/components/ui/ActionForm";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";
import { btn } from "@/components/ui/styles";
import { useFormAction } from "@/components/ui/use-form-action";
import { removeTemplateAction, restoreTemplateAction, updateTemplateAction, updateVariantAction } from "@/server/actions/catalog";

const trim = (v: string | null) => (v === null || v === "" ? "" : String(Number(v)));

/** زر يفتح نافذة أصلية (dialog): تركيز محصور، وإغلاق بـ Escape أو بالضغط خارجها. */
function DialogButton({ label, title, size = "sm", closeOn, children }: { label: ReactNode; title: string; size?: "xs" | "sm"; closeOn: number; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (closeOn) ref.current?.close();
  }, [closeOn]);
  return (
    <>
      <button type="button" onClick={() => ref.current?.showModal()} className={btn("secondary", size)} aria-label={typeof label === "string" ? undefined : title}>
        {label}
      </button>
      <dialog
        ref={ref}
        aria-label={title}
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        className="dialog-pop m-auto w-[min(32rem,calc(100vw-2rem))] rounded-3xl bg-paper p-0 text-start text-ink-900 shadow-2xl backdrop:bg-black/60"
      >
        <div className="flex items-center justify-between border-b border-ink-900/5 px-5 py-4">
          <h2 className="font-bold">{title}</h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="إغلاق" className="flex size-9 items-center justify-center rounded-lg text-ink-500 hover:bg-ink-900/5">
            <Icon name="x" className="size-4" />
          </button>
        </div>
        <div className="max-h-[75vh] overflow-y-auto p-5">{children}</div>
      </dialog>
    </>
  );
}

export function EditTemplate({ template: t, labels }: { template: ProductTemplate; labels: { name: string; price: string; cost: string } }) {
  const { state, pending, onSubmit } = useFormAction(updateTemplateAction);
  return (
    <DialogButton label="تعديل الصنف" title={`تعديل «${t.name}»`} closeOn={state.status === "ok" ? state.at : 0}>
      {/* المفتاح: بعد الحفظ تعود الخانات بالقيم المحفوظة */}
      <form key={`${String(t.attributes.part_number)}|${t.name}|${t.category}|${t.brand}|${t.basePrice}|${t.baseCost}`} onSubmit={onSubmit} className="space-y-4">
        <input type="hidden" name="templateId" value={t.id} />
        <Field label={labels.name}>
          <input name="name" required maxLength={200} defaultValue={t.name} className={inputClass} />
        </Field>
        {ALHADI ? <Field label="رقم القطعة (OEM)"><input name="partNumber" maxLength={40} autoComplete="off" defaultValue={typeof t.attributes.part_number === "string" ? t.attributes.part_number : ""} className={`${inputClass} ltr-value`} /></Field> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="الفئة">
            <input name="category" defaultValue={t.category ?? ""} className={inputClass} />
          </Field>
          <Field label="العلامة التجارية">
            <input name="brand" defaultValue={t.brand ?? ""} className={inputClass} />
          </Field>
          <Field label={labels.price} hint="يرثه كل ما ليس له سعر خاص">
            <input name="basePrice" inputMode="decimal" defaultValue={trim(t.basePrice)} className={`${inputClass} ltr-value`} />
          </Field>
          <Field label={labels.cost}>
            <input name="baseCost" inputMode="decimal" defaultValue={trim(t.baseCost)} className={`${inputClass} ltr-value`} />
          </Field>
        </div>
        <FormStatus state={state} pending={pending} />
        <SubmitButton pending={pending}>حفظ</SubmitButton>
      </form>
    </DialogButton>
  );
}

export function EditVariant({ variant: v, fx, labels }: { variant: ProductVariant; fx: PriceFx | null; labels: { sku: string; barcode: string; price: string } }) {
  const { state, pending, onSubmit } = useFormAction(updateVariantAction);
  return (
    <DialogButton size="xs" label="تعديل" title={`تعديل ${v.name ?? v.sku}`} closeOn={state.status === "ok" ? state.at : 0}>
      <form key={`${v.sku}|${v.name}|${v.barcode}|${v.price}|${v.priceUsd}|${v.cost}`} onSubmit={onSubmit} className="space-y-4">
        <input type="hidden" name="templateId" value={v.templateId} />
        <input type="hidden" name="variantId" value={v.id} />
        <Field label="الاسم المميّز" hint="لون أو مقاس أو سعة: «أزرق 24 سم». فارغ = من خصائص النسخة">
          <input name="name" maxLength={120} defaultValue={v.name ?? ""} className={inputClass} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={labels.sku}>
            <input name="sku" required maxLength={64} defaultValue={v.sku} className={`${inputClass} ltr-value`} />
          </Field>
          <Field label={labels.barcode}>
            <input name="barcode" defaultValue={v.barcode ?? ""} className={`${inputClass} ltr-value`} />
          </Field>
          {fx ? (
            <div className="sm:col-span-2">
              <PriceFields label={labels.price} fx={fx} usd={v.priceUsd ?? ""} local={trim(v.price)} emptyHint="فارغ = السعر الأساسي" />
            </div>
          ) : (
            <Field label={labels.price} hint="فارغ = السعر الأساسي">
              <input name="price" inputMode="decimal" defaultValue={trim(v.price)} className={`${inputClass} ltr-value`} />
            </Field>
          )}
          <Field label="التكلفة">
            <input name="cost" inputMode="decimal" defaultValue={trim(v.cost)} className={`${inputClass} ltr-value`} />
          </Field>
        </div>
        <FormStatus state={state} pending={pending} />
        <SubmitButton pending={pending}>حفظ</SubmitButton>
      </form>
    </DialogButton>
  );
}

export function RemoveTemplate({ template: t }: { template: ProductTemplate }) {
  return t.archived ? (
    <ActionButton action={restoreTemplateAction} fields={{ templateId: t.id }} label="إعادة الصنف إلى البيع" variant="primary" />
  ) : (
    <ActionButton
      action={removeTemplateAction}
      fields={{ templateId: t.id }}
      label="حذف الصنف"
      variant="danger"
      confirm={`حذف «${t.name}»؟ إن كانت عليه حركات أو فواتير يُوقَف بدل الحذف، فيبقى سجله ويمكن إعادته.`}
    />
  );
}
