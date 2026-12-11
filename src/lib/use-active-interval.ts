"use client";
// تحديث دوري لا يوقظ قاعدة البيانات بلا داعٍ: يعمل فقط والتبويب ظاهر والمستخدم نشط فعلاً.
// بعد IDLE_MS بلا تفاعل (فأرة/لوحة مفاتيح/لمس/تمرير) يتوقف تماماً، فتنام قاعدة البيانات السحابية
// (Neon تنام بعد 5 دقائق بلا طلبات). أول تفاعل بعد التوقف يجلب التحديث فوراً ثم يستأنف الدورة.
import { useEffect, useRef } from "react";

export const IDLE_MS = 2 * 60_000;
const ACTIVITY = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const;

export function useActiveInterval(callback: () => void, everyMs: number, idleMs: number = IDLE_MS): void {
  const saved = useRef(callback);
  useEffect(() => {
    saved.current = callback;
  }, [callback]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    let lastActive = Date.now();

    const stop = () => {
      clearInterval(timer);
      timer = undefined;
    };
    const tick = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastActive > idleMs) {
        stop(); // خامل أو مخفي: لا طلبات حتى يعود المستخدم
        return;
      }
      saved.current();
    };
    const start = () => {
      if (!timer && document.visibilityState === "visible") timer = setInterval(tick, everyMs);
    };
    const onActivity = () => {
      const wasIdle = !timer;
      lastActive = Date.now();
      if (wasIdle && document.visibilityState === "visible") {
        saved.current(); // عاد بعد خمول: حدّث فوراً
        start();
      }
    };
    const onVisibility = () => (document.visibilityState === "visible" ? onActivity() : stop());

    start();
    for (const e of ACTIVITY) window.addEventListener(e, onActivity, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      for (const e of ACTIVITY) window.removeEventListener(e, onActivity);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [everyMs, idleMs]);
}
