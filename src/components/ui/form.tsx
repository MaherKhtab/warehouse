"use client";
// عناصر نماذج مشتركة: حالة الإرسال، زر الإرسال، وغلاف الحقل.
import { cloneElement, isValidElement, useEffect, useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "@/lib/action-state";
import { primaryButtonClass } from "./styles";

export { inputClass, primaryButtonClass } from "./styles";

/** مؤشر انتظار صغير (دوران transform فقط؛ يتوقف تحت تقليل الحركة). */
function Spinner() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

const noopSubscribe = () => () => {};

/** زر الإرسال مقفل حتى تجهز الصفحة: قبلها لا يعمل onSubmit، فيرسل المتصفح الحقول بنفسه وتضيع. */
export function SubmitButton({
  children,
  pendingLabel = "جارٍ الحفظ...",
  pending: pendingProp,
}: {
  children: ReactNode;
  pendingLabel?: string;
  /** يُمرَّر عند الإرسال عبر onSubmit (useFormStatus يعمل فقط مع action). */
  pending?: boolean;
}) {
  const status = useFormStatus();
  const pending = pendingProp ?? status.pending;
  const ready = useSyncExternalStore(noopSubscribe, () => true, () => false);
  return (
    <button type="submit" disabled={pending || !ready} className={primaryButtonClass}>
      {pending ? (
        <>
          <Spinner />
          {pendingLabel}
        </>
      ) : (
        children
      )}
    </button>
  );
}

/** بعد ثوانٍ من الانتظار يعرف المستخدم أن طلبه حيّ لا معلّق. */
function SlowHint() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(id);
  }, []);
  return slow ? (
    <p role="status" className="text-xs text-ink-500">
      الخادم يتأخر في الرد، وما زلنا ننتظره. لا تُعد الإرسال.
    </p>
  ) : null;
}

/** نتيجة آخر إرسال. أثناء إرسال جديد تختفي النتيجة السابقة: لا رسالة خطأ بجانب «جارٍ الحفظ». */
export function FormStatus({ state, pending = false }: { state: ActionState; pending?: boolean }) {
  if (pending) return <SlowHint />;
  if (state.status === "idle") return null;
  if (state.status === "confirm") {
    return (
      <div
        key={state.at}
        role="alert"
        className="flex animate-[rise_0.32s_cubic-bezier(0.16,1,0.3,1)_both] gap-2.5 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 ring-1 ring-amber-300/70 motion-reduce:animate-none"
      >
        <span aria-hidden="true" className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-night">
          !
        </span>
        <div className="min-w-0">
          <p className="font-semibold">{state.message}</p>
          <ul className="mt-1 list-disc space-y-0.5 ps-5 text-xs">
            {state.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      </div>
    );
  }
  const isError = state.status === "error";
  return (
    <div
      key={state.at}
      role={isError ? "alert" : "status"}
      className={`flex animate-[rise_0.32s_cubic-bezier(0.16,1,0.3,1)_both] gap-2.5 rounded-xl px-3.5 py-2.5 text-sm ring-1 motion-reduce:animate-none ${
        isError ? "bg-rose-50 text-rose-800 ring-rose-200/70" : "bg-emerald-50 text-emerald-800 ring-emerald-200/70"
      }`}
    >
      <span
        aria-hidden="true"
        className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ${
          isError ? "bg-rose-500" : "bg-emerald-500"
        }`}
      >
        {isError ? "!" : "✓"}
      </span>
      <div className="min-w-0">
        <p>{state.message}</p>
        {isError && state.issues && state.issues.length > 0 && (
          <ul className="mt-1 list-disc ps-5 text-xs">
            {state.issues.map((i) => (
              <li key={i.key}>{i.message}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * غلاف حقل: التسمية تلف عنصر الإدخال، والتلميح خارجها ومربوط بـ aria-describedby
 * حتى لا يدخل في الاسم المقروء للحقل.
 */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const hintId = useId();
  // نربط التلميح بالحقل (aria-describedby) حين يكون الحقل عنصراً حقيقياً في شجرة العميل.
  // الحقل القادم من مكوّن خادم يصل مرجعاً كسولاً لا يصلح للاستنساخ (كان يكسر العرض على الخادم)،
  // فيظهر التلميح تحته دون استنساخ؛ اسم الحقل المقروء يبقى العنوان وحده في الحالتين.
  const linkable = hint !== undefined && isValidElement<{ "aria-describedby"?: string }>(children);
  return (
    <div className="space-y-1 text-sm">
      <label className="block space-y-1.5">
        <span className="block font-medium text-ink-700">{label}</span>
        {linkable ? cloneElement(children, { "aria-describedby": hintId }) : children}
      </label>
      {hint ? (
        <p id={hintId} className="text-xs text-ink-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
