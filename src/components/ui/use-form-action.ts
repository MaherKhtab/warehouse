"use client";
// إرسال نموذج إلى Server Action بدون إعادة الضبط التلقائية في React 19.
// React يعيد ضبط النموذج بعد أي action حتى عند الفشل، فيفقد المستخدم ما أدخله عند خطأ تحقق.
// هنا: الإرسال عبر onSubmit، وإعادة الضبط تتم صراحةً عند النجاح فقط (key={state.at}).
import { startTransition, useActionState, type FormEvent } from "react";
import { IDLE, type ActionState } from "@/lib/action-state";

type ServerAction = (prev: ActionState, fd: FormData) => Promise<ActionState>;

export function useFormAction(action: ServerAction, prepare?: (fd: FormData) => void) {
  const [state, dispatch, pending] = useActionState(action, IDLE);
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const fd = new FormData(e.currentTarget);
    prepare?.(fd);
    startTransition(() => dispatch(fd));
  }
  return { state, pending, onSubmit };
}
