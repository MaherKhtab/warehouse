// تنفيذ حركة قادمة من الطابور المحلي على الخادم.
// لا يثق بأي شيء من العميل: يعيد التحقق من كل الحقول، ويطابق المستخدم والمتجر مع الجلسة الموثّقة،
// ثم يمرر idempotency_key الأصلي لخدمة المخزون فلا تتكرر الحركة مهما أُعيد إرسالها.
// وحدة بلا اعتماد على Next (قابلة للاختبار على PostgreSQL حقيقي).
import { domainErrorMessage } from "@/core/db/error-messages";
import { DomainError, type DomainErrorCode } from "@/core/db/errors";
import type { Database } from "@/core/db/types";
import {
  issueStock,
  receiveStock,
  recordCount,
  returnFromCustomer,
  transferStock,
} from "@/core/services/inventory";
import type { MemberRole } from "@/core/roles";
import { numberText, parseNumber, readField } from "@/lib/numbers";
import { ensureQuickItems, ensureSaleLocation, learnPrices } from "@/core/services/quick-sale";
import { postInvoice } from "@/core/services/accounting/documents";
import { WAREHOUSE_TZ, zonedDay } from "@/core/time";
import { MOVEMENT_KINDS, type FreshItem, type MovementPayload, type OutboxMovementKind, type SalePayload, type SyncResult } from "@/lib/offline/types";

export interface SyncContext {
  db: Database;
  tenantId: string;
  userId: string;
  role: MemberRole;
  /** ميزة المحاسبة مفتوحة لهذا المتجر (البيع فاتورة). */
  accounting?: boolean;
}

export interface QueuedMovementInput {
  idempotencyKey: string;
  userId: string;
  tenantId: string;
  payload: MovementPayload | SalePayload;
}

const KEY_RE = /^[A-Za-z0-9_.:-]{8,128}$/;
const MAX_FIELD = 200;
const OPTIONAL_FIELDS = [
  "locationId",
  "fromLocationId",
  "toLocationId",
  "quantity",
  "counted",
  "lotCode",
  "serialNumber",
  "expiresOn",
  "unitCost",
  "reference",
  "note",
] as const;

/** أخطاء نهائية: تحتاج تدخل المستخدم، ولا تُعاد تلقائياً. */
const PERMANENT: ReadonlySet<DomainErrorCode> = new Set<DomainErrorCode>([
  "VALIDATION",
  "INSUFFICIENT_STOCK",
  "ON_HOLD",
  "RESERVED",
  "FEATURE_DISABLED",
  "TRIAL_EXPIRED",
  "TRACKING_VIOLATION",
  "DUPLICATE_SERIAL",
  "SECTOR_DISABLED",
  "LOCATION_RULE",
  "NOT_FOUND",
  "FORBIDDEN_ROLE",
  "NOT_A_MEMBER",
  "TENANT_MISMATCH",
  "PERMISSION_DENIED",
  "ALREADY_EXISTS",
  "DIRECT_BALANCE_WRITE",
  "LEDGER_IMMUTABLE",
  "ACCOUNTING_RULE",
  "PERIOD_CLOSED",
  "UNBALANCED_ENTRY",
]);

function isKind(v: unknown): v is OutboxMovementKind {
  return typeof v === "string" && (MOVEMENT_KINDS as readonly string[]).includes(v);
}

function rejected(code: string, message: string): SyncResult {
  return { status: "rejected", error: { code, message } };
}

/** خانات قسم القطعة كما كُتبت وقت البيع: نصوص قصيرة، ويتحقق منها حفظ الصنف. */
function parseCustom(v: unknown): Record<string, string> | undefined {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined;
  const pairs = Object.entries(v as Record<string, unknown>).slice(0, 40).filter((p): p is [string, string] => /^[a-z][a-z0-9_]{1,40}$/.test(p[0]) && typeof p[1] === "string" && p[1].trim() !== "" && p[1].length <= MAX_FIELD);
  return pairs.length ? Object.fromEntries(pairs.map(([k, x]) => [k, x.trim()])) : undefined;
}

function parseFresh(v: unknown): FreshItem | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const o = v as Record<string, unknown>;
  const str = (x: unknown) => (typeof x === "string" && x.length <= MAX_FIELD ? x.trim() : "");
  return str(o.name) ? { name: str(o.name), barcode: str(o.barcode) || undefined, priceUsd: numberText(str(o.priceUsd)) || undefined, usdRate: numberText(str(o.usdRate)) || undefined, partNumber: str(o.partNumber) || undefined, custom: parseCustom(o.custom) } : undefined;
}

