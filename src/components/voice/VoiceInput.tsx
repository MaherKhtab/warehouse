"use client";
// زر الميكروفون: يستمع بالعربية، يعرض النص المسموع، ثم يطلب تأكيد المستخدم قبل تطبيق أي شيء.
import type { ReactNode } from "react";
import { DESKTOP } from "@/core/edition";
import { playCue } from "@/lib/sound";
import { useSpeechRecognition, useSpeechSupported } from "@/lib/voice/speech";
import { btn } from "@/components/ui/styles";

function MicIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

export function MicButton({ listening, onClick, label }: { listening: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={listening}
      title={label}
      className={`relative flex size-10 shrink-0 items-center justify-center rounded-xl ring-1 transition-colors ${
        listening ? "bg-rose-600 text-night ring-rose-600" : "bg-paper text-ink-700 ring-ink-900/10 hover:ring-ink-900/25"
      }`}
    >
      {listening ? <span aria-hidden="true" className="absolute inset-0 animate-ping rounded-xl bg-rose-500/40 motion-reduce:animate-none" /> : null}
      <MicIcon className="relative size-4" />
    </button>
  );
}

/**
 * إدخال صوتي مع تأكيد. `describe` يحوّل النص المسموع إلى ملخص عربي لما سيُطبَّق (أو null إن لم يُفهم شيء).
 * `onConfirm` يُستدعى بالنص بعد ضغط "تطبيق" فقط.
 */
export function VoiceInput({
  describe,
  onConfirm,
  label = "إدخال صوتي",
  hint,
  unknown = "لم أتعرف على صنف أو كمية أو موقع في هذه الجملة.",
}: {
  describe: (transcript: string) => ReactNode | null;
  onConfirm: (transcript: string) => void;
  label?: string;
  hint?: string;
  /** ما يُقال حين لا تُفهم الجملة. */
  unknown?: string | ((transcript: string) => string);
}) {
  const supported = useSpeechSupported();
  // من احتمالات المتعرّف: أول ما تفهمه هذه الشاشة، لا أول ما سمعه
  const speech = useSpeechRecognition((alternatives) => alternatives.find((a) => describe(a) !== null) ?? alternatives[0] ?? "");
  const listening = speech.state === "listening";
  const summary = speech.state === "done" ? describe(speech.transcript) : null;
  if (DESKTOP) return null; // التعرف على الكلام خدمة على الإنترنت غير متاحة في التطبيق

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <MicButton
          listening={listening}
          label={listening ? "إيقاف الاستماع" : label}
          onClick={() => (listening ? speech.stop() : speech.start())}
        />
        <p className="min-w-0 text-xs text-ink-500" aria-live="polite">
          {!supported
            ? "هذا المتصفح لا يسمع الكلام. افتح الموقع في Chrome أو Edge أو Safari."
            : listening
              ? speech.transcript || "أستمع… تحدّث الآن"
              : (hint ?? "اضغط الميكروفون وتحدّث")}
        </p>
      </div>

      {speech.state === "error" && speech.error ? (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {speech.error}
        </p>
      ) : null}

      {speech.state === "done" ? (
        <div className="pop-in space-y-2 rounded-xl border border-brand-400/40 bg-brand-400/[0.06] p-3 text-sm" role="group" aria-label="تأكيد الإدخال الصوتي">
          <p>
            <span className="text-ink-500">سمعت: </span>
            <q className="font-medium text-ink-900">{speech.transcript}</q>
          </p>
          {summary ? <div className="text-ink-700">{summary}</div> : <p className="text-rose-700">{typeof unknown === "function" ? unknown(speech.transcript) : unknown}</p>}
          <div className="flex flex-wrap gap-2">
            {summary ? (
              <button
                type="button"
                onClick={() => {
                  onConfirm(speech.transcript);
                  playCue("scan");
                  speech.reset();
                }}
                className={btn("primary", "xs")}
              >
                تطبيق
              </button>
            ) : null}
            <button type="button" onClick={() => speech.start()} className={btn("secondary", "xs")}>
              إعادة
            </button>
            <button type="button" onClick={speech.reset} className={btn("ghost", "xs")}>
              إلغاء
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
