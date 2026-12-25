"use client";
// صوت غرفة التحكم: مستوى الميكروفون الفعلي (لموجة القرص والعدّاد)، والنطق ثم المتابعة، وفهم «نفّذ» و«إلغاء».
// التعرف على الكلام نفسه في lib/voice/speech.ts (مشترك مع بقية النظام).
import { useEffect, useRef, type RefObject } from "react";
import { normalizeArabic } from "@/lib/voice/interpret";
import { canSpeak } from "@/lib/voice/speak";

/**
 * مستوى الصوت 0..1 أثناء الاستماع. على الحاسوب من الميكروفون مباشرة؛ وعلى الهاتف يحتكر التعرف على الكلام
 * الميكروفون، فيُستنتج من وصول كلمات جديدة (`heard`): نبضة لكل كلمة سُمعت فعلاً. لا حركة بلا صوت.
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

function arabicVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => v.lang.startsWith("ar-SY")) ?? voices.find((v) => v.lang.startsWith("ar-LB")) ?? voices.find((v) => v.lang.startsWith("ar")) ?? null;
}

/** ينطق ثم يستدعي `then` بعد انتهاء النطق (حتى لا يسمع الميكروفون صوت الجهاز). يعيد دالة إيقاف. */
export function speakThen(text: string, then?: () => void): () => void {
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(guard);
    then?.();
  };
  // بعض المتصفحات لا ترسل حدث الانتهاء: مهلة حسب طول الجملة
  const guard = setTimeout(finish, 2500 + text.length * 110);
  if (!canSpeak()) {
    setTimeout(finish, 0);
    return () => { done = true; clearTimeout(guard); };
  }
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "ar-SA";
    const voice = arabicVoice();
    if (voice) u.voice = voice;
    u.onend = () => setTimeout(finish, 160);
    u.onerror = finish;
    window.speechSynthesis.speak(u);
  } catch {
    finish();
  }
  return () => {
    done = true;
    clearTimeout(guard);
    window.speechSynthesis.cancel();
  };
}

const YES = ["نعم", "ايوا", "ايوه", "اي", "ايه", "نفذ", "نفذها", "نفذهم", "تمام", "ماشي", "موافق", "اوكي", "اوك", "اكيد", "يلا", "طيب", "صح", "امشي"].map(normalizeArabic);
const NO = ["لا", "لأ", "الغ", "الغي", "الغاء", "الغيها", "كنسل", "بلا", "بلاها", "وقف", "انسى", "خلص", "بطل"].map(normalizeArabic);

/** «نفّذ» / «إلغاء» / غيرهما (جملة جديدة تُعامل كأمر معدَّل). الجواب قصير دائماً: ثلاث كلمات فأقل. */
export function spokenAnswer(text: string): "yes" | "no" | "other" {
  const words = normalizeArabic(text).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 3) return "other";
  if (words.some((w) => NO.includes(w))) return "no";
  if (words.some((w) => YES.includes(w))) return "yes";
  return "other";
}
