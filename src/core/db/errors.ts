// ترجمة أخطاء PostgreSQL (بما فيها رموز W000x المخصصة في الترحيلات) إلى أخطاء نطاق واضحة.

export type DomainErrorCode =
  | "INSUFFICIENT_STOCK"
  | "TRACKING_VIOLATION"
  | "DIRECT_BALANCE_WRITE"
  | "LEDGER_IMMUTABLE"
  | "TENANT_MISMATCH"
  | "SECTOR_DISABLED"
  | "LOCATION_RULE"
  | "DUPLICATE_SERIAL"
  | "ALREADY_EXISTS"
  | "NOT_FOUND"
  | "PERMISSION_DENIED"
  | "LAST_OWNER"
  | "NOT_A_MEMBER"
  | "FORBIDDEN_ROLE"
  | "USER_NOT_FOUND"
  | "OPERATION_LEG"
  | "KIT_RULE"
  | "PLAN_LIMIT"
  | "ON_HOLD"
  | "RESERVED"
  | "FEATURE_DISABLED"
  | "DOCK_CONFLICT"
  | "PACK_RULE"
  | "TRIAL_EXPIRED"
  | "SUBSCRIPTION_INACTIVE"
  | "PERIOD_CLOSED"
  | "UNBALANCED_ENTRY"
  | "ACCOUNTING_RULE"
  | "JOURNAL_IMMUTABLE"
  | "ACCOUNT_BALANCE_WRITE"
  | "CUSTOM_FIELD_RULE"
  | "READ_ONLY_VIEW"
  | "VALIDATION";

export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
    readonly details?: unknown,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "DomainError";
  }
}

const SQLSTATE_MAP: Readonly<Record<string, DomainErrorCode>> = {
  W0001: "INSUFFICIENT_STOCK",
  W0002: "TRACKING_VIOLATION",
  W0003: "DIRECT_BALANCE_WRITE",
  W0004: "LEDGER_IMMUTABLE",
  W0005: "TENANT_MISMATCH",
  W0006: "SECTOR_DISABLED",
  W0007: "LOCATION_RULE",
  W0008: "LAST_OWNER",
  W0009: "NOT_A_MEMBER",
  W0010: "FORBIDDEN_ROLE",
  W0011: "USER_NOT_FOUND",
  W0012: "OPERATION_LEG",
  W0013: "KIT_RULE",
  W0014: "PLAN_LIMIT",
  W0015: "ON_HOLD",
  W0016: "RESERVED",
  W0017: "FEATURE_DISABLED",
  W0018: "DOCK_CONFLICT",
  W0019: "PACK_RULE",
  W0020: "TRIAL_EXPIRED",
  W0021: "SUBSCRIPTION_INACTIVE",
  // المحاسبة (0018)
  W0022: "PERIOD_CLOSED",
  W0023: "UNBALANCED_ENTRY",
  W0024: "ACCOUNTING_RULE",
  W0025: "JOURNAL_IMMUTABLE",
  W0026: "ACCOUNT_BALANCE_WRITE",
  W0027: "CUSTOM_FIELD_RULE",
  "25006": "READ_ONLY_VIEW", // كتابة داخل معاملة READ ONLY (viewerDatabase)
  "23505": "ALREADY_EXISTS",
  "23503": "NOT_FOUND",
  "42501": "PERMISSION_DENIED",
};

/** قيم رفضتها قاعدة البيانات نفسها: تُشرح لمن كتبها بدل «خطأ غير متوقع». */
const VALUE_ERRORS: Readonly<Record<string, string>> = {
  "22P02": "إحدى القيم غير صالحة. راجع الأرقام والاختيارات ثم أعد المحاولة",
  "22003": "رقم أكبر من المسموح. راجع الكميات والأسعار",
  "22007": "تاريخ غير صالح",
  "22008": "تاريخ غير صالح",
  "22001": "نص أطول من المسموح. اختصره ثم أعد المحاولة",
  "23502": "خانة مطلوبة فارغة. أكمل الخانات ثم أعد المحاولة",
  "23514": "قيمة خارج الحدود المسموحة. راجع الأرقام والنصوص التي كتبتها",
};

interface PgLikeError {
  code?: unknown;
  message?: unknown;
  constraint?: unknown;
}

export function translateDbError(error: unknown): unknown {
  if (error instanceof DomainError || typeof error !== "object" || error === null) return error;
  const e = error as PgLikeError;
  if (typeof e.code !== "string") return error;
  const message = typeof e.message === "string" ? e.message : "database error";

  if (e.code === "23514" && (e.constraint === "stock_items_serial_qty" || message.includes("stock_items_serial_qty"))) {
    return new DomainError("DUPLICATE_SERIAL", "الرقم التسلسلي موجود مسبقاً في المخزون", undefined, { cause: error });
  }
  const invalid = VALUE_ERRORS[e.code];
  if (invalid) return new DomainError("VALIDATION", invalid, { sqlstate: e.code, database: message }, { cause: error });
  const code = SQLSTATE_MAP[e.code];
  return code ? new DomainError(code, message, { sqlstate: e.code }, { cause: error }) : error;
}
