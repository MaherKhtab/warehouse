// سجل القطاعات + أدوات اشتقاق الحقول الفعّالة وأعلام القالب.
// لإضافة قطاع جديد: ملف preset جديد + إضافته هنا. لا تغيير في قاعدة البيانات أو منطق المخزون.
import { clothesPreset } from "./clothes";
import { homewarePreset } from "./homeware";
import { toolsPreset } from "./tools";
import { warehousePreset } from "./warehouse";
import type { FeatureKey, FieldDef, FieldLevel, SectorId, SectorPreset, UnitDef } from "./types";

export * from "./types";
export { validateAttributes } from "./validate";
export type { AttributeIssue, ValidationResult } from "./validate";
export { buildVariantMatrix } from "./matrix";
export type { MatrixVariant } from "./matrix";

export const PRESETS: Readonly<Record<SectorId, SectorPreset>> = {
  clothes: clothesPreset,
  tools: toolsPreset,
  homeware: homewarePreset,
  warehouse: warehousePreset,
};

export const SECTOR_IDS = Object.keys(PRESETS) as readonly SectorId[];

export const FEATURE_LABELS: Readonly<Record<FeatureKey, string>> = {
  variantMatrix: "مصفوفة النسخ (مقاس × لون)",
  fractionalUnits: "وحدات عشرية (متر / كغ)",
  kits: "الأطقم والتجميع",
  serialTracking: "الأرقام التسلسلية",
  lotTracking: "التشغيلات (Lot)",
  warranty: "الضمان",
  expiry: "الصلاحية",
  shippingDimensions: "أبعاد ووزن الشحن",
};

export function isSectorId(value: unknown): value is SectorId {
  return typeof value === "string" && Object.hasOwn(PRESETS, value);
}

export function getPreset(id: SectorId): SectorPreset {
  return PRESETS[id];
}

/** الحقول الظاهرة فعلاً: حقول المستوى المطلوب التي لا تتبع ميزة معطّلة. */
export function getActiveFields(preset: SectorPreset, level?: FieldLevel): readonly FieldDef[] {
  return preset.fields.filter(
    (f) => (level === undefined || f.level === level) && (f.feature === undefined || preset.features[f.feature]),
  );
}

/** الحقول المخفية بسبب ميزة معطّلة (للعرض في صفحة التهيئة). */
export function getHiddenFields(preset: SectorPreset): readonly FieldDef[] {
  return preset.fields.filter((f) => f.feature !== undefined && !preset.features[f.feature]);
}

export function getUnit(preset: SectorPreset, unitId: string): UnitDef | undefined {
  return preset.units.find((u) => u.id === unitId);
}

export interface TemplateFlagInput {
  readonly unit: string;
  readonly trackSerial?: boolean;
  readonly trackLot?: boolean;
  readonly isKit?: boolean;
}

export interface TemplateFlags {
  readonly unit: string;
  readonly allowFractional: boolean;
  readonly trackSerial: boolean;
  readonly trackLot: boolean;
  readonly isKit: boolean;
}

/** يحوّل اختيارات المستخدم إلى أعلام قالب مسموحة وفق القطاع، أو يعيد أسباب الرفض. */
export function resolveTemplateFlags(
  preset: SectorPreset,
  input: TemplateFlagInput,
): { ok: true; flags: TemplateFlags } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const unit = getUnit(preset, input.unit);
  if (!unit) errors.push(`الوحدة "${input.unit}" غير متاحة في قطاع ${preset.nameAr}`);
  if (input.trackSerial && !preset.features.serialTracking) errors.push("التتبع التسلسلي غير مفعّل لهذا القطاع");
  if (input.trackLot && !preset.features.lotTracking) errors.push("تتبع التشغيلات غير مفعّل لهذا القطاع");
  if (input.isKit && !preset.features.kits) errors.push("الأطقم غير مفعّلة لهذا القطاع");

  const allowFractional = Boolean(unit?.fractional && preset.features.fractionalUnits);
  if (input.trackSerial && allowFractional) errors.push("لا يمكن الجمع بين التتبع التسلسلي والوحدات العشرية");
  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    flags: {
      unit: input.unit,
      allowFractional,
      trackSerial: Boolean(input.trackSerial),
      trackLot: Boolean(input.trackLot),
      isKit: Boolean(input.isKit),
    },
  };
}
