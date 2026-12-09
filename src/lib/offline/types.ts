// أنواع طابور الحركات دون اتصال (Outbox). مشتركة بين المتصفح والخادم — بلا أي اعتماد على بيئة.

export const MOVEMENT_KINDS = ["receipt", "issue", "transfer", "return_in", "count"] as const;
export type OutboxMovementKind = (typeof MOVEMENT_KINDS)[number];

export type OutboxStatus = "pending" | "syncing" | "synced" | "failed";

/** حقول الحركة كما أدخلها المستخدم (نصوص فقط). الخادم يعيد التحقق منها كلها. */
export interface MovementPayload {
  kind: OutboxMovementKind;
  variantId: string;
  locationId?: string;
  fromLocationId?: string;
  toLocationId?: string;
  quantity?: string;
  counted?: string;
  lotCode?: string;
  serialNumber?: string;
  expiresOn?: string;
  unitCost?: string;
  reference?: string;
  note?: string;
}

/** وصف مقروء للعرض فقط (لا يُرسل للخادم ولا يُعتمد عليه). */
export interface MovementSummary {
  kindLabel: string;
  item: string;
  route: string;
  quantity: string;
}

export interface OutboxError {
  /** رمز ثابت (مثل INSUFFICIENT_STOCK أو NETWORK) لتصنيف الخطأ في الواجهة. */
  code: string;
  message: string;
}

export interface OutboxEntry {
  /** المفتاح الأصلي الثابت للحركة — يُرسل كما هو في كل محاولة (idempotency_key). */
  idempotencyKey: string;
  userId: string;
  tenantId: string;
  payload: MovementPayload;
  summary: MovementSummary;
  status: OutboxStatus;
  attempts: number;
  lastError: OutboxError | null;
  createdAt: number;
  updatedAt: number;
  syncedAt: number | null;
  /** أخفاه المستخدم من القائمة (لا يُحذف السجل: الطابور للإلحاق فقط). */
  dismissed: boolean;
  /** نتيجة الخادم عند النجاح: هل كانت الحركة مسجلة مسبقاً بنفس المفتاح؟ */
  duplicate?: boolean;
}

/**
 * نتيجة إرسال حركة واحدة:
 *  - synced   : سُجّلت (أو كانت مسجلة مسبقاً بنفس المفتاح).
 *  - rejected : رفض نهائي يحتاج تدخل المستخدم (تحقق، رصيد، تتبع، صلاحية...). لا إعادة تلقائية.
 *  - retry    : مؤقت (شبكة، خادم، جلسة منتهية، متجر نشط مختلف). يبقى بانتظار المزامنة.
 */
export type SyncResult =
  | { status: "synced"; duplicate: boolean; message: string }
  | { status: "rejected"; error: OutboxError }
  | { status: "retry"; error: OutboxError; stop: boolean };

export function outboxScope(userId: string, tenantId: string): string {
  return `${userId}:${tenantId}`;
}
