"use client";
// معاينة نموذج المنتج في صفحة التهيئة — يعيد استخدام AttributeFields نفسه المستخدم في الكتالوج.
import type { SectorPreset } from "@/core/presets";
import { AttributeFields } from "@/components/catalog/AttributeFields";

export function AttributeForm({ preset }: { preset: SectorPreset }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="space-y-4 rounded-xl border border-ink-200 bg-white p-4">
        <h3 className="font-semibold">بيانات {preset.terminology.template}</h3>
        <AttributeFields preset={preset} level="template" name="template-preview" showPreview />
      </section>
      <section className="space-y-4 rounded-xl border border-ink-200 bg-white p-4">
        <h3 className="font-semibold">بيانات {preset.terminology.variant}</h3>
        <AttributeFields preset={preset} level="variant" name="variant-preview" showPreview />
      </section>
    </div>
  );
}
