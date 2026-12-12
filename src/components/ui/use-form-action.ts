"use client";
// إرسال نموذج إلى Server Action بدون إعادة الضبط التلقائية في React 19.
// React يعيد ضبط النموذج بعد أي action حتى عند الفشل، فيفقد المستخدم ما أدخله عند خطأ تحقق.
// هنا: الإرسال عبر onSubmit، وإعادة الضبط تتم صراحةً عند النجاح فقط (key={state.at}).
//
// دون اتصال: فشل الشبكة يُعاد كرسالة خطأ عادية بدل أن يُسقط الصفحة في حد الأخطاء.
// هذه العمليات (إنشاء صنف، موقع، عضو...) لا تُخزن محلياً عمداً؛ حركات المخزون وحدها تمر عبر
// طابور IndexedDB (outbox-client) لأنها محمية بمفتاح idempotency وتحقق كامل على الخادم.
import { startTransition, useActionState, type FormEvent } from "react";
import { IDLE, type ActionState } from "@/lib/action-state";
import { playCue } from "@/lib/sound";

type ServerAction = (prev: ActionState, fd: FormData) => Promise<ActionState>;

export const OFFLINE_ACTION_MESSAGE =
  "لا يوجد اتصال بالإنترنت. هذه العملية تحتاج اتصالاً؛ أعد المحاولة عند عودته. (حركات المخزون تُحفظ على الجهاز دون اتصال.)";

/** فشل شبكة حقيقي (fetch يرمي TypeError) أو جهاز معلن أنه دون اتصال — لا أخطاء التطبيق الأخرى. */
export function isNetworkFailure(error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return error instanceof TypeError && /fetch|network|load failed/i.test(error.message);
}

export function useFormAction(action: ServerAction, prepare?: (fd: FormData) => void) {
  const [state, dispatch, pending] = useActionState(async (prev: ActionState, fd: FormData): Promise<ActionState> => {
    try {
      return await action(prev, fd);
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      playCue("error");
      return { status: "error", message: OFFLINE_ACTION_MESSAGE, at: Date.now() };
    }
  }, IDLE);
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const fd = new FormData(e.currentTarget);
    prepare?.(fd);
    startTransition(() => dispatch(fd));
  }
  return { state, pending, onSubmit };
}
