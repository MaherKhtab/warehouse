"use client";
// خانة البحث الموحّدة: كتابة أو صوت في المكان نفسه. ما يُقال يظهر فيها كلمة بكلمة فتتحدث النتائج أثناء الكلام،
// وعند الانتهاء يُختار من احتمالات المتعرّف ما يطابق أصناف هذا المتجر (best).
import { typedHint } from "@/lib/voice/hint";
import { useId, useImperativeHandle, useRef, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { useVoiceButtons } from "@/lib/voice/speech";
import { Icon } from "@/components/shell/icons";
import { playCue } from "@/lib/sound";
import { FAILURE_TEXT } from "@/lib/voice/recognizer";
import { useVoice, type VoiceSession } from "@/lib/voice/useVoice";
import { VoiceWave } from "./VoiceWave";

export function MicGlyph({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

/** زر الميكروفون: ضغطة تبدأ، وضغطة تُنهي. الموجة من الصوت نفسه. */
export function MicToggle({ voice, label = "ابحث بالصوت", className = "size-9 rounded-lg" }: { voice: VoiceSession; label?: string; className?: string }) {
  if (!useVoiceButtons()) return null; // لا زر بلا فائدة
  const on = voice.state !== "idle";
  return (
    <button
      type="button"
      onClick={() => (on ? voice.stop() : voice.start())}
      aria-pressed={on}
      aria-label={on ? "إنهاء الاستماع" : label}
      title={on ? "إنهاء الاستماع" : label}
      className={`flex shrink-0 items-center justify-center transition-colors ${className} ${on ? "bg-gold text-night" : "text-ink-500 hover:bg-ink-900/[0.06] hover:text-brand-600"}`}
    >
      {on ? <VoiceWave level={voice.level} className="h-4" /> : <MicGlyph className="size-5" />}
    </button>
  );
}

/** سبب عدم السماع وما العمل، تحت الخانة مباشرة. */
export function VoiceFailureNote({ voice, className = "" }: { voice: VoiceSession; className?: string }) {
  if (!voice.failure) return null;
  const t = FAILURE_TEXT[voice.failure];
  return (
    <div role="alert" className={`feedback-in flex items-start gap-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 ring-1 ring-amber-300/40 ${className}`}>
      <span className="min-w-0 flex-1">
        <b className="block font-semibold">{t.title}</b>
        <span className="block text-xs leading-relaxed">{t.help}</span>
      </span>
      <button type="button" onClick={voice.dismiss} aria-label="إخفاء" className="-m-1 flex size-8 shrink-0 items-center justify-center rounded-lg hover:bg-white/10">
        <Icon name="x" className="size-4" />
      </button>
    </div>
  );
}

type Native = Pick<InputHTMLAttributes<HTMLInputElement>, "autoFocus" | "onKeyDown" | "name" | "enterKeyHint">;

export function SearchBox({
  value,
  onChange,
  onSubmit,
  best,
  label,
  placeholder,
  className = "",
  size = "md",
  inputRef,
  trailing,
  ...native
}: Native & {
  value: string;
  onChange: (text: string) => void;
  /** Enter، أو انتهاء الجملة المنطوقة. */
  onSubmit?: (text: string, from: "keyboard" | "voice") => void;
  /** يختار من احتمالات المتعرّف ما يناسب بيانات الصفحة. */
  best?: (alternatives: readonly string[]) => string;
  label: string;
  placeholder?: string;
  className?: string;
  size?: "md" | "lg";
  inputRef?: Ref<HTMLInputElement>;
  trailing?: ReactNode;
}) {
  const id = useId();
  const own = useRef<HTMLInputElement>(null);
  useImperativeHandle(inputRef, () => own.current!, []);
  const voice = useVoice({
    onInterim: onChange,
    onHeard: (h) => {
      const text = (best ? best(h.alternatives) : h.text).trim();
      onChange(text);
      playCue("scan");
      onSubmit?.(text, "voice");
    },
  });
  const listening = voice.state !== "idle";
  const tall = size === "lg";
  return (
    <div className={`space-y-2 ${className}`}>
      <div
        className={`flex items-center gap-1 rounded-xl border bg-canvas/60 pe-1 transition-[border-color,box-shadow] duration-150 focus-within:border-brand-500 focus-within:shadow-[0_0_0_3px_rgb(var(--brand-ring-rgb)/0.25)] ${
          listening ? "border-gold shadow-[0_0_0_3px_rgb(241_198_130/0.22)]" : "border-ink-300/80"
        }`}
      >
        <label htmlFor={id} className="flex shrink-0 items-center ps-3 text-ink-400">
          <Icon name="search" className="size-4" />
          <span className="sr-only">{label}</span>
        </label>
        <input
          {...native}
          id={id}
          ref={own}
          type="search"
          enterKeyHint={native.enterKeyHint ?? "search"}
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            native.onKeyDown?.(e);
            if (e.defaultPrevented) return;
            if (e.key === "Enter" && onSubmit) {
              e.preventDefault();
              onSubmit(value, "keyboard");
            } else if (e.key === "Escape" && (value || listening)) {
              e.stopPropagation();
              voice.cancel();
              onChange("");
            }
          }}
          placeholder={typedHint(listening ? (voice.state === "starting" ? "لحظة…" : "تكلّم الآن…") : placeholder)}
          className={`no-search-x min-w-0 flex-1 bg-transparent px-1 text-ink-900 outline-none placeholder:text-ink-400 focus-visible:outline-none ${tall ? "h-12 text-base" : "h-10 text-sm"}`}
        />
        {value && !listening ? (
          <button
            type="button"
            onClick={() => {
              onChange("");
              own.current?.focus();
            }}
            aria-label="مسح البحث"
            className="flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-400 hover:bg-ink-900/[0.06] hover:text-ink-900"
          >
            <Icon name="x" className="size-4" />
          </button>
        ) : null}
        <MicToggle voice={voice} />
        {trailing}
      </div>
      <span role="status" aria-live="polite" className="sr-only">
        {listening ? "أستمع" : ""}
      </span>
      <VoiceFailureNote voice={voice} />
    </div>
  );
}
