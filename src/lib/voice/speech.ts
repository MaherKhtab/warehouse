"use client";
// غلاف Web Speech API للتعرف على الكلام العربي. الأنواع معرّفة محلياً لأن الواجهة غير موحّدة بين المتصفحات.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

interface RecognitionResult {
  readonly isFinal: boolean;
  readonly 0: { readonly transcript: string };
}
interface RecognitionEvent {
  readonly resultIndex: number;
  readonly results: { readonly length: number; readonly [i: number]: RecognitionResult };
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function getCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const ERRORS: Record<string, string> = {
  "not-allowed": "لم يُسمح باستخدام الميكروفون. فعّله من إعدادات المتصفح.",
  "service-not-allowed": "خدمة التعرف على الكلام غير متاحة في هذا المتصفح.",
  "no-speech": "لم أسمع شيئاً. حاول مجدداً وتحدث بوضوح.",
  "audio-capture": "لا يوجد ميكروفون متصل.",
  network: "التعرف على الكلام يحتاج اتصالاً بالإنترنت في هذا المتصفح.",
  aborted: "",
};

export type SpeechState = "idle" | "listening" | "done" | "error";

/** يدعم المتصفح التعرف على الكلام؟ (false أثناء العرض على الخادم لتطابق الترطيب) */
export function useSpeechSupported(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => getCtor() !== null,
    () => false,
  );
}

export function useSpeechRecognition(lang = "ar-SA") {
  const [state, setState] = useState<SpeechState>("idle");
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState("");
  const recRef = useRef<Recognition | null>(null);

  useEffect(() => () => recRef.current?.abort(), []);

  const start = useCallback(() => {
    const Ctor = getCtor();
    if (!Ctor) {
      setState("error");
      setError("متصفحك لا يدعم الإدخال الصوتي. جرّب Chrome أو Edge، أو استخدم المسح والكتابة.");
      return;
    }
    recRef.current?.abort();
    const rec = new Ctor();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = "";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i] as RecognitionResult;
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      setTranscript((finalText + interim).trim());
    };
    rec.onerror = (e) => {
      const message = ERRORS[e.error] ?? "تعذر التعرف على الكلام.";
      if (message) {
        setError(message);
        setState("error");
      }
    };
    rec.onend = () => {
      setState((s) => (s === "listening" ? (finalText.trim() ? "done" : "error") : s));
      setError((m) => m || (finalText.trim() ? "" : ERRORS["no-speech"] ?? ""));
      if (finalText.trim()) setTranscript(finalText.trim());
    };
    recRef.current = rec;
    setTranscript("");
    setError("");
    setState("listening");
    try {
      rec.start();
    } catch {
      setState("error");
      setError("تعذر بدء الاستماع. حاول مرة أخرى.");
    }
  }, [lang]);

  const stop = useCallback(() => recRef.current?.stop(), []);
  const reset = useCallback(() => {
    recRef.current?.abort();
    setState("idle");
    setTranscript("");
    setError("");
  }, []);

  return { state, transcript, error, start, stop, reset };
}
