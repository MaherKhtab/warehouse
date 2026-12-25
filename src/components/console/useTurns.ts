"use client";
// أدوار المحادثة: جملة ← معاينة ← موافقة ← نتيجة. مشترك بين شريط الكلام وكل زر جاهز (SayButton).
// كل دور يحمل سياقه (أي زبون، أي موقع): الموافقة تُرسل بالسياق نفسه الذي عُرضت به الخطة.
import { useCallback, useRef, useState, useTransition } from "react";
import type { ConsoleContext, ConsoleReply, DoneReply } from "@/core/services/console";
import { consolePreviewAction, consoleRunAction, type ConsoleFailure } from "@/server/actions/console";
import { playCue } from "@/lib/sound";
import { isNetworkFailure } from "@/components/ui/use-form-action";

export type Reply = ConsoleReply | ConsoleFailure | DoneReply;

export interface Turn {
  readonly id: number;
  readonly said: string;
  readonly ctx: ConsoleContext;
  readonly busy: boolean;
  readonly reply: Reply | null;
  readonly closed?: "cancelled" | "replaced";
  /** نتيجة تسجيل طلب ميزة من هذه الجملة. */
  readonly noted?: string;
}

const OFFLINE: ConsoleFailure = { kind: "error", message: "تعذر الوصول إلى الخادم. لم يتغيّر شيء؛ تحقق من الاتصال وأعد الإرسال." };
// انقطع بعد إرسال الموافقة: لا نعرف هل وصلت، فلا ندّعي أنها لم تُنفَّذ
const CUT: ConsoleFailure = { kind: "error", message: "انقطع الاتصال أثناء التنفيذ. حدّث الصفحة: إن نُفّذ الأمر ظهر في المحادثة." };

export function useTurns(ctx: ConsoleContext, onReply?: (reply: Reply) => void) {
  const [turns, setTurns] = useState<readonly Turn[]>([]);
  const [, start] = useTransition();
  const seq = useRef(0);

  const patch = useCallback((id: number, change: Partial<Turn>) => setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, ...change } : t))), []);

  const send = useCallback(
    (raw: string, at?: ConsoleContext) => {
      const said = raw.trim();
      if (!said) return;
      const id = ++seq.current;
      const where = at ?? ctx;
      // خطة معروضة ولم تُنفَّذ تُطوى حين يُطلب شيء آخر: لا يبقى زر «نفّذ» قديم
      setTurns((prev) => [...prev.map((t) => (t.closed || t.busy || t.reply?.kind !== "plan" ? t : { ...t, closed: "replaced" as const })), { id, said, ctx: where, busy: true, reply: null }]);
      start(async () => {
        let reply: Reply;
        try {
          reply = await consolePreviewAction(said, where);
        } catch (e) {
          if (!isNetworkFailure(e)) throw e;
          reply = OFFLINE;
        }
        patch(id, { busy: false, reply });
        playCue(reply.kind === "plan" || reply.kind === "answer" ? "scan" : "error");
        onReply?.(reply);
      });
    },
    [ctx, onReply, patch],
  );

  const approve = useCallback(
    (turn: Turn) => {
      const plan = turn.reply;
      if (plan?.kind !== "plan" || turn.busy || turn.closed) return;
      patch(turn.id, { busy: true });
      start(async () => {
        let reply: Reply;
        try {
          reply = await consoleRunAction(turn.said, plan.token, turn.ctx);
        } catch (e) {
          if (!isNetworkFailure(e)) throw e;
          reply = CUT;
        }
        patch(turn.id, { busy: false, reply });
        playCue(reply.kind === "done" && reply.failed.length === 0 ? "success" : "error");
        onReply?.(reply);
      });
    },
    [onReply, patch],
  );

  const cancel = useCallback((turn: Turn) => patch(turn.id, { closed: "cancelled" }), [patch]);
  const clear = useCallback(() => setTurns([]), []);

  return { turns, send, approve, cancel, patch, clear };
}