/** سلة بيع كما حفظها الجهاز، أو null إن كان شكلها غير صالح. المبالغ والأصناف يتحقق منها ترحيل الفاتورة نفسه. */
function parseSale(p: Record<string, unknown>): SalePayload | null {
  const str = (v: unknown) => (typeof v === "string" && v.length <= MAX_FIELD ? v.trim() : "");
  if (!Array.isArray(p.lines) || p.lines.length === 0 || p.lines.length > 300) return null;
  const lines = p.lines.map((l: unknown) => {
    const o = (typeof l === "object" && l !== null ? l : {}) as Record<string, unknown>;
    return { variantId: str(o.variantId), quantity: numberText(str(o.quantity)), unitPrice: numberText(str(o.unitPrice)), serialNumber: str(o.serialNumber) || undefined, fresh: o.variantId ? undefined : parseFresh(o.fresh) };
  });
  if (lines.some((l) => !(l.variantId || l.fresh) || !l.quantity || !l.unitPrice)) return null;
  return {
    kind: "sale",
    paymentMode: p.paymentMode === "credit" ? "credit" : "cash",
    locationId: str(p.locationId),
    cashAccountId: str(p.cashAccountId) || undefined,
    partyId: str(p.partyId) || undefined,
    discount: numberText(str(p.discount)) || undefined,
    soldOn: str(p.soldOn),
    lines,
  };
}

const DAY_MS = 86_400_000;
/** يوم البيع كما سجّله الجهاز إن كان خلال الشهر الماضي؛ وإلا (ساعة جهاز خاطئة) فاليوم. */
function saleDay(soldOn: string): string {
  const today = zonedDay(new Date(), WAREHOUSE_TZ);
  const age = (Date.parse(today) - Date.parse(soldOn)) / DAY_MS;
  return /^\d{4}-\d{2}-\d{2}$/.test(soldOn) && age >= 0 && age <= 31 ? soldOn : today;
}

async function executeSale(ctx: SyncContext, key: string, p: SalePayload): Promise<SyncResult> {
  // البيع الفوري: ما كُتب باسمه وسعره يُحفظ صنفاً أولاً. إعادة الإرسال تجده باسمه فلا يتكرر.
  const fresh = p.lines.filter((l) => l.fresh);
  const ids = fresh.length
    ? await ensureQuickItems(ctx.db, ctx.tenantId, fresh.map((l) => ({
        name: l.fresh!.name,
        barcode: l.fresh!.barcode,
        partNumber: l.fresh!.partNumber,
        custom: l.fresh!.custom,
        price: l.unitPrice,
        priceUsd: l.fresh!.priceUsd === undefined ? undefined : (parseNumber(l.fresh!.priceUsd) ?? NaN),
        usdRate: l.fresh!.usdRate === undefined ? undefined : (parseNumber(l.fresh!.usdRate) ?? NaN),
      })))
    : [];
  const lines = p.lines.map(({ fresh: item, ...l }) => (item ? { ...l, variantId: ids.shift()! } : l));
  const invoice = await postInvoice(ctx.db, ctx.tenantId, {
    kind: "sale",
    date: saleDay(p.soldOn),
    paymentMode: p.paymentMode,
    partyId: p.partyId,
    cashAccountId: p.cashAccountId,
    locationId: p.locationId || (await ensureSaleLocation(ctx.db, ctx.tenantId)),
    discount: p.discount,
    idempotencyKey: key,
    lines,
  });
  await learnPrices(ctx.db, ctx.tenantId, lines);
  return {
    status: "synced",
    duplicate: false,
    message: `تم البيع ${invoice.displayNumber}`,
    receipt: { id: invoice.id, number: invoice.displayNumber, total: invoice.total },
  };
}

/** تحقق صارم من شكل المدخلات (نصوص فقط بطول محدود). */
export function parseQueuedMovement(input: unknown): QueuedMovementInput | null {
  if (typeof input !== "object" || input === null) return null;
  const raw = input as Record<string, unknown>;
  const payloadRaw = raw.payload;
  if (
    typeof raw.idempotencyKey !== "string" ||
    !KEY_RE.test(raw.idempotencyKey) ||
    typeof raw.userId !== "string" ||
    typeof raw.tenantId !== "string" ||
    typeof payloadRaw !== "object" ||
    payloadRaw === null
  ) {
    return null;
  }
  const p = payloadRaw as Record<string, unknown>;
  if (p.kind === "sale") {
    const sale = parseSale(p);
    return sale && { idempotencyKey: raw.idempotencyKey, userId: raw.userId, tenantId: raw.tenantId, payload: sale };
  }
  if (!isKind(p.kind) || typeof p.variantId !== "string" || p.variantId.length > MAX_FIELD) return null;
  const payload: MovementPayload = { kind: p.kind, variantId: p.variantId.trim() };
  for (const field of OPTIONAL_FIELDS) {
    const v = p[field];
    if (v === undefined || v === null || v === "") continue;
    if (typeof v !== "string" || v.length > MAX_FIELD) return null;
    payload[field] = readField(field, v) || undefined;
  }
  return { idempotencyKey: raw.idempotencyKey, userId: raw.userId, tenantId: raw.tenantId, payload };
}

