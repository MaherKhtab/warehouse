// تصنيف فشل الإرسال كما هو فعلاً. «لا يوجد اتصال بالإنترنت» تُقال لمن انقطع اتصاله حقاً،
// لا لمن كان الخادم مشغولاً أو يستيقظ وهاتفه متصل.
import { unstable_isUnrecognizedActionError as isStaleAction } from "next/navigation";

/** offline: الجهاز منقطع. server: الخادم لم يجب أو ردّ برد غريب. update: الصفحة مفتوحة من نسخة أقدم. app: خطأ في التطبيق. */
export type FailureKind = "offline" | "server" | "update" | "app";

export function failureKind(error: unknown): FailureKind {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  if (isStaleAction(error)) return "update";
  if (error instanceof TypeError && /fetch|network|load failed/i.test(error.message)) return "server";
  // رد ليس من التطبيق: صفحة الإيقاظ أو 502/503 من الاستضافة أثناء إعادة التشغيل
  if (error instanceof Error && /unexpected response|connection (closed|reset)|ChunkLoadError|Loading chunk|Failed to load chunk/i.test(`${error.name} ${error.message}`)) return "server";
  return "app";
}

export const FAILURE_MESSAGE: Readonly<Record<Exclude<FailureKind, "app">, string>> = {
  offline: "لا يوجد اتصال بالإنترنت. ما كتبته باقٍ هنا؛ أعد المحاولة عند عودة الاتصال.",
  server: "لم يصل الرد من الخادم (الاتصال ضعيف أو الخادم مشغول). ما كتبته باقٍ هنا؛ أعد المحاولة بعد لحظات.",
  update: "صدر تحديث للموقع. أعد تحميل الصفحة ثم أعد المحاولة.",
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** يعيد المحاولة وحده حين لا يجيب الخادم. لعمليات لا تتكرر مهما أُعيد إرسالها (تحمل مفتاحاً ثابتاً). */
export async function withRetry<T>(run: () => Promise<T>, delays: readonly number[] = [1200, 3500]): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await run();
    } catch (error) {
      if (i >= delays.length || failureKind(error) !== "server") throw error;
      await wait(delays[i]!);
    }
  }
}
