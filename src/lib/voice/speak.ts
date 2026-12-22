"use client";
// قراءة نص بالعربية بصوت المتصفح (speechSynthesis) — بلا خادم. يختار صوتاً عربياً إن وُجد.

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

export function speak(text: string): void {
  if (!canSpeak()) return;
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
