// إصدار "المستودع": بضائع مستودعية عامة — كراتين وطبليات ومستلزمات، بالقطعة أو الوزن أو الطول،
// مع تشغيلات وصلاحية وأرقام تسلسلية وأبعاد شحن. نفس النواة؛ مجرد إعداد قطاع.
import { FEATURE_FIELDS, UNITS } from "./shared";
import type { SectorPreset, UnitDef } from "./types";

const PALLET: UnitDef = { id: "pallet", label: "طبلية", fractional: false };

export const warehousePreset: SectorPreset = {
  id: "warehouse",
  nameAr: "المستودع",
  descriptionAr: "بضائع مستودعية عامة بالقطعة والكرتونة والطبلية والوزن، مع تشغيلات وصلاحية وأرقام تسلسلية وأبعاد شحن.",
  features: {
    variantMatrix: false,
    fractionalUnits: true,
    kits: true,
    serialTracking: true,
    lotTracking: true,
    warranty: true,
    expiry: true,
    shippingDimensions: true,
  },
  variantAxes: [],
  units: [UNITS.piece, UNITS.box, UNITS.carton, PALLET, UNITS.set, UNITS.kg, UNITS.meter, UNITS.liter],
  defaultUnit: "piece",
  fields: [
    { key: "manufacturer", label: "الشركة المصنّعة", type: "text", level: "template", maxLength: 60 },
    { key: "part_number", label: "رقم القطعة (MPN)", type: "text", level: "template", maxLength: 40 },
    { key: "storage", label: "ظروف التخزين", type: "enum", level: "template", options: [
      { value: "ambient", label: "عادية" },
      { value: "dry", label: "جافة" },
      { value: "cool", label: "مبرّدة" },
      { value: "hazmat", label: "مواد خطرة" },
    ] },
    { key: "pack_size", label: "عدد القطع في العبوة", type: "integer", level: "variant", min: 1, max: 100000 },
    { key: "size", label: "المقاس/الحجم", type: "text", level: "variant", maxLength: 40 },
    { key: "color", label: "اللون", type: "text", level: "variant", maxLength: 40 },
    ...FEATURE_FIELDS,
  ],
  terminology: {
    template: "صنف",
    templatePlural: "الأصناف",
    variant: "نسخة",
    variantPlural: "النسخ",
    sku: "رمز الصنف",
    stockItem: "وحدة",
  },
};
