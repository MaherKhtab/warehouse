"use client";
// زر جاهز = جملة. يعرض الجملة وبطاقة الموافقة نفسها التي تراها في المحادثة، ثم يُسجَّل الأمر في محادثة الزبون.
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import type { ConsoleContext } from "@/core/services/console";
import { ReplyCard } from "./Cards";
import { KxIcon } from "./icons";
import { useTurns } from "./useTurns";

export function SayButton({ say, target, many, gold = false, disabled = false, show = true, children }: {
  say: string;
  target: string;
  many: boolean;
  gold?: boolean;
  disabled?: boolean;
  /** false: لا يناسب حال الزبون الآن. يبقى المكوّن مركّباً، فتبقى نتيجة أمر غيّر الحال معروضة حتى تُغلق. */
  show?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ctx = useMemo<ConsoleContext>(() => ({ current: target }), [target]);
  const { turns, send, approve, cancel, patch, clear } = useTurns(ctx);
  const turn = turns.at(-1);
  // الصفحة تُخفى عند التنقل ولا تُزال: النافذة لا تبقى مفتوحة خلفها
  useEffect(() => {
    const el = dialog.current;
    return () => el?.close();
  }, []);
  return (
    <>
      <button
        type="button"
        className={gold ? "kx-btn sm gold" : "kx-btn sm"}
        disabled={disabled}
        hidden={!show}
        onClick={() => {
          send(say);
          dialog.current?.showModal();
        }}
      >
        {children}
      </button>
      <dialog ref={dialog} className="kx-dialog" aria-label={say} onClose={clear} onClick={(e) => (e.target === e.currentTarget ? e.currentTarget.close() : undefined)}>
        {turn ? (
          <div>
            <div className="kx-me">{turn.said}</div>
            <ReplyCard turn={turn} here={null} many={many} onApprove={approve} onCancel={(t) => { cancel(t); dialog.current?.close(); }} onSay={(text) => send(text)} onNoted={(t, noted) => patch(t.id, { noted })} />
            {turn.reply?.kind !== "plan" ? (
              <button type="button" className="kx-btn" onClick={() => dialog.current?.close()}><KxIcon name="close" />أغلق</button>
            ) : null}
          </div>
        ) : null}
      </dialog>
    </>
  );
}
