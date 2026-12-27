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
  // نموذج عمودي: الغلاف يحمل المسافات نفسها (display:contents يلغي هوامش space-y). أفقي/شبكي: الغلاف شفاف للتخطيط.
  const stack = /(?:^|\s)(space-y-\S+)/.exec(className)?.[1] ?? "contents";
  return (
    <form onSubmit={onSubmit} className={className}>
      <div key={resetOnSuccess && state.status === "ok" ? state.at : "fields"} className={stack}>
        {children}
      </div>
      {/* تأكيد الأثر: إعادة الإرسال تحمل بصمة التحذيرات المعروضة (أي تعديل آخر يعيد التحذير) */}
      {state.status === "confirm" ? <input type="hidden" name="confirmToken" value={state.token} /> : null}
      <FormStatus state={state} pending={pending} />
      <SubmitButton pending={pending} pendingLabel={pendingLabel}>
        {state.status === "confirm" ? "تأكيد رغم التحذير" : submitLabel}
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
        if (confirm && state.status !== "confirm" && !window.confirm(confirm)) return e.preventDefault();
        onSubmit(e);
      }}
      className="inline-flex flex-wrap items-center gap-2"
    >
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {state.status === "confirm" ? <input type="hidden" name="confirmToken" value={state.token} /> : null}
      <button disabled={pending} className={btn(state.status === "confirm" ? "danger" : variant, size)}>
        {pending ? "…" : state.status === "confirm" ? "تأكيد رغم التحذير" : label}
      </button>
      {state.status === "error" && !pending ? (
        <span role="alert" className="shake inline-block text-xs text-rose-700">
          {state.message}
        </span>
      ) : null}
      {state.status === "confirm" ? (
        <span role="alert" className="block w-full rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-300/70">
          <span className="font-semibold">{state.message}</span>
          <span className="mt-1 block space-y-0.5">
            {state.warnings.map((w) => (
              <span key={w} className="block">• {w}</span>
            ))}
          </span>
        </span>
      ) : null}
    </form>
  );
}
