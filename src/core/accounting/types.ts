// أنواع وحدة المحاسبة — وحدة نقية بلا اعتماد على قاعدة البيانات (تُستخدم في الخادم والواجهة).

export const ACCOUNT_TYPES = ["asset", "liability", "equity", "income", "expense"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_TYPE_LABELS: Readonly<Record<AccountType, string>> = {
  asset: "الأصول",
  liability: "الخصوم",
  equity: "حقوق الملكية",
  income: "الإيرادات",
  expense: "المصروفات",
};

/** طبيعة رصيد الحساب: مدين (الأصول والمصروفات والحسابات المقابلة لها) أو دائن. */
export type NormalSide = "debit" | "credit";

export type CashKind = "cash" | "bank";

/** مستوى الواجهة لكل متجر: يخفي التعقيد عن المستخدم البسيط ويظهره للعميل المتوسط والكبير. */
export const UI_LEVELS = ["basic", "standard", "advanced"] as const;
export type UiLevel = (typeof UI_LEVELS)[number];

export const UI_LEVEL_LABELS: Readonly<Record<UiLevel, string>> = {
  basic: "بسيط",
  standard: "متوسط",
  advanced: "متقدم",
};

export function isUiLevel(v: unknown): v is UiLevel {
  return typeof v === "string" && (UI_LEVELS as readonly string[]).includes(v);
}

/** مصدر القيد (مطابق لقيد CHECK في acc_journal_entries). */
export type EntrySource =
  | "manual"
  | "reversal"
  | "opening"
  | "stock_movement"
  | "invoice"
  | "voucher"
  | "closing"
  | "cheque"
  | "exchange"
  | "revaluation";

export const ENTRY_SOURCE_LABELS: Readonly<Record<EntrySource, string>> = {
  manual: "قيد يدوي",
  reversal: "قيد عكسي",
  opening: "قيد افتتاحي",
  stock_movement: "حركة مخزون",
  invoice: "فاتورة",
  voucher: "سند",
  closing: "قيد إقفال",
  cheque: "شيك",
  exchange: "تحويل وصرافة",
  revaluation: "إعادة تقييم عملة",
};

/** مفاتيح حسابات النظام في الشجرة الافتراضية (app.acc_bootstrap_tenant). */
export const SYSTEM_ACCOUNT_KEYS = [
  "assets",
  "current_assets",
  "cash_boxes",
  "cash",
  "banks",
  "receivable",
  "inventory",
  "inventory_transit",
  "tax_input",
  "fixed_assets",
  "liabilities",
  "current_liabilities",
  "payable",
  "grni",
  "tax_output",
  "equity",
  "capital",
  "opening_balance",
  "retained_earnings",
  "income",
  "sales",
  "sales_returns",
  "sales_discount",
  "purchase_discount",
  "inventory_gain",
  "other_income",
  "expenses",
  "cogs",
  "inventory_loss",
  "scrap_loss",
  "purchase_price_variance",
  "fx_difference",
  "general_expense",
  "cheques_receivable",
  "cheques_payable",
] as const;
export type SystemAccountKey = (typeof SYSTEM_ACCOUNT_KEYS)[number];