async function execute(ctx: SyncContext, key: string, p: MovementPayload): Promise<SyncResult> {
  const common = {
    variantId: p.variantId,
    quantity: p.quantity ?? "",
    lotCode: p.lotCode,
    serialNumber: p.serialNumber,
    expiresOn: p.expiresOn,
    unitCost: p.unitCost,
    reference: p.reference,
    note: p.note,
    idempotencyKey: key,
  };
  if (p.kind === "count") {
    const movement = await recordCount(ctx.db, ctx.tenantId, {
      variantId: p.variantId,
      locationId: p.locationId ?? "",
      counted: p.counted ?? "",
      lotCode: p.lotCode,
      serialNumber: p.serialNumber,
      reference: p.reference,
      idempotencyKey: key,
    });
    return {
      status: "synced",
      duplicate: false,
      message: movement ? `فرق جرد بمقدار ${movement.quantity}` : "لا يوجد فرق؛ الرصيد مطابق",
    };
  }
  const locationId = p.locationId ?? "";
  const result =
    p.kind === "receipt"
      ? await receiveStock(ctx.db, ctx.tenantId, { ...common, locationId })
      : p.kind === "issue"
        ? await issueStock(ctx.db, ctx.tenantId, { ...common, locationId })
        : p.kind === "return_in"
          ? await returnFromCustomer(ctx.db, ctx.tenantId, { ...common, locationId })
          : await transferStock(ctx.db, ctx.tenantId, {
              ...common,
              fromLocationId: p.fromLocationId ?? "",
              toLocationId: p.toLocationId ?? "",
            });
  return {
    status: "synced",
    duplicate: result.duplicate,
    message: result.duplicate ? "كانت مسجلة مسبقاً (لم تتكرر)" : "تم تسجيل الحركة",
  };
}

/**
 * ينفّذ حركة من الطابور ويصنّف النتيجة:
 *  - مستخدم مختلف عن الجلسة       → رفض نهائي (لا تُنسب حركة لمستخدم آخر).
 *  - متجر مختلف عن المتجر النشط   → تبقى معلّقة حتى يعود المستخدم لذلك المتجر (لا تُسجَّل في متجر خاطئ).
 *  - اشتراك موقوف/منتهٍ (W0021)   → تبقى معلّقة (لا رفض نهائي) حتى يُجدَّد الاشتراك.
 *  - أخطاء النطاق المعروفة (W000x) → رفض نهائي برسالة عربية، والحركة محفوظة محلياً.
 *  - غير ذلك                       → مؤقت؛ تُعاد المحاولة لاحقاً.
 */
export async function executeQueuedMovement(ctx: SyncContext, input: unknown): Promise<SyncResult> {
  const parsed = parseQueuedMovement(input);
  if (!parsed) return rejected("INVALID_PAYLOAD", "بيانات الحركة المحفوظة غير صالحة");
  if (parsed.userId !== ctx.userId) {
    return rejected("USER_MISMATCH", "هذه الحركة سُجّلت بحساب مستخدم آخر على هذا الجهاز");
  }
  if (parsed.tenantId !== ctx.tenantId) {
    return {
      status: "retry",
      stop: true,
      error: { code: "ACTIVE_STORE_MISMATCH", message: "افتح المتجر الذي سُجّلت فيه الحركة لإكمال مزامنتها" },
    };
  }
  if (parsed.payload.kind === "sale" && !ctx.accounting) return rejected("FEATURE_DISABLED", "نقطة البيع غير مفعّلة لهذا المتجر");
  try {
    return parsed.payload.kind === "sale"
      ? await executeSale(ctx, parsed.idempotencyKey, parsed.payload)
      : await execute(ctx, parsed.idempotencyKey, parsed.payload);
  } catch (error) {
    // اشتراك موقوف/منتهٍ: ليس خطأً في الحركة نفسها — تبقى معلّقة محلياً وتُرسل تلقائياً بعد التجديد.
    if (error instanceof DomainError && error.code === "SUBSCRIPTION_INACTIVE") {
      return { status: "retry", stop: true, error: { code: error.code, message: domainErrorMessage(error) } };
    }
    if (error instanceof DomainError && PERMANENT.has(error.code)) {
      return rejected(error.code, domainErrorMessage(error));
    }
    console.error("outbox sync failed", error);
    return { status: "retry", stop: true, error: { code: "SERVER", message: "تعذر على الخادم إتمام المزامنة الآن" } };
  }
}
