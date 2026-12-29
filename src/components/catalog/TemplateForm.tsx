"use client";
// نموذج قالب منتج يتغير بالكامل حسب القطاع المختار (الوحدات، أعلام التتبع، الحقول التخصصية)
// وحسب تخصيص المتجر (ترتيب الخانات وتسمياتها وإلزامها وإخفاؤها، والخانات المخصصة).
import { useState } from "react";
import { EMPTY_CUSTOMIZATION, type TenantCustomization } from "@/core/customization";
import { PLAIN } from "@/core/edition";
import { PRESETS, type SectorId } from "@/core/presets";
import type { PriceFx } from "@/core/usd-pricing";
import { PriceFields } from "@/components/pricing/PriceFields";
import { createTemplateAction } from "@/server/actions/catalog";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";
import { CustomizedFields, fieldLabel, type CoreRenderers } from "@/components/customization/CustomizedFields";

/** خصائص النسخة التي تُسأل مع الصنف الجديد (إن كانت من خصائص القطاع). */
const FIRST_FIELDS = ["color", "capacity"] as const;

export function TemplateForm({
  sectors,
  defaultSector,
  customization = EMPTY_CUSTOMIZATION,
  fx = null,
}: {
  sectors: readonly SectorId[];
  defaultSector: SectorId;
  customization?: TenantCustomization;
  /** null = المتجر يبيع بالدولار أصلاً. */
  fx?: PriceFx | null;
}) {
  const { state, pending, onSubmit } = useFormAction(createTemplateAction);
  const [sector, setSector] = useState<SectorId>(defaultSector);
  const [later, setLater] = useState(false);
  const preset = PRESETS[sector];
  const f = preset.features;

  const core: CoreRenderers = {
    name: (fd) => (
      <Field label={fieldLabel(fd, `اسم ${preset.terminology.template}`)}>
        <input name="name" required className={inputClass} />
      </Field>
    ),
    category: (fd) => (
      <Field label={fieldLabel(fd)}>
        <input name="category" required={fd.required} className={inputClass} />
      </Field>
    ),
    brand: (fd) => (
      <Field label={fieldLabel(fd)}>
        <input name="brand" required={fd.required} className={inputClass} />
      </Field>
    ),
    unit: (fd) => (
      <Field label={fieldLabel(fd)}>
        <select name="unit" defaultValue={preset.defaultUnit} className={inputClass}>
          {preset.units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.label}
              {u.fractional && f.fractionalUnits ? " (عشري)" : ""}
            </option>
          ))}
        </select>
      </Field>
    ),
    // من له عدة ألوان أو مقاسات يكتب الدولار مع كل واحد بعد الإنشاء: السعر الأساسي لا يتبع الصرف
    base_price: (fd) => fx && !later ? (
      <PriceFields label={PLAIN && fd.label === fd.defaultLabel ? "السعر" : fieldLabel(fd)} name="basePrice" required={fd.required} fx={fx} />
    ) : (
      <Field label={fieldLabel(fd)} hint={fx ? "سعر الدولار يُكتب مع كل لون أو مقاس بعد الإنشاء" : undefined}>
        <input name="basePrice" required={fd.required} inputMode="decimal" className={`${inputClass} ltr-value`} placeholder="0" />
      </Field>
    ),
    base_cost: (fd) => (
      <Field label={PLAIN && fd.label === fd.defaultLabel ? "كم كلّفك؟" : fieldLabel(fd)} hint={PLAIN ? "ليُحسب ربحك. اتركه فارغاً إن لم تعرفه" : undefined}>
        <input name="baseCost" required={fd.required} inputMode="decimal" className={`${inputClass} ltr-value`} placeholder="0" />
      </Field>
    ),
  };

  const flags = (f.serialTracking || f.lotTracking || f.kits) && (
          <div className="flex flex-wrap gap-4 text-sm">
            {f.serialTracking && (
              <label className="flex items-center gap-2">
                <input type="checkbox" name="trackSerial" /> تتبع بالرقم التسلسلي
              </label>
            )}
            {f.lotTracking && (
              <label className="flex items-center gap-2">
                <input type="checkbox" name="trackLot" /> تتبع بالتشغيلة والصلاحية
              </label>
            )}
            {f.kits && (
              <label className="flex items-center gap-2">
                <input type="checkbox" name="isKit" /> طقم
              </label>
            )}
          </div>
        );
  const firstFields = FIRST_FIELDS.map((key) => {
                const def = preset.fields.find((x) => x.level === "variant" && x.key === key && x.type === "text");
                return def && f.variantMatrix ? (
                  <Field key={key} label={def.required ? `${def.label} *` : def.label}>
                    <input name={`first.${key}`} required={def.required} maxLength={def.maxLength} className={inputClass} />
                  </Field>
                ) : null;
              });
  const barcode = (
              <Field label="الباركود" hint="امسحه أو اتركه فارغاً">
                {/* قارئ الباركود يضغط Enter بعد الرمز: لا يُرسل النموذج قبل أن يكتمل */}
                <input name="barcode" onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} className={`${inputClass} ltr-value`} />
              </Field>
  );
  const sku = (
              <Field label={preset.terminology.sku} hint="فارغ = رمز تلقائي">
                <input name="sku" maxLength={64} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} className={`${inputClass} ltr-value`} />
              </Field>
  );
  const several = (
          <label className="flex items-center gap-2 text-sm text-ink-700">
            <input type="checkbox" name="later" checked={later} onChange={(e) => setLater(e.target.checked)} />
            له عدة {f.variantMatrix ? "ألوان أو مقاسات" : "عبوات أو مقاسات"}، أضيفها بعد الإنشاء
          </label>
  );

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {sectors.length > 1 ? (
        <Field label="القطاع">
          <select name="sector" className={inputClass} value={sector} onChange={(e) => setSector(e.target.value as SectorId)}>
            {sectors.map((id) => (
              <option key={id} value={id}>
                {PRESETS[id].nameAr}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <input type="hidden" name="sector" value={sector} />
      )}

      {/* key: إعادة بناء الحقول عند تبديل القطاع، وبعد كل إنشاء ناجح */}
      <div key={`${sector}-${state.status === "ok" ? state.at : "form"}`} className="space-y-4">
        <CustomizedFields form="template" preset={preset} customization={customization} core={core} wide={["base_price"]} basic={PLAIN ? ["name", "base_price", "base_cost"] : undefined} after={PLAIN && !later ? <>{firstFields}{barcode}</> : undefined} extra={PLAIN ? <>{later ? null : sku}{flags}{several}</> : undefined} />

        {PLAIN ? null : flags}

        {/* النسخة الأولى مع الصنف: يُباع ويُستلم فوراً بلا خطوة ثانية */}
        {PLAIN ? null : (
        <fieldset className="space-y-3 rounded-2xl bg-canvas/60 p-3.5 ring-1 ring-ink-900/5">
          <legend className="float-start mb-2 w-full text-sm font-medium text-ink-800">الباركود والرمز</legend>
          {later ? (
            <p className="clear-both text-xs text-ink-500">تفتح صفحة الصنف بعد الإنشاء لتضيف كل {preset.terminology.variant} برمزه وباركوده وسعره.</p>
          ) : (
            <div className="clear-both grid gap-3 sm:grid-cols-2">
              {firstFields}
              {barcode}
              {sku}
            </div>
          )}
          {several}
        </fieldset>
        )}
      </div>

      <FormStatus state={state} pending={pending} />
      <SubmitButton pending={pending}>{PLAIN ? "حفظ الصنف" : `إنشاء ${preset.terminology.template}`}</SubmitButton>
    </form>
  );
}
