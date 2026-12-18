// رسائل عربية لأخطاء النطاق — مصدر واحد للنماذج ومزامنة الطابور. وحدة نقية بلا اعتماد على Next.
import { TERMS } from "../edition";
import type { DomainError, DomainErrorCode } from "./errors";

const MESSAGES: Partial<Record<DomainErrorCode, string>> = {
  INSUFFICIENT_STOCK: "الرصيد غير كافٍ في موقع المصدر",
  TRACKING_VIOLATION: "مخالفة لقواعد التتبع: تحقق من الرقم التسلسلي أو التشغيلة أو الكمية العشرية",
  DUPLICATE_SERIAL: "الرقم التسلسلي موجود مسبقاً في المخزون",
  DIRECT_BALANCE_WRITE: "لا يمكن تعديل الرصيد مباشرة؛ سجّل حركة مخزنية",
  LEDGER_IMMUTABLE: "الحركات لا تُعدَّل ولا تُحذف؛ استخدم الحركة العكسية",
  TENANT_MISMATCH: `السجل لا يتبع ${TERMS.thePlace} الحالي`,
  SECTOR_DISABLED: "هذا القطاع غير مفعّل للمتجر",
  LOCATION_RULE: "مخالفة لقواعد المواقع",
  ALREADY_EXISTS: "القيمة مستخدمة مسبقاً (رمز أو باركود أو عضو مكرر، أو الحركة معكوسة سابقاً)",
  NOT_FOUND: "السجل المطلوب غير موجود",
  PERMISSION_DENIED: "العملية غير مسموحة",
  LAST_OWNER: `لا يمكن ترك ${TERMS.thePlace} بلا مالك؛ عيّن مالكاً آخر أولاً`,
  NOT_A_MEMBER: `لست عضواً في هذا ${TERMS.thePlace}`,
  FORBIDDEN_ROLE: `صلاحياتك في هذا ${TERMS.thePlace} لا تسمح بهذه العملية`,
  OPERATION_LEG: "هذه الحركة جزء من عملية تجميع/تفكيك؛ صحّحها بالعملية المعاكسة كاملة",
  KIT_RULE: "مخالفة لقواعد الطقم: يجب أن يكون الصنف طقماً له مكونات غير متتبعة بتسلسل/تشغيلة، وبلا أطقم متداخلة",
  PLAN_LIMIT: `هذه الميزة ضمن باقة Pro؛ رقِّ اشتراك ${TERMS.yourPlace} لاستخدامها`,
  ON_HOLD: "الموقع أو الصنف/الدفعة تحت الحجر؛ ارفع الحجر قبل الصرف أو النقل",
  RESERVED: "الكمية المطلوبة محجوزة لطلبات أخرى؛ اصرف ضمن المتاح أو استخدم رقم الطلب المحجوز له",
  FEATURE_DISABLED: `هذه الميزة غير مفعّلة ل${TERMS.yourPlace}؛ تواصل مع إدارة المنصة لتفعيلها`,
  DOCK_CONFLICT: "الرصيف محجوز لشاحنة أخرى في هذه النافذة الزمنية؛ اختر رصيفاً أو وقتاً آخر",
  PACK_RULE: "لا يمكن تغليف أكثر مما جُهِّز للطلب، ولا الإضافة إلى كرتونة مغلقة",
  TRIAL_EXPIRED: "انتهت الفترة التجريبية؛ بياناتك محفوظة ويمكنك عرضها وطباعة تقاريرها. لمتابعة التسجيل تواصل معنا لتفعيل الاشتراك",
  SUBSCRIPTION_INACTIVE: `اشتراك ${TERMS.thePlace} موقوف أو انتهى؛ بياناتك محفوظة. جدّد الاشتراك الشهري لمتابعة التسجيل`,
  USER_NOT_FOUND: "لا يوجد مستخدم مسجّل بهذا البريد؛ اطلب منه إنشاء حساب أولاً",
  // المحاسبة: PERIOD_CLOSED وUNBALANCED_ENTRY وACCOUNTING_RULE رسائلها عربية من قاعدة البيانات نفسها
  // (تحمل التاريخ المقفل أو المجموعين أو رقم السطر)، فلا تُستبدل هنا.
  JOURNAL_IMMUTABLE: "القيود المرحّلة لا تُعدَّل ولا تُحذف؛ صحّحها بقيد عكسي",
  ACCOUNT_BALANCE_WRITE: "أرصدة الحسابات لا تُعدَّل مباشرة؛ تتغير بالقيود فقط",
  CUSTOM_FIELD_RULE: "الخانة المخصصة غير متاحة لهذا السجل أو قيمتها لا تطابق نوعها",
};

/** رسالة عربية لخطأ نطاق (مصدر واحد للرسائل بين النماذج والمزامنة). */
export function domainErrorMessage(error: DomainError): string {
  return error.code === "VALIDATION" ? error.message : (MESSAGES[error.code] ?? error.message);
}
