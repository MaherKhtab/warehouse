// قطاع القطع المنزلية والكهربائيات الصغيرة: ألوان وسعات كنسخ، أطقم (طقم صحون/طناجر)،
// أجهزة بأرقام تسلسلية وكفالة، تشغيلات وصلاحية للمستهلكات، وأبعاد شحن.
import { FEATURE_FIELDS, UNITS } from "./shared";
import type { SectorPreset } from "./types";

export const homewarePreset: SectorPreset = {
  id: "homeware",
  nameAr: "القطع والأدوات المنزلية",
  descriptionAr: "أدوات منزلية ومطبخ وديكور وكهربائيات صغيرة، مع أطقم، وأجهزة بأرقام تسلسلية وكفالة، وأبعاد شحن.",
  features: {
    variantMatrix: true,
    fractionalUnits: false,
    kits: true,
    serialTracking: true,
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
      { value: "appliance", label: "أجهزة كهربائية" },
    ] },
    { key: "brand", label: "العلامة التجارية", type: "text", level: "template", maxLength: 60 },
    { key: "power_watts", label: "القدرة", type: "number", level: "template", unit: "واط", min: 0, max: 10000 },
    { key: "color", label: "اللون", type: "text", level: "variant", required: true, maxLength: 40 },
    { key: "capacity", label: "السعة أو المقاس", type: "text", level: "variant", maxLength: 40 },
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
