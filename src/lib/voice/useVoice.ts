"use client";
// جلسة الصوت في الواجهة: زر واحد، حالة واحدة، وميكروفون واحد في الصفحة كلها (فتحُ آخر يغلق الأول).
// handsFree: يبقى يستمع جملة بعد جملة حتى يوقفه المستخدم — للكاشير ويداه مشغولتان.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useMicLevel } from "./level";
import { Recognizer, browserEnv, type Heard, type VoiceFailure } from "./recognizer";

export type VoiceState = "idle" | "starting" | "listening";

/** الجلسة المفتوحة الآن في الصفحة. */
interface Open {
  cancel: () => void;
}
let current: Open | null = null;

export interface VoiceSession {
  state: VoiceState;
  /** ما يُسمع الآن، كلمة بكلمة. */
  interim: string;
  failure: VoiceFailure | null;
  level: RefObject<number>;
  start: () => void;
  /** انتهيت من الكلام: خذ ما سمعت. */
  stop: () => void;
  /** أغلق بلا نتيجة. */
  cancel: () => void;
  dismiss: () => void;
}

export function useVoice({ onHeard, onInterim, handsFree = false, pause }: { onHeard: (heard: Heard) => void; onInterim?: (text: string) => void; handsFree?: boolean; /** يوقف الاستماع مؤقتاً (الجهاز ينطق الآن، فلا يسمع نفسه). */ pause?: () => boolean }): VoiceSession {
  const [state, setState] = useState<VoiceState>("idle");
  const [interim, setInterim] = useState("");
  const [failure, setFailure] = useState<VoiceFailure | null>(null);
  const session = useRef<Recognizer | null>(null);
  const wanted = useRef(false);
  const quiet = useRef(0);
  const again = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef({ onHeard, onInterim, handsFree, pause });
  useEffect(() => {
    latest.current = { onHeard, onInterim, handsFree, pause };
  });

  const self = useRef<Open | null>(null);
  const openRef = useRef<() => void>(() => {});

  const close = useCallback(() => {
    wanted.current = false;
    clearTimeout(again.current);
    session.current?.cancel();
    session.current = null;
    if (current !== null && current === self.current) current = null;
    setState("idle");
    setInterim("");
  }, []);

  const open = useCallback(() => {
    const r = new Recognizer(browserEnv(), {
      onListening: () => setState("listening"),
      onInterim: (text) => {
        quiet.current = 0;
        setInterim(text);
        latest.current.onInterim?.(text);
      },
      onHeard: (heard) => {
        quiet.current = 0;
        setInterim("");
        latest.current.onHeard(heard);
        next();
      },
      onFailure: (f) => {
        // في الوضع المتصل الصمت ليس خطأً: ننتظر مرتين ثم نغلق بهدوء
        if (latest.current.handsFree && f === "no-speech" && ++quiet.current < 3) return next();
        wanted.current = false;
        session.current = null;
        setState("idle");
        setInterim("");
        setFailure(latest.current.handsFree && f === "no-speech" ? null : f);
      },
    });
    session.current = r;
    r.start();

    function next() {
      session.current = null;
      if (!wanted.current || !latest.current.handsFree) {
        wanted.current = false;
        setState("idle");
        return;
      }
      const resume = () => {
        if (!wanted.current) return;
        if (latest.current.pause?.()) again.current = setTimeout(resume, 200);
        else openRef.current();
      };
      again.current = setTimeout(resume, 180);
    }
  }, []);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const start = useCallback(() => {
    if (current && current !== self.current) current.cancel();
    close();
    self.current = { cancel: close };
    current = self.current;
    wanted.current = true;
    quiet.current = 0;
    setFailure(null);
    setState("starting");
    try {
      window.speechSynthesis?.cancel(); // لا يسمع الجهاز صوته
      navigator.vibrate?.(12);
    } catch {
      // غير متاح
    }
    open();
  }, [close, open]);

  const stop = useCallback(() => {
    wanted.current = false;
    clearTimeout(again.current);
    if (session.current) session.current.stop();
    else setState("idle");
  }, []);

  // مغادرة الصفحة أو إخفاء التبويب يغلق الميكروفون دائماً
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && close();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      wanted.current = false;
      clearTimeout(again.current);
      session.current?.cancel();
      if (current !== null && current === self.current) current = null;
    };
  }, [close]);

  const level = useMicLevel(state === "listening", interim);
  const dismiss = useCallback(() => setFailure(null), []);
  return { state, interim, failure, level, start, stop, cancel: close, dismiss };
}
