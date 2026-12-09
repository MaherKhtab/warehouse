// أنواع نظام الإعدادات القطاعية (Presets).
// القطاع لا يملك منطق مخزون خاصاً؛ هو مجرد إعداد: حقول مفعّلة/مخفية + مصطلحات + وحدات.

export type SectorId = "clothes" | "tools" | "homeware" | "warehouse";

/** أعلام الميزات التي تُظهر/تخفي حقولاً وسلوكيات على نفس النواة. */
export type FeatureKey =
  | "variantMatrix" // مصفوفة نسخ (مقاس × لون ...)
  | "fractionalUnits" // كميات عشرية (متر، كغ)
  | "kits" // أطقم وتجميع
  | "serialTracking" // أرقام تسلسلية
  | "lotTracking" // تشغيلات
  | "warranty" // ضمان
  | "expiry" // صلاحية
  | "shippingDimensions"; // أبعاد ووزن الشحن

export type FeatureFlags = Readonly<Record<FeatureKey, boolean>>;

/** المستوى الذي يُخزَّن فيه الحقل: قالب المنتج أم النسخة. */
export type FieldLevel = "template" | "variant";

export type FieldType = "text" | "number" | "integer" | "boolean" | "date" | "enum" | "dimensions";

export interface FieldOption {
  readonly value: string;
  readonly label: string;
}

export interface FieldDef {
  readonly key: string;
  readonly label: string;
  readonly type: FieldType;
  readonly level: FieldLevel;
  readonly required?: boolean;
  /** وحدة العرض (سم، واط، شهر...). */
  readonly unit?: string;
  readonly min?: number;
  readonly max?: number;
  readonly maxLength?: number;
  readonly options?: readonly FieldOption[];
  /** إن وُجد: الحقل لا يظهر إلا إذا كانت الميزة مفعّلة للقطاع. */
  readonly feature?: FeatureKey;
}

export interface UnitDef {
  readonly id: string;
  readonly label: string;
  readonly fractional: boolean;
}

export interface Terminology {
  readonly template: string;
  readonly templatePlural: string;
  readonly variant: string;
  readonly variantPlural: string;
  readonly sku: string;
  readonly stockItem: string;
}

export interface SectorPreset {
  readonly id: SectorId;
  readonly nameAr: string;
  readonly descriptionAr: string;
  readonly features: FeatureFlags;
  /** مفاتيح حقول النسخة التي تُولِّد مصفوفة النسخ (عند تفعيل variantMatrix). */
  readonly variantAxes: readonly string[];
  readonly units: readonly UnitDef[];
  readonly defaultUnit: string;
  readonly fields: readonly FieldDef[];
  readonly terminology: Terminology;
}

/** قيمة الأبعاد بالسنتيمتر. */
export interface Dimensions {
  readonly length: number;
  readonly width: number;
  readonly height: number;
}

export type AttributeValue = string | number | boolean | Dimensions;
export type Attributes = Readonly<Record<string, AttributeValue>>;
