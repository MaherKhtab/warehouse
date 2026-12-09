// حقول ووحدات مشتركة تُعرَّف مرة واحدة وتُفعَّل لكل قطاع عبر أعلام الميزات.
import type { FieldDef, UnitDef } from "./types";

export const UNITS = {
  piece: { id: "piece", label: "قطعة", fractional: false },
  pair: { id: "pair", label: "زوج", fractional: false },
  set: { id: "set", label: "طقم", fractional: false },
  box: { id: "box", label: "علبة", fractional: false },
  carton: { id: "carton", label: "كرتونة", fractional: false },
  meter: { id: "meter", label: "متر", fractional: true },
  kg: { id: "kg", label: "كيلوغرام", fractional: true },
  liter: { id: "liter", label: "لتر", fractional: true },
} as const satisfies Record<string, UnitDef>;

/** حقول عامة مرتبطة بميزات؛ تظهر فقط في القطاعات التي تفعّل الميزة. */
export const FEATURE_FIELDS: readonly FieldDef[] = [
  {
    key: "warranty_months",
    label: "مدة الضمان",
    type: "integer",
    level: "template",
    unit: "شهر",
    min: 0,
    max: 120,
    feature: "warranty",
  },
  {
    key: "shelf_life_days",
    label: "مدة الصلاحية",
    type: "integer",
    level: "template",
    unit: "يوم",
    min: 1,
    max: 3650,
    feature: "expiry",
  },
  {
    key: "shipping_dimensions",
    label: "أبعاد الشحن",
    type: "dimensions",
    level: "variant",
    unit: "سم",
    feature: "shippingDimensions",
  },
  {
    key: "shipping_weight_kg",
    label: "وزن الشحن",
    type: "number",
    level: "variant",
    unit: "كغ",
    min: 0,
    max: 10000,
    feature: "shippingDimensions",
  },
];
