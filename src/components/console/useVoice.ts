"use client";
// صوت غرفة التحكم: مستوى الميكروفون الفعلي (لموجة القرص والعدّاد)، والنطق ثم المتابعة، وفهم «نفّذ» و«إلغاء».
// التعرف على الكلام نفسه في lib/voice/speech.ts (مشترك مع بقية النظام).
import { normalizeArabic } from "@/lib/voice/interpret";
import { canSpeak } from "@/lib/voice/speak";

export { useMicLevel } from "@/lib/voice/level";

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
