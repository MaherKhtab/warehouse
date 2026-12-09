"use client";
// زر كتم/تشغيل التنبيهات الصوتية (في الشريط العلوي).
import { playCue, setMuted, useSoundMuted } from "@/lib/sound";

export function SoundToggle() {
  const muted = useSoundMuted();
  return (
    <button
      type="button"
      onClick={() => {
        setMuted(!muted);
        if (muted) playCue("success"); // تأكيد مسموع عند التشغيل
      }}
      aria-pressed={!muted}
      aria-label={muted ? "تشغيل التنبيهات الصوتية" : "كتم التنبيهات الصوتية"}
      title={muted ? "الصوت مكتوم" : "الصوت مفعّل"}
      className="flex size-9 items-center justify-center rounded-xl text-ink-600 transition-colors hover:bg-ink-900/5 hover:text-ink-900"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="size-5" aria-hidden="true">
        <path d="M4 9v6h4l5 4V5L8 9H4z" />
        {muted ? <path d="M17 9l5 6M22 9l-5 6" /> : <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />}
      </svg>
    </button>
  );
}
