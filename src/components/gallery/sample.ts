// مثال كل مهنة بتسميات خاناتها الحقيقية (من التخصيص نفسه، لا نصاً مكتوباً هنا): للبطاقة المتحركة ولصور الغلاف.
import { resolveForm, type FormId } from "@/core/customization";
import { customizationOf } from "@/core/customization-snapshot";
import { getPreset } from "@/core/presets";
import type { GalleryTemplate } from "@/core/template-gallery";

export interface SampleField {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly unit: string | null;
  /** خانة نعم/لا: تُرسم مؤشَّرة. */
  readonly checked: boolean;
  readonly required: boolean;
  /** لا تظهر إلا بشرط: هي ما يميّز نظامنا، فتُبرز. */
  readonly conditional: boolean;
}

export function sampleOf(t: GalleryTemplate): SampleField[] {
  const c = customizationOf(t.snapshot);
  return t.sample.map(([key, value]) => {
    const [form, id] = key.split("/") as [FormId, string];
    const f = resolveForm(form, [getPreset(t.sector)], c).find((x) => x.id === id);
    if (!f) throw new Error(`${t.id}: لا خانة ${key}`);
    return { key, label: f.label, value, unit: f.def?.unit ?? null, checked: f.def?.type === "boolean", required: f.required, conditional: f.custom?.rules?.when !== undefined };
  });
}

/** أبرز ثلاث خانات في المهنة (الإلزامية أولاً)، لسطرها في القائمة. */
export function signatureOf(t: GalleryTemplate): string[] {
  const own = sampleOf(t).filter((f) => !f.key.includes("/core:") && !f.checked);
  return [...own.filter((f) => f.required), ...own.filter((f) => !f.required)].slice(0, 3).map((f) => f.label);
}
