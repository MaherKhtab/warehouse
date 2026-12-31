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

/** بيع من نقطة البيع: يُحفظ على الجهاز ثم يُرحَّل فاتورة، فلا يضيع بيع مع اتصال ضعيف. */
export interface SalePayload {
  kind: "sale";
  paymentMode: "cash" | "credit";
  locationId: string;
  cashAccountId?: string;
  partyId?: string;
  discount?: string;
  /** يوم البيع على الجهاز (YYYY-MM-DD): بيعٌ أُرسل بعد منتصف الليل يبقى بتاريخه. */
  soldOn: string;
  lines: readonly SaleLine[];
}

export interface SaleLine {
  /** فارغ لصنف كُتب اسمه وسعره وقت البيع (fresh): ينشئه الخادم أو يجده باسمه. */
  variantId: string;
  quantity: string;
  unitPrice: string;
  serialNumber?: string;
  fresh?: FreshItem;
}

/** صنف لم يُدخل قبل البيع. */
export interface FreshItem {
  name: string;
  barcode?: string;
  priceUsd?: string;
  /** أول سعر صرف في المتجر، إن كُتب مع الصنف. */
  usdRate?: string;
  /** رقم القطعة وخانات قسمها، إن كُتبت وقت البيع: تُحفظ مع الصنف. */
  partNumber?: string;
  custom?: Readonly<Record<string, string>>;
}

export type OutboxPayload = MovementPayload | SalePayload;

/** المستند الذي صدر على الخادم (الفاتورة ورقمها). */
export interface OutboxReceipt {
  id: string;
  number: string;
  total: string;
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
  payload: OutboxPayload;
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
  /** للمبيعات: الفاتورة التي صدرت. */
  receipt?: OutboxReceipt;
}

/**
 * نتيجة إرسال حركة واحدة:
 *  - synced   : سُجّلت (أو كانت مسجلة مسبقاً بنفس المفتاح).
 *  - rejected : رفض نهائي يحتاج تدخل المستخدم (تحقق، رصيد، تتبع، صلاحية...). لا إعادة تلقائية.
 *  - retry    : مؤقت (شبكة، خادم، جلسة منتهية، متجر نشط مختلف). يبقى بانتظار المزامنة.
 */
export type SyncResult =
  | { status: "synced"; duplicate: boolean; message: string; receipt?: OutboxReceipt }
  | { status: "rejected"; error: OutboxError }
  | { status: "retry"; error: OutboxError; stop: boolean };

export function outboxScope(userId: string, tenantId: string): string {
  return `${userId}:${tenantId}`;
}
