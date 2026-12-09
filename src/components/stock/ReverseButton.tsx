"use client";
// عكس حركة: يسجل حركة reversal مطابقة (الدفتر لا يُعدَّل).
import { useActionState } from "react";
import { IDLE } from "@/lib/action-state";
import { reverseMovementAction } from "@/server/actions/stock";
import { btn } from "@/components/ui/styles";

export function ReverseButton({ movementId }: { movementId: string }) {
  const [state, action, pending] = useActionState(reverseMovementAction, IDLE);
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
