// نموذج المعرض ثلاثي الأبعاد (بلا اعتمادات): شكل القطعة ولونها يُستنتجان من بيانات الكتالوج نفسها،
// فالمعرض في لوحة التحكم يعرض أصناف الزبون الحقيقية بأسعارها وألوانها — لا صوراً مختلقة.

export type ShowcaseShape = "pot" | "pan" | "plate" | "cup" | "jar" | "vase" | "kettle" | "blender" | "set";

export interface ShowcaseItem {
  sku: string;
  name: string;
  category: string;
  price: string;
  shape: ShowcaseShape;
  swatches: string[];
  colors: string[];
  serial: boolean;
  warrantyMonths: number | null;
}

/** كلمات تدل على الشكل (أول تطابق يفوز؛ الأطقم والأجهزة أولاً لأنها الأدق). */
const SHAPE_WORDS: readonly [ShowcaseShape, RegExp][] = [
  ["set", /طقم|أطقم|سفرة/],
  ["kettle", /غلاي|إبريق|ابريق|كتل/],
  ["blender", /خلاط|محضر|عصار|مطحن/],
  ["pan", /مقلا|صاج|طاوة/],
  ["pot", /طنجر|قدر|حلّة|حلة|طاجن/],
  ["cup", /كوب|فنجان|فناجين|مج\b|كاس|كأس/],
  ["plate", /صحن|صحون|طبق|أطباق|صينية/],
  ["vase", /مزهري|فازة|ديكور|تحف/],
  ["jar", /علب|برطمان|حافظ|منظف|عبوة|وعاء/],
];

type ShapeInput = { name: string; category?: string | null; isKit?: boolean; trackSerial?: boolean };

/** الشكل المستنتج بثقة من الكلمات (أو null إن لم تدل الكلمات على شكل معروف). */
export function knownShape(input: ShapeInput): ShowcaseShape | null {
  if (input.isKit) return "set";
  // الاسم أولاً: «مصباح» في تصنيف «المطبخ» ليس قِدراً
  for (const text of [input.name, input.category ?? ""]) {
    for (const [shape, re] of SHAPE_WORDS) if (re.test(text)) return shape;
  }
  return null;
}

export function inferShape(input: ShapeInput): ShowcaseShape {
  return knownShape(input) ?? (input.trackSerial ? "kettle" : "jar");
}

const COLOR_WORDS: readonly [RegExp, string][] = [
  [/فيروز/, "#3f9c9a"],
  [/رمل/, "#c9a27a"],
  [/بيج|كريم/, "#d9c3a5"],
  [/ذهب/, "#c9a24a"],
  [/فض|ستانلس|معدن/, "#c9ced4"],
  [/رماد/, "#6b6f76"],
  [/أسود|اسود/, "#2b2a2e"],
  [/أبيض|ابيض/, "#f7f3ec"],
  [/أحمر|احمر/, "#b53a2f"],
  [/وردي|زهري/, "#e8a0a8"],
  [/أزرق|ازرق|كحلي/, "#2f5d8c"],
  [/أخضر|اخضر|زيتي/, "#5d7f4f"],
  [/أصفر|اصفر|ليمون/, "#f2c94c"],
  [/برتقال/, "#e0884f"],
  [/بني|خشب/, "#7a4f2e"],
  [/شفاف|زجاج/, "#cfe6ea"],
];

/** لون عرض تقريبي من اسم اللون العربي (أو رمادي أزرق محايد إن لم يُعرف). */
export function colorSwatch(color: string | null | undefined): string {
  if (!color) return "#8f9db3";
  for (const [re, hex] of COLOR_WORDS) if (re.test(color)) return hex;
  return "#8f9db3";
}
