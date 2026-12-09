"use client";
// نموذج قالب منتج يتغير بالكامل حسب القطاع المختار: الوحدات، أعلام التتبع، والحقول التخصصية.
import { useState } from "react";
import { PRESETS, type SectorId } from "@/core/presets";
import { createTemplateAction } from "@/server/actions/catalog";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";
import { AttributeFields } from "./AttributeFields";

export function TemplateForm({ sectors, defaultSector }: { sectors: readonly SectorId[]; defaultSector: SectorId }) {
  const { state, pending, onSubmit } = useFormAction(createTemplateAction);
  const [sector, setSector] = useState<SectorId>(defaultSector);
  const preset = PRESETS[sector];
  const f = preset.features;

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

      {/* key: إعادة بناء الحقول عند تبديل القطاع */}
      <div key={sector} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={`اسم ${preset.terminology.template}`}>
            <input name="name" required className={inputClass} />
          </Field>
          <Field label="الفئة">
            <input name="category" className={inputClass} />
          </Field>
          <Field label="العلامة التجارية">
            <input name="brand" className={inputClass} />
          </Field>
          <Field label="الوحدة">
            <select name="unit" defaultValue={preset.defaultUnit} className={inputClass}>
              {preset.units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                  {u.fractional && f.fractionalUnits ? " (عشري)" : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="السعر الأساسي">
            <input name="basePrice" inputMode="decimal" className={`${inputClass} ltr-value`} placeholder="0" />
          </Field>
          <Field label="التكلفة الأساسية">
            <input name="baseCost" inputMode="decimal" className={`${inputClass} ltr-value`} placeholder="0" />
          </Field>
        </div>

        {(f.serialTracking || f.lotTracking || f.kits) && (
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
        )}

        <div className="space-y-2 border-t border-ink-100 pt-4">
          <h3 className="text-sm font-semibold text-ink-700">خصائص {preset.nameAr}</h3>
          <AttributeFields preset={preset} level="template" />
        </div>
      </div>

      <FormStatus state={state} />
      <SubmitButton pending={pending}>إنشاء {preset.terminology.template}</SubmitButton>
    </form>
  );
}
