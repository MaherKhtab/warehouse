"use client";
// مستوى الصوت الفعلي أثناء الاستماع (0..1)، لموجة الميكروفون وقرص غرفة التحكم. لا حركة بلا صوت.
import { useEffect, useRef, type RefObject } from "react";

/**
 * على الحاسوب من الميكروفون مباشرة؛ وعلى الهاتف يحتكر التعرف على الكلام الميكروفون، فيُستنتج من وصول كلمات
 * جديدة (`heard`): نبضة لكل كلمة سُمعت فعلاً.
 */
export function useMicLevel(active: boolean, heard: string): RefObject<number> {
  const level = useRef(0);
  const pulse = useRef(0);

  useEffect(() => {
    if (heard) pulse.current = performance.now();
  }, [heard]);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    let frame = 0;
    let stream: MediaStream | null = null;
    let audio: AudioContext | null = null;
    let read: (() => number) | null = null;

    const phone = window.matchMedia("(pointer: coarse)").matches;
    if (!phone && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((s) => {
          if (!alive) {
            s.getTracks().forEach((t) => t.stop());
            return;
          }
          stream = s;
          audio = new AudioContext();
          const node = audio.createAnalyser();
          node.fftSize = 512;
          audio.createMediaStreamSource(s).connect(node);
          const data = new Uint8Array(node.fftSize);
          read = () => {
            node.getByteTimeDomainData(data);
            let sum = 0;
            for (const v of data) sum += ((v - 128) / 128) ** 2;
            return Math.min(1, Math.sqrt(sum / data.length) * 5);
          };
        })
        .catch(() => undefined); // رُفض أو مشغول: تكفي نبضات الكلمات
    }
    const step = (now: number) => {
      const since = now - pulse.current;
      const words = pulse.current > 0 && since < 420 ? 0.7 * (1 - since / 420) : 0;
      level.current = Math.max(read?.() ?? 0, words);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      level.current = 0;
      stream?.getTracks().forEach((t) => t.stop());
      void audio?.close().catch(() => undefined);
    };
  }, [active]);

  return level;
}
