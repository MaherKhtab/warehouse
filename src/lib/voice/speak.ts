"use client";
// قراءة نص بالعربية بصوت المتصفح (speechSynthesis) — بلا خادم. يختار صوتاً عربياً إن وُجد.

import { isMuted } from "@/lib/sound";

let cached: SpeechSynthesisVoice | null | undefined;

function arabicVoice(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  if (cached !== undefined && cached !== null) return cached;
  const voices = window.speechSynthesis.getVoices();
  cached = voices.find((v) => v.lang.startsWith("ar-SY")) ?? voices.find((v) => v.lang.startsWith("ar")) ?? null;
  return cached;
}

export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/** الجهاز ينطق الآن؟ يُنتظر حتى يسكت قبل فتح الميكروفون، فلا يسمع نفسه. */
export function isSpeaking(): boolean {
  return canSpeak() && window.speechSynthesis.speaking;
}

export function speak(text: string): void {
  if (!canSpeak() || !text || isMuted()) return; // زر كتم الصوت في الأعلى يسكت النطق أيضاً
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "ar-SA";
    const v = arabicVoice();
    if (v) u.voice = v;
    u.rate = 1;
    window.speechSynthesis.speak(u);
  } catch {
    // بعض المتصفحات تمنع القراءة قبل أول تفاعل؛ لا شيء يتعطل
  }
}
