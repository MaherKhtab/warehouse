"use client";
// معاينة مصفوفة النسخ في صفحة التهيئة (بدون حفظ).
import type { SectorPreset } from "@/core/presets";
import { MatrixEditor } from "@/components/catalog/MatrixEditor";

export function MatrixPreview({ preset }: { preset: SectorPreset }) {
  if (!preset.features.variantMatrix) {
    return (
      <p className="rounded-xl border border-dashed border-ink-300 p-4 text-sm text-ink-500">
        مصفوفة النسخ غير مفعّلة في قطاع {preset.nameAr}؛ تُضاف كل {preset.terminology.variant} يدوياً.
      </p>
    );
  }
  return (
    <section className="rounded-xl border border-ink-200 bg-white p-4">
      <MatrixEditor preset={preset} />
    </section>
  );
}
