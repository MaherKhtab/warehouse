// العملات: الليرة السورية افتراضياً، وأي عملة ISO 4217 يختارها المتجر عند التفعيل.
// خانات العملة مطابقة لـ app.acc_currency_decimals في 0018 (اختبار يتحقق من التطابق).

export const DEFAULT_BASE_CURRENCY = "SYP";

const THREE_DECIMALS: ReadonlySet<string> = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);
const ZERO_DECIMALS: ReadonlySet<string> = new Set(["JPY", "KRW", "VND", "CLP", "ISK", "UGX", "XAF", "XOF", "PYG", "RWF"]);

/** عدد الخانات العشرية المسموحة للعملة. */
export function currencyDecimals(code: string): number {
  if (THREE_DECIMALS.has(code)) return 3;
  if (ZERO_DECIMALS.has(code)) return 0;
  return 2;
}

export function isCurrencyCode(v: unknown): v is string {
  return typeof v === "string" && /^[A-Z]{3}$/.test(v);
}

/** العملات الشائعة لعملاء كايروس (للقوائم في الواجهة؛ يُقبل أي رمز ISO آخر). */
export const COMMON_CURRENCIES: readonly { code: string; name: string }[] = [
  { code: "SYP", name: "الليرة السورية" },
  { code: "USD", name: "الدولار الأمريكي" },
  { code: "EUR", name: "اليورو" },
  { code: "TRY", name: "الليرة التركية" },
  { code: "SAR", name: "الريال السعودي" },
  { code: "AED", name: "الدرهم الإماراتي" },
  { code: "JOD", name: "الدينار الأردني" },
  { code: "LBP", name: "الليرة اللبنانية" },
  { code: "IQD", name: "الدينار العراقي" },
  { code: "EGP", name: "الجنيه المصري" },
  { code: "KWD", name: "الدينار الكويتي" },
];

export function currencyName(code: string): string {
  return COMMON_CURRENCIES.find((c) => c.code === code)?.name ?? code;
}

/** اسم العملة بعد رقم: «140 ليرة سورية» لا «140 الليرة السورية». */
export function currencyUnit(code: string): string {
  return currencyName(code).replace(/(^|\s)ال/g, "$1");
}

const SHORT: Readonly<Record<string, string>> = {
  SYP: "ل.س", USD: "$", EUR: "€", TRY: "ل.ت", SAR: "ر.س", AED: "د.إ", JOD: "د.أ", LBP: "ل.ل", IQD: "د.ع", EGP: "ج.م", KWD: "د.ك", QAR: "ر.ق", BHD: "د.ب", OMR: "ر.ع",
};

/** رمز العملة كما يكتبه الناس بجانب المبلغ: «ل.س» لا SYP. */
export function currencyShort(code: string): string {
  return SHORT[code] ?? code;
}

/** "usd " → "USD"، أو null لرمز غير صالح. */
export function normalizeCurrency(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim().toUpperCase();
  return isCurrencyCode(v) ? v : null;
}
