"use client";
// إرسال نموذج إلى Server Action بدون إعادة الضبط التلقائية في React 19.
// React يعيد ضبط النموذج بعد أي action حتى عند الفشل، فيفقد المستخدم ما أدخله عند خطأ تحقق.
// هنا: الإرسال عبر onSubmit، وإعادة الضبط تتم صراحةً عند النجاح فقط (key={state.at}).
//
// فشل الإرسال يُعاد كرسالة صادقة بدل أن يُسقط الصفحة: انقطاع، أو خادم لا يجيب، أو نسخة قديمة من الموقع (lib/network).
// والعملية التي تحمل مفتاحاً ثابتاً (idempotencyKey) يُعاد إرسالها وحدها حين لا يجيب الخادم: لا تتكرر مهما أُعيدت.
// حركات المخزون والمبيعات تمر عبر طابور الجهاز (outbox-client) فتُحفظ حتى دون اتصال.
import { startTransition, useActionState, type FormEvent } from "react";
import { IDLE, type ActionState } from "@/lib/action-state";
import { FAILURE_MESSAGE, failureKind, withRetry } from "@/lib/network";
import { playCue } from "@/lib/sound";

type ServerAction = (prev: ActionState, fd: FormData) => Promise<ActionState>;

/** فشل لم يصل فيه رد من التطبيق (انقطاع أو خادم مشغول أو نسخة قديمة) — لا أخطاء التطبيق نفسه. */
export function isNetworkFailure(error: unknown): boolean {
  return failureKind(error) !== "app";
}

/** رسالة الفشل حين لا يصل الرد. */
export function networkFailureState(error: unknown): ActionState {
  const kind = failureKind(error);
  return { status: "error", message: FAILURE_MESSAGE[kind === "app" ? "server" : kind], at: Date.now() };
}

export function useFormAction(action: ServerAction, prepare?: (fd: FormData) => void) {
  const [state, dispatch, pending] = useActionState(async (prev: ActionState, fd: FormData): Promise<ActionState> => {
    try {
      return await (fd.get("idempotencyKey") ? withRetry(() => action(prev, fd)) : action(prev, fd));
    } catch (error) {
      if (!isNetworkFailure(error)) throw error; // ومنه توجيه Next بعد النجاح
      playCue("error");
      return networkFailureState(error);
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
