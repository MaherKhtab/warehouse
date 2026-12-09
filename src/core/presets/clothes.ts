// قطاع الألبسة: مصفوفة مقاسات × ألوان، وحدات صحيحة فقط.
import { FEATURE_FIELDS, UNITS } from "./shared";
import type { SectorPreset } from "./types";

export const clothesPreset: SectorPreset = {
  id: "clothes",
  nameAr: "الألبسة",
  descriptionAr: "موديلات بمقاسات وألوان متعددة، تُدار كمصفوفة نسخ لكل موديل.",
  features: {
    variantMatrix: true,
    fractionalUnits: false,
    kits: false,
    serialTracking: false,
    lotTracking: false,
    warranty: false,
    expiry: false,
    shippingDimensions: false,
  },
  variantAxes: ["size", "color"],
  units: [UNITS.piece, UNITS.pair, UNITS.set],
  defaultUnit: "piece",
  fields: [
    {
      key: "gender",
      label: "الفئة",
      type: "enum",
      level: "template",
      required: true,
      options: [
        { value: "men", label: "رجالي" },
        { value: "women", label: "نسائي" },
        { value: "kids", label: "أطفال" },
        { value: "unisex", label: "للجنسين" },
      ],
    },
    {
      key: "season",
      label: "الموسم",
      type: "enum",
      level: "template",
      options: [
        { value: "summer", label: "صيفي" },
        { value: "winter", label: "شتوي" },
        { value: "all", label: "كل المواسم" },
      ],
    },
    { key: "fabric", label: "نوع القماش", type: "text", level: "template", maxLength: 80 },
    {
      key: "size",
      label: "المقاس",
      type: "enum",
      level: "variant",
      required: true,
      options: ["XS", "S", "M", "L", "XL", "XXL", "3XL"].map((s) => ({ value: s, label: s })),
    },
    { key: "color", label: "اللون", type: "text", level: "variant", required: true, maxLength: 40 },
    ...FEATURE_FIELDS,
  ],
  terminology: {
    template: "موديل",
    templatePlural: "الموديلات",
    variant: "مقاس/لون",
    variantPlural: "المقاسات والألوان",
    sku: "رمز القطعة",
    stockItem: "قطعة",
  },
};
