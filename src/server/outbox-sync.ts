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
import { MOVEMENT_KINDS, type MovementPayload, type OutboxMovementKind, type SyncResult } from "@/lib/offline/types";

export interface SyncContext {
  db: Database;
  tenantId: string;
  userId: string;
  role: MemberRole;
}

export interface QueuedMovementInput {
  idempotencyKey: string;
  userId: string;
  tenantId: string;
  payload: MovementPayload;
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
]);

function isKind(v: unknown): v is OutboxMovementKind {
  return typeof v === "string" && (MOVEMENT_KINDS as readonly string[]).includes(v);
}

function rejected(code: string, message: string): SyncResult {
  return { status: "rejected", error: { code, message } };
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
  if (!isKind(p.kind) || typeof p.variantId !== "string" || p.variantId.length > MAX_FIELD) return null;
  const payload: MovementPayload = { kind: p.kind, variantId: p.variantId.trim() };
  for (const field of OPTIONAL_FIELDS) {
    const v = p[field];
    if (v === undefined || v === null || v === "") continue;
    if (typeof v !== "string" || v.length > MAX_FIELD) return null;
    payload[field] = v.trim() || undefined;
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
  try {
    return await execute(ctx, parsed.idempotencyKey, parsed.payload);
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
