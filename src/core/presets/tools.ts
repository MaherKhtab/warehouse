// قطاع العدد والأدوات: وحدات عشرية (كابلات بالمتر)، أطقم، أرقام تسلسلية، ضمان.
import { FEATURE_FIELDS, UNITS } from "./shared";
import type { SectorPreset } from "./types";

export const toolsPreset: SectorPreset = {
  id: "tools",
  nameAr: "العدد والأدوات",
  descriptionAr: "عدد كهربائية ويدوية بأرقام تسلسلية وضمان، ومواد تُباع بالمتر أو الوزن، وأطقم عدد.",
  features: {
    variantMatrix: false,
    fractionalUnits: true,
    kits: true,
    serialTracking: true,
    lotTracking: false,
    warranty: true,
    expiry: false,
    shippingDimensions: false,
  },
  variantAxes: [],
  units: [UNITS.piece, UNITS.set, UNITS.box, UNITS.meter, UNITS.kg],
  defaultUnit: "piece",
  fields: [
    { key: "model_number", label: "رقم الموديل", type: "text", level: "template", maxLength: 60 },
    {
      key: "power_source",
      label: "مصدر الطاقة",
      type: "enum",
      level: "template",
      options: [
        { value: "electric", label: "كهربائي" },
        { value: "battery", label: "بطارية" },
        { value: "manual", label: "يدوي" },
        { value: "pneumatic", label: "هوائي" },
      ],
    },
    { key: "voltage", label: "الجهد", type: "number", level: "template", unit: "فولت", min: 0, max: 1000 },
    { key: "power_watts", label: "القدرة", type: "number", level: "template", unit: "واط", min: 0, max: 100000 },
    { key: "size_mm", label: "القياس", type: "number", level: "variant", unit: "مم", min: 0, max: 100000 },
    { key: "material", label: "المادة", type: "text", level: "variant", maxLength: 60 },
    { key: "pack_count", label: "عدد القطع في العبوة", type: "integer", level: "variant", min: 1, max: 100000 },
    ...FEATURE_FIELDS,
  ],
  terminology: {
    template: "صنف",
    templatePlural: "الأصناف",
    variant: "قياس",
    variantPlural: "القياسات",
    sku: "رمز الصنف",
    stockItem: "وحدة",
  },
};
