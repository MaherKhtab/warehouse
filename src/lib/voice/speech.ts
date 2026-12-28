"use client";
// واجهة مبسطة فوق محرّك الاستماع (recognizer.ts) لمن يحتاج جملة واحدة ونصها: محادثة غرفة التحكم والإدخال الصوتي.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { DESKTOP } from "@/core/edition";
import { FAILURE_TEXT, voiceSupported, voiceViaBrowser, type Heard } from "./recognizer";
import { useVoice } from "./useVoice";

export type SpeechState = "idle" | "listening" | "done" | "error";

/** يدعم المتصفح التعرف على الكلام؟ (false أثناء العرض على الخادم لتطابق الترطيب) */
export function useSpeechSupported(): boolean {
  return useSyncExternalStore(
    () => () => {},
    voiceSupported,
    () => false,
  );
}

/** أزرار الميكروفون: دائماً في الموقع، وفي التطبيقات حيث توجد وصلة الصوت وحدها (ويندوز، لا الهاتف). */
export function useVoiceButtons(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => !DESKTOP || voiceViaBrowser(),
    () => !DESKTOP,
  );
}

/** choose: يختار من احتمالات المتعرّف ما تفهمه الشاشة (الافتراضي: الأول). */
export function useSpeechRecognition(choose?: (alternatives: readonly string[]) => string) {
  const [state, setState] = useState<SpeechState>("idle");
  const [transcript, setTranscript] = useState("");
  const pick = useRef(choose);
  useEffect(() => {
    pick.current = choose;
  });
  const voice = useVoice({
    onInterim: setTranscript,
    onHeard: (h: Heard) => {
      setTranscript(pick.current?.(h.alternatives) ?? h.text);
      setState("done");
    },
  });
  const { start: open, cancel, dismiss } = voice;

  const start = useCallback(() => {
    setTranscript("");
    setState("listening");
    open();
  }, [open]);
  const reset = useCallback(() => {
    cancel();
    dismiss();
    setState("idle");
    setTranscript("");
  }, [cancel, dismiss]);

  const failed = state === "listening" && voice.failure !== null;
  return {
    state: failed ? ("error" as const) : state,
    transcript,
    error: voice.failure ? `${FAILURE_TEXT[voice.failure].title}. ${FAILURE_TEXT[voice.failure].help}` : "",
    start,
    stop: voice.stop,
    reset,
    level: voice.level,
  };
}
