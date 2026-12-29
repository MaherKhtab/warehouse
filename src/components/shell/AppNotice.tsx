"use client";
// رسالة من كايروس داخل التطبيق (من غرفة التحكم). تبقى حتى يخفيها صاحب المحل، ورسالة أحدث تظهر من جديد.
import { useSyncExternalStore } from "react";

const KEY = "kairos-notice-seen";
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const seen = () => {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
};

export function AppNotice({ text, at }: { text: string; at: string }) {
  const hidden = useSyncExternalStore(subscribe, () => seen() === at, () => true);
  if (hidden) return null;
  return (
    <div role="status" className="no-print border-b border-gold/30 bg-gold/10">
      <div className="mx-auto flex max-w-6xl items-start gap-3 px-4 py-2.5 text-sm text-ink-900 sm:px-6">
        <p className="min-w-0 flex-1 whitespace-pre-line leading-relaxed"><b>من كايروس:</b> {text}</p>
        <button
          type="button"
          className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium underline"
          onClick={() => {
            try {
              localStorage.setItem(KEY, at);
            } catch {}
            listeners.forEach((fn) => fn());
          }}
        >
          قرأتها
        </button>
      </div>
    </div>
  );
}
