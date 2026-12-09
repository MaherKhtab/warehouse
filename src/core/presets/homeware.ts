// قطاع القطع المنزلية: ألوان كنسخ، أطقم (طقم صحون)، تشغيلات وصلاحية للمستهلكات، أبعاد شحن.
import { FEATURE_FIELDS, UNITS } from "./shared";
import type { SectorPreset } from "./types";

export const homewarePreset: SectorPreset = {
  id: "homeware",
  nameAr: "القطع المنزلية",
  descriptionAr: "أدوات منزلية ومطبخ وديكور، مع أطقم وأبعاد شحن وتشغيلات بصلاحية للمستهلكات.",
  features: {
    variantMatrix: true,
    fractionalUnits: false,
    kits: true,
    serialTracking: false,
    lotTracking: true,
    warranty: true,
    expiry: true,
    shippingDimensions: true,
  },
  variantAxes: ["color"],
  units: [UNITS.piece, UNITS.set, UNITS.box, UNITS.carton],
  defaultUnit: "piece",
  fields: [
    { key: "material", label: "المادة", type: "text", level: "template", required: true, maxLength: 60 },
    { key: "is_fragile", label: "قابل للكسر", type: "boolean", level: "template" },
    { key: "room", label: "الاستخدام", type: "enum", level: "template", options: [
      { value: "kitchen", label: "مطبخ" },
      { value: "bathroom", label: "حمام" },
      { value: "living", label: "صالة" },
      { value: "bedroom", label: "غرفة نوم" },
      { value: "outdoor", label: "خارجي" },
    ] },
    { key: "color", label: "اللون", type: "text", level: "variant", required: true, maxLength: 40 },
    { key: "dimensions", label: "أبعاد القطعة", type: "dimensions", level: "variant", unit: "سم" },
    ...FEATURE_FIELDS,
  ],
  terminology: {
    template: "منتج",
    templatePlural: "المنتجات",
    variant: "لون",
    variantPlural: "الألوان",
    sku: "رمز المنتج",
    stockItem: "قطعة",
  },
};
