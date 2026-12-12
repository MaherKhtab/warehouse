"use client";
// عكس حركة: يسجل حركة reversal مطابقة (الدفتر لا يُعدَّل).
import { useActionState } from "react";
import { IDLE, type ActionState } from "@/lib/action-state";
import { reverseMovementAction } from "@/server/actions/stock";
import { OFFLINE_ACTION_MESSAGE, isNetworkFailure } from "@/components/ui/use-form-action";
import { btn } from "@/components/ui/styles";

export function ReverseButton({ movementId }: { movementId: string }) {
  // العكس قيد مزدوج على الخادم (حركة reversal مطابقة)، فلا يُخزن دون اتصال: يظهر خطأ واضح بدل انهيار الصفحة.
  const [state, action, pending] = useActionState(async (prev: ActionState, fd: FormData): Promise<ActionState> => {
    try {
      return await reverseMovementAction(prev, fd);
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      return { status: "error", message: OFFLINE_ACTION_MESSAGE, at: Date.now() };
    }
  }, IDLE);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm("سيتم تسجيل حركة عكسية مطابقة. متابعة؟")) e.preventDefault();
      }}
      className="inline"
    >
      <input type="hidden" name="movementId" value={movementId} />
      <button disabled={pending} className={btn("danger", "xs")}>
        {pending ? "..." : "عكس"}
      </button>
      {state.status === "error" ? <span role="alert" className="shake ms-2 inline-block text-xs text-rose-700">{state.message}</span> : null}
    </form>
  );
}
