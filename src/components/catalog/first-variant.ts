// النسخة الأولى داخل نموذج الصنف: ما يُسأل هنا من خاناتها بتخصيص المتجر، وما يُلزمها به المتجر ولا يُسأل هنا.
import { resolveForm, visibleFields, type ResolvedField, type TenantCustomization } from "@/core/customization";
import type { SectorPreset } from "@/core/presets";

const ASKED = ["attr:color", "attr:capacity"];

/** missing: أسماء خانات إلزامية لا تُسأل هنا (المقاس في قالب الألبسة). لا نسخة بلاها، فتُضاف النسخ من صفحة الصنف. */
export function firstVariant(preset: SectorPreset, c: TenantCustomization): { ask: ResolvedField[]; missing: string[] } {
  const fields = visibleFields(resolveForm("variant", [preset], c));
  const ask = preset.features.variantMatrix ? fields.filter((f) => ASKED.includes(f.id) && f.def?.type === "text") : [];
  const here = new Set(["core:sku", "core:barcode", ...ask.map((f) => f.id)]);
  return { ask, missing: fields.filter((f) => f.required && !here.has(f.id)).map((f) => f.label) };
}
