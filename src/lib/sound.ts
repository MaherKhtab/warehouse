"use client";
// تنبيهات صوتية خفيفة مولّدة بـ WebAudio (بلا ملفات صوت): نجاح، مسح، حفظ محلي، خطأ.
// الكتم محفوظ على الجهاز، ومتزامن بين المكونات عبر useSyncExternalStore.
import { useSyncExternalStore } from "react";

export type SoundCue = "success" | "scan" | "queued" | "error";

const STORAGE_KEY = "warehouse:sound-muted";
const listeners = new Set<() => void>();
let ctx: AudioContext | null = null;

function readMuted(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

let muted = typeof window === "undefined" ? false : readMuted();

export function isMuted(): boolean {
  return muted;
}

export function setMuted(value: boolean): void {
  muted = value;
  try {
    localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
  } catch {
    // التخزين غير متاح (وضع خاص): يبقى الإعداد لهذه الجلسة فقط
  }
  listeners.forEach((l) => l());
}

export function useSoundMuted(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => muted,
    () => false,
  );
}

// كل نغمة: [تردد Hz، بداية بالثواني، مدة]. قصيرة وناعمة كي لا تزعج في المستودع.
const CUES: Record<SoundCue, { wave: OscillatorType; notes: readonly [number, number, number][]; gain: number }> = {
  scan: { wave: "square", notes: [[1760, 0, 0.06]], gain: 0.05 },
  success: { wave: "sine", notes: [[660, 0, 0.1], [990, 0.09, 0.16]], gain: 0.12 },
  queued: { wave: "triangle", notes: [[520, 0, 0.12], [520, 0.16, 0.12]], gain: 0.1 },
  error: { wave: "sawtooth", notes: [[220, 0, 0.16], [165, 0.15, 0.24]], gain: 0.07 },
};

/** يشغّل تنبيهاً صوتياً (يُتجاهل بصمت إن كان مكتوماً أو المتصفح لا يدعم WebAudio). */
export function playCue(cue: SoundCue): void {
  if (muted || typeof window === "undefined") return;
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx ??= new Ctor();
    if (ctx.state === "suspended") void ctx.resume();
    const { wave, notes, gain } = CUES[cue];
    const now = ctx.currentTime;
    for (const [freq, start, duration] of notes) {
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = wave;
      osc.frequency.value = freq;
      // غلاف سريع يمنع الطقطقة
      amp.gain.setValueAtTime(0, now + start);
      amp.gain.linearRampToValueAtTime(gain, now + start + 0.01);
      amp.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);
      osc.connect(amp).connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + duration + 0.02);
    }
  } catch {
    // الصوت تحسين اختياري؛ لا يعطّل العمل أبداً
  }
}
