// الأرقام كما يكتبها الناس: «١٢٫٥»، «50,000»، «۱۲». لوحة مفاتيح الهاتف العربية تكتب أرقاماً عربية،
// وقاعدة البيانات لا تفهم إلا اللاتينية. وحدة نقية واحدة للخادم والمتصفح حتى لا تُرفض قيمة صحيحة لشكل أرقامها.

/** أرقام عربية وفارسية ← لاتينية، والفاصلة العشرية العربية «٫» ← «.». لا يغيّر شيئاً آخر. */
export function latinDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".");
}

const ONLY_NUMBER_CHARS = /^[\d٠-٩۰-۹.,،٫٬:/%+\-()\s]+$/;

/** نص خانة عامة: يُقص، وما كان أرقاماً خالصة (هاتف، رقم فاتورة، باركود) يُكتب بأرقام لاتينية. الأسماء لا تُمس. */
export function fieldText(raw: string): string {
  const s = raw.trim();
  return ONLY_NUMBER_CHARS.test(s) ? latinDigits(s) : s;
}

/**
 * نص خانة رقمية بصيغة تقبلها قاعدة البيانات: «٥٠٬٠٠٠» و«50,000» ← «50000»، «12,5» و«١٢٫٥» ← «12.5».
 * ما ليس رقماً يعود كما كُتب (بأرقام لاتينية) ليرفضه التحقق برسالته.
 */
export function numberText(raw: string): string {
  let s = latinDigits(raw).replace(/[\s\u00a0\u200e\u200f\u061c٬]/g, "");
  if (/^[+-]?\d{1,3}(?:[,،]\d{3})+(?:\.\d+)?$/.test(s)) s = s.replace(/[,،]/g, "");
  else if (/^[+-]?\d+[,،]\d{1,2}$/.test(s)) s = s.replace(/[,،]/, ".");
  else if (/^[+-]?\d{1,3}(?:\.\d{3}){2,}$/.test(s)) s = s.replace(/\./g, ""); // 1.250.000
  if (/^[+-]?\.\d+$/.test(s)) s = s.replace(".", "0.");
  return s.replace(/^\+/, "").replace(/^(-?\d+)\.$/, "$1");
}

/** قيمة الخانة الرقمية، أو null إن كانت فارغة أو ليست رقماً. */
export function parseNumber(raw: string | null | undefined): number | null {
  const s = numberText(raw ?? "");
  return /^-?\d+(?:\.\d+)?$/.test(s) ? Number(s) : null;
}

/** خانات الأرقام في نماذج الموقع: تُقرأ بـ numberText حيثما وردت. */
export const NUMERIC_FIELDS: ReadonlySet<string> = new Set([
  "quantity", "counted", "expected", "expectedQty", "minQty", "maxQty", "capacity", "reorderPoint", "point", "factor", "count", "copies",
  "amount", "allocationAmount", "fromAmount", "toAmount", "unitPrice", "unitCost", "price", "priceUsd", "usdRate", "usd", "basePrice", "baseCost", "cost",
  "discount", "lineDiscount", "percent", "rate", "exchangeRate", "roundTo", "creditLimit", "paymentTermsDays", "debit", "credit", "fiscalYearStartMonth",
  "weightKg", "lengthCm", "widthCm", "heightCm", "baseRate", "perKg", "divisor", "transitDays", "storageUnitDay", "perReceiptLine",
  "perPickLine", "perPackage", "priority", "sortOrder", "duration", "days",
]);

/** قراءة خانة باسمها: رقمية أو عامة. */
export function readField(name: string, raw: string): string {
  return NUMERIC_FIELDS.has(name) ? numberText(raw) : fieldText(raw);
}

// ── لوحة المفاتيح العربية مع قارئ الباركود ──
// القارئ لوحة مفاتيح: إن كانت لغة الجهاز عربية كتب «لاخء-6040» بدل BOX-6040. نعيد كل حرف إلى زره.
const LAYOUT: Readonly<Record<string, string>> = {
  ض: "q", ص: "w", ث: "e", ق: "r", ف: "t", غ: "y", ع: "u", ه: "i", خ: "o", ح: "p", ش: "a", س: "s", ي: "d", ب: "f", ل: "g", ا: "h", ت: "j",
  ن: "k", م: "l", ئ: "z", ء: "x", ؤ: "c", ر: "v", ى: "n", ة: "m", ج: "[", د: "]", ك: ";", ط: "'", و: ",", ز: ".", ظ: "/", ذ: "`",
  // مع Shift (الأحرف الكبيرة)
  "َ": "Q", "ً": "W", "ُ": "E", "ٌ": "R", إ: "Y", "‘": "U", "÷": "I", "×": "O", "؛": "P", "ِ": "A", "ٍ": "S", "ـ": "J", "،": "K", "ّ": "~", "ْ": "X",
  أ: "H", آ: "N", "’": "M",
};

/** ما كان سيكتبه القارئ لو كانت لوحة المفاتيح إنجليزية، أو null إن لم يكن في النص حرف عربي. */
export function fixKeyboardLayout(text: string): string | null {
  if (!/[\u0600-\u06ff]/.test(text)) return null;
  const s = text.replace(/لا/g, "b").replace(/لآ/g, "B").replace(/لأ/g, "G").replace(/لإ/g, "T");
  let out = "";
  for (const ch of s) out += LAYOUT[ch] ?? latinDigits(ch);
  return /^[\x20-\x7e]+$/.test(out) ? out : null;
}
