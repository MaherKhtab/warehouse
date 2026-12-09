"use client";
// نموذج إجراء عام: حقول (تُعرض من الخادم) + زر إرسال + نتيجة، ويعود جاهزاً بعد النجاح.
// وزر إجراء واحد بحقول مخفية (تأكيد سحب، رفع حجر، استلام شحنة...) مع تأكيد اختياري.
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import type { ActionState } from "@/lib/action-state";
import { playCue } from "@/lib/sound";
import { FormStatus, SubmitButton } from "./form";
import { btn, type button } from "./styles";
import { useFormAction } from "./use-form-action";

type ServerAction = (prev: ActionState, fd: FormData) => Promise<ActionState>;

export function ActionForm({
  action,
  submitLabel,
  pendingLabel,
  children,
  className = "space-y-4",
  resetOnSuccess = true,
}: {
  action: ServerAction;
  submitLabel: string;
  pendingLabel?: string;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
}) {
  const { state, pending, onSubmit } = useFormAction(async (prev, fd) => {
    const result = await action(prev, fd);
    playCue(result.status === "ok" ? "success" : "error");
    return result;
  });
  return (
    <form onSubmit={onSubmit} className={className}>
      <div key={resetOnSuccess && state.status === "ok" ? state.at : "fields"} className="contents">
        {children}
      </div>
      <FormStatus state={state} />
      <SubmitButton pending={pending} pendingLabel={pendingLabel}>
        {submitLabel}
      </SubmitButton>
    </form>
  );
}

export function ActionButton({
  action,
  fields,
  label,
  variant = "secondary",
  size = "sm",
  confirm,
}: {
  action: ServerAction;
  fields: Readonly<Record<string, string>>;
  label: ReactNode;
  variant?: keyof typeof button;
  size?: "xs" | "sm" | "md";
  confirm?: string;
}) {
  const router = useRouter();
  const { state, pending, onSubmit } = useFormAction(async (prev, fd) => {
    const result = await action(prev, fd);
    playCue(result.status === "ok" ? "success" : "error");
    // ضمان تحديث العرض فوراً بعد النجاح (الخادم أبطل ذاكرته المؤقتة بالفعل)
    if (result.status === "ok") router.refresh();
    return result;
  });
  return (
    <form
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) return e.preventDefault();
        onSubmit(e);
      }}
      className="inline-flex flex-wrap items-center gap-2"
    >
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button disabled={pending} className={btn(variant, size)}>
        {pending ? "…" : label}
      </button>
      {state.status === "error" ? (
        <span role="alert" className="shake inline-block text-xs text-rose-700">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
