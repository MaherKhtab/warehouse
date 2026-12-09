// مراقبة سعة التخزين المحلي قبل امتلائها — منطق نقي قابل للاختبار.
// القاعدة: التحذير لا يمنع حفظ الحركة أبداً؛ فقدان حركة أسوأ من تحذير مبكر.

export type StorageLevel = "ok" | "warning" | "critical" | "unknown";

export interface StorageHealth {
  level: StorageLevel;
  /** نسبة الاستخدام 0..1 (null إن لم يكشفها المتصفح). */
  ratio: number | null;
  /** المساحة المتبقية بالبايت (null إن لم تُعرف). */
  remainingBytes: number | null;
  /** هل منح المتصفح التخزين الدائم (لا يُمسح عند ضيق المساحة)؟ null = غير معروف. */
  persisted: boolean | null;
  message: string | null;
}

export const WARNING_RATIO = 0.8;
export const CRITICAL_RATIO = 0.95;
/** أقل من 5 ميغابايت متبقية = حرج مهما كانت النسبة. */
export const CRITICAL_REMAINING_BYTES = 5 * 1024 * 1024;

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} ميغابايت`;
}

export function assessStorage(estimate: { usage?: number; quota?: number } | null, persisted: boolean | null): StorageHealth {
  const usage = estimate?.usage;
  const quota = estimate?.quota;
  if (typeof usage !== "number" || typeof quota !== "number" || quota <= 0) {
    return {
      level: "unknown",
      ratio: null,
      remainingBytes: null,
      persisted,
      message: persisted === false ? "المتصفح لم يمنح تخزيناً دائماً؛ قد تُمسح الحركات غير المرسلة عند ضيق المساحة" : null,
    };
  }
  const ratio = Math.min(1, Math.max(0, usage / quota));
  const remainingBytes = Math.max(0, quota - usage);

  let level: StorageLevel = "ok";
  if (ratio >= CRITICAL_RATIO || remainingBytes < CRITICAL_REMAINING_BYTES) level = "critical";
  else if (ratio >= WARNING_RATIO) level = "warning";

  const messages: string[] = [];
  if (level === "critical") {
    messages.push(`مساحة التخزين على الجهاز شبه ممتلئة (متبقٍ ${formatMb(remainingBytes)}). زامن الحركات وأفرغ مساحة`);
  } else if (level === "warning") {
    messages.push(`مساحة التخزين على الجهاز مستخدمة بنسبة ${Math.round(ratio * 100)}%`);
  }
  if (persisted === false && level !== "ok") {
    messages.push("والتخزين غير دائم، فقد يمسح المتصفح الحركات غير المرسلة");
  }
  return { level, ratio, remainingBytes, persisted, message: messages.length ? `${messages.join("؛ ")}.` : null };
}
