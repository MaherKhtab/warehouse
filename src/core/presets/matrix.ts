// توليد مصفوفة النسخ (مثلاً مقاس × لون) من محاور القطاع.
import type { Attributes, SectorPreset } from "./types";

export interface MatrixVariant {
  readonly sku: string;
  readonly attributes: Attributes;
}

/** جزء SKU آمن: أحرف لاتينية/أرقام، وإلا رمز المحور + الترتيب (مثل: C2 للون عربي). */
function skuPart(axis: string, value: string, index: number): string {
  const ascii = value.normalize("NFKD").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return ascii.length > 0 ? ascii.slice(0, 8) : `${axis.charAt(0).toUpperCase()}${index + 1}`;
}

/**
 * ينتج الضرب الديكارتي لقيم المحاور. القيم المكررة والفارغة تُتجاهل.
 * يرمي خطأً إذا لم تكن المصفوفة مفعّلة أو نقص محور.
 */
export function buildVariantMatrix(
  preset: SectorPreset,
  baseSku: string,
  axisValues: Readonly<Record<string, readonly string[]>>,
): MatrixVariant[] {
  if (!preset.features.variantMatrix || preset.variantAxes.length === 0) {
    throw new Error(`مصفوفة النسخ غير مفعّلة في قطاع ${preset.nameAr}`);
  }
  const base = baseSku.trim().toUpperCase();
  if (base.length === 0) throw new Error("الرمز الأساسي مطلوب");

  let combos: { parts: string[]; attributes: Record<string, string> }[] = [{ parts: [base], attributes: {} }];
  for (const axis of preset.variantAxes) {
    const values = [...new Set((axisValues[axis] ?? []).map((v) => v.trim()).filter(Boolean))];
    if (values.length === 0) {
      const label = preset.fields.find((f) => f.level === "variant" && f.key === axis)?.label ?? axis;
      throw new Error(`"${label}" يحتاج قيمة واحدة على الأقل`);
    }
    combos = combos.flatMap((c) =>
      values.map((v, i) => ({
        parts: [...c.parts, skuPart(axis, v, i)],
        attributes: { ...c.attributes, [axis]: v },
      })),
    );
  }
  return combos.map((c) => ({ sku: c.parts.join("-"), attributes: c.attributes }));
}
