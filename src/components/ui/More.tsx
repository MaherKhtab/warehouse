// ما لا يحتاجه أغلب الناس كل يوم: سطر واحد مطوي، والميزة كاملة خلفه.
import type { ReactNode } from "react";

export function More({ label = "خيارات أخرى", hint, card = false, open = false, children }: { label?: string; hint?: string; card?: boolean; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className={card ? "rounded-4xl bg-paper p-5 shadow-card ring-1 ring-ink-900/[0.04]" : "rounded-2xl bg-canvas/60 px-3.5 py-2.5 ring-1 ring-ink-900/5"}>
      <summary className="cursor-pointer py-1 text-sm font-medium text-ink-800">
        {label}
        {hint ? <span className="ms-2 text-xs font-normal text-ink-500">{hint}</span> : null}
      </summary>
      <div className="space-y-4 pt-3">{children}</div>
    </details>
  );
}
