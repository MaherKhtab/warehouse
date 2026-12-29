// التعرف على الكلام العربي فوق Web Speech، بما يصلح لمحل حقيقي: هاتف أندرويد، آيفون، وحاسوب.
// ما يعالجه ولا تعالجه الواجهة الأصلية:
//   - أندرويد يكرر النتيجة («كاسات» ثم «كاسات زرقا» كنتيجتين نهائيتين): نجمعها كنص واحد بلا تكرار.
//   - آيفون لا يعلن «النهائي» أحياناً، ومتصفحات لا ترسل حدث الانتهاء: مؤقّت صمت ومؤقّت حراسة.
//   - اللهجة: السورية ثم اللبنانية ثم الأردنية ثم الفصحى، ويُحفظ أول ما يعمل على الجهاز.
//   - انقطاع خدمة التعرف لحظة: محاولة ثانية وحدها قبل أن تظهر رسالة.
//   - خمسة احتمالات لكل جملة: من يسأل يختار ما يطابق أصنافه (lib/search).
// منطق بلا React: الواجهة في useVoice.ts، والاختبار بمتعرّف وهمي (test/voice-recognizer.test.ts).

export interface SpeechAlternative {
  readonly transcript: string;
  readonly confidence?: number;
}
export interface SpeechResult {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [k: number]: SpeechAlternative;
}
export interface SpeechEventLike {
  readonly results: { readonly length: number; readonly [i: number]: SpeechResult };
}
export interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onresult: ((e: SpeechEventLike) => void) | null;
  onerror: ((e: { error: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export type RecognitionCtor = (new () => RecognitionLike) & {
  /** تطبيق سطح المكتب: يسمع عبر نافذة Chrome (desktop/voice.cjs)، وأول فتح لها يأخذ وقتاً وإذناً. */
  viaBrowser?: boolean;
};

export type VoiceFailure = "unsupported" | "insecure" | "denied" | "no-mic" | "no-speech" | "offline" | "service" | "busy" | "no-browser";

export interface Heard {
  /** أفضل ما فهمه المتعرّف. */
  text: string;
  /** كل الاحتمالات، الأفضل أولاً، بلا تكرار. */
  alternatives: string[];
}

export interface RecognizerEvents {
  onListening?: () => void;
  onInterim?: (text: string) => void;
  onHeard: (heard: Heard) => void;
  onFailure: (failure: VoiceFailure) => void;
  onEnd?: () => void;
}

export interface RecognizerEnv {
  Ctor: RecognitionCtor | null;
  secure: boolean;
  online: () => boolean;
  /** أندرويد وآيفون: الاستماع المتصل فيهما يكرر أو يعلق، فنعيد البدء بدلاً منه. */
  phone: boolean;
  /** مهلة بدء الاستماع إن خالفت المعتاد. */
  startWatchMs?: number;
  langs: readonly string[];
  remember?: (lang: string) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

/** صمت بعد آخر كلمة يُنهي الجملة. */
export const SILENCE_MS = 1300;
/** لم يبدأ المتصفح أو لم يُنهِ خلالها: نتصرف نيابة عنه. */
const START_WATCH_MS = 5000;
const STOP_WATCH_MS = 2200;
/** لا كلام إطلاقاً. */
const IDLE_MS = 9000;

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** يجمع مقاطع المتعرّف بلا تكرار: التراكمي يحل محل سابقه، والمتداخل يُوصل من موضع التداخل. */
export function mergeTranscripts(prev: string, next: string): string {
  const a = clean(prev);
  const b = clean(next);
  if (!a) return b;
  if (!b || a === b || a.endsWith(` ${b}`)) return a;
  if (b.startsWith(a)) return b;
  const left = a.split(" ");
  const right = b.split(" ");
  for (let n = Math.min(left.length, right.length); n > 0; n--) {
    if (left.slice(-n).join(" ") === right.slice(0, n).join(" ")) return [...left, ...right.slice(n)].join(" ");
  }
  return `${a} ${b}`;
}

/** نص النتائج كلها، واحتمالات آخر مقطع منها موصولة بما قبله. */
export function readResults(e: SpeechEventLike): { text: string; final: boolean; alternatives: string[] } {
  let before = "";
  let text = "";
  let final = e.results.length > 0;
  for (let i = 0; i < e.results.length; i++) {
    const r = e.results[i]!;
    before = text;
    text = mergeTranscripts(text, r[0]?.transcript ?? "");
    // أندرويد يعلّم المؤقت «نهائياً» بثقة صفر: لا نعدّه نهائياً
    if (!r.isFinal || r[0]?.confidence === 0) final = false;
  }
  const last = e.results[e.results.length - 1];
  const alternatives: string[] = [];
  for (let k = 0; last && k < last.length; k++) {
    const alt = mergeTranscripts(before, last[k]?.transcript ?? "");
    if (alt && !alternatives.includes(alt)) alternatives.push(alt);
  }
  if (text && !alternatives.includes(text)) alternatives.unshift(text);
  return { text, final, alternatives };
}

/** جلسة استماع واحدة: من الضغط على الميكروفون حتى جملة مفهومة أو سبب واضح. */
export class Recognizer {
  #rec: RecognitionLike | null = null;
  #heard: Heard = { text: "", alternatives: [] };
  #lang = 0;
  #retried = false;
  #done = false;
  #failure: VoiceFailure | null = null;
  #timers = new Map<string, unknown>();
  readonly #set: (fn: () => void, ms: number) => unknown;
  readonly #clear: (id: unknown) => void;

  constructor(
    private readonly env: RecognizerEnv,
    private readonly events: RecognizerEvents,
  ) {
    this.#set = env.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.#clear = env.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
  }

  start(): void {
    if (!this.env.secure) return this.#fail("insecure");
    if (!this.env.Ctor) return this.#fail("unsupported");
    this.#open();
  }

  /** انتهى الكلام: نأخذ ما سُمع. */
  stop(): void {
    if (this.#done) return;
    this.#stopTimer("silence");
    this.#stopTimer("idle");
    this.#timer("stopping", STOP_WATCH_MS, () => this.#finish());
    try {
      this.#rec?.stop();
    } catch {
      this.#finish();
    }
  }

  /** إلغاء بلا نتيجة. */
  cancel(): void {
    this.#done = true;
    this.#stopAll();
    this.#release();
  }

  #open(): void {
    const rec = new this.env.Ctor!();
    this.#rec = rec;
    this.#failure = null;
    rec.lang = this.env.langs[this.#lang] ?? "ar-SA";
    rec.interimResults = true;
    rec.continuous = !this.env.phone;
    rec.maxAlternatives = 5;
    const mine = (fn: () => void) => () => {
      if (this.#rec === rec && !this.#done) fn();
    };
    rec.onstart = mine(() => {
      this.#stopTimer("starting");
      this.env.remember?.(rec.lang);
      this.events.onListening?.();
      this.#timer("idle", IDLE_MS, () => this.stop());
    });
    rec.onspeechstart = mine(() => this.#stopTimer("idle"));
    rec.onresult = (e) => {
      if (this.#rec !== rec || this.#done) return;
      this.#stopTimer("starting");
      this.#stopTimer("idle");
      const r = readResults(e);
      if (!r.text) return;
      this.#heard = { text: r.text, alternatives: r.alternatives };
      this.events.onInterim?.(r.text);
      this.#timer("silence", r.final ? SILENCE_MS * 0.55 : SILENCE_MS, () => this.stop());
    };
    rec.onerror = (e) => {
      if (this.#rec !== rec || this.#done) return;
      this.#error(e.error);
    };
    rec.onend = mine(() => this.#ended());
    this.#timer("starting", this.env.startWatchMs ?? START_WATCH_MS, () => this.#error("network"));
    try {
      rec.start();
    } catch {
      // جلسة سابقة لم تُغلق بعد في المتصفح: ننتظر لحظة ونعيد مرة
      if (this.#retried) return this.#fail("busy");
      this.#retried = true;
      this.#release();
      this.#timer("reopen", 350, () => this.#open());
    }
  }

  #error(code: string): void {
    if (code === "aborted" && this.#heard.text) return;
    if (code === "language-not-supported" && this.#lang + 1 < this.env.langs.length) {
      this.#lang++;
      this.#reopen();
      return;
    }
    if ((code === "network" || code === "aborted") && !this.#heard.text && !this.#retried && this.env.online()) {
      this.#retried = true;
      this.#reopen();
      return;
    }
    this.#failure =
      code === "no-browser" || code === "offline" ? code : code === "not-allowed" ? "denied" : code === "audio-capture" ? "no-mic" : code === "no-speech" ? "no-speech" : !this.env.online() ? "offline" : code === "aborted" ? "busy" : "service";
    // بعض المتصفحات لا ترسل onend بعد الخطأ
    this.#timer("stopping", 400, () => this.#ended());
  }

  #reopen(): void {
    this.#stopAll();
    this.#release();
    this.#timer("reopen", 250, () => this.#open());
  }

  #ended(): void {
    if (this.#heard.text) return this.#finish();
    this.#fail(this.#failure ?? "no-speech");
  }

  #finish(): void {
    if (this.#done) return;
    if (!this.#heard.text) return this.#fail(this.#failure ?? "no-speech");
    this.#done = true;
    this.#stopAll();
    this.#release();
    this.events.onHeard(this.#heard);
    this.events.onEnd?.();
  }

  #fail(failure: VoiceFailure): void {
    if (this.#done) return;
    this.#done = true;
    this.#stopAll();
    this.#release();
    this.events.onFailure(failure);
    this.events.onEnd?.();
  }

  #release(): void {
    const rec = this.#rec;
    this.#rec = null;
    try {
      rec?.abort();
    } catch {
      // أُغلق وحده
    }
  }

  #timer(name: string, ms: number, fn: () => void): void {
    this.#stopTimer(name);
    this.#timers.set(
      name,
      this.#set(() => {
        this.#timers.delete(name);
        if (!this.#done) fn();
      }, ms),
    );
  }
  #stopTimer(name: string): void {
    const id = this.#timers.get(name);
    if (id !== undefined) this.#clear(id);
    this.#timers.delete(name);
  }
  #stopAll(): void {
    for (const name of [...this.#timers.keys()]) this.#stopTimer(name);
  }
}

/** ما يقال للمستخدم، وما يفعله. */
export const FAILURE_TEXT: Readonly<Record<VoiceFailure, { title: string; help: string }>> = {
  unsupported: { title: "هذا المتصفح لا يسمع الكلام", help: "افتح الموقع في Chrome أو Edge أو Safari، أو استعمل ميكروفون لوحة المفاتيح في خانة البحث: النتيجة نفسها." },
  insecure: { title: "الميكروفون يحتاج رابطاً آمناً", help: "افتح الموقع برابط يبدأ بـ https." },
  denied: { title: "الميكروفون غير مسموح لهذا الموقع", help: "اضغط القفل بجانب عنوان الموقع، ثم الأذونات، واسمح بالميكروفون. وفي آيفون: الإعدادات ثم Safari ثم الميكروفون." },
  "no-mic": { title: "لا يوجد ميكروفون", help: "صِل ميكروفوناً أو سماعة، أو جرّب من هاتفك." },
  "no-speech": { title: "لم أسمع شيئاً", help: "اضغط وتكلّم مباشرة، والهاتف قريب منك." },
  offline: { title: "الصوت يحتاج إنترنت", help: "اكتب ما تريد: البحث بالكتابة يعمل دون اتصال." },
  service: { title: "خدمة الصوت لا تجيب الآن", help: "أعد المحاولة، أو استعمل ميكروفون لوحة المفاتيح في خانة البحث." },
  "no-browser": { title: "الصوت يحتاج متصفح Chrome", help: "ثبّت Google Chrome على هذا الجهاز ثم أعد المحاولة. الكتابة والباركود يعملان دونه." },
  busy: { title: "الميكروفون مشغول", help: "أغلق أي تطبيق يستعمله ثم أعد المحاولة." },
};

const LANG_KEY = "kairos:voice-lang";
const LANGS = ["ar-SY", "ar-LB", "ar-JO", "ar-SA"] as const;

/** بيئة المتصفح الحقيقية. */
export function browserEnv(): RecognizerEnv {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(LANG_KEY);
  } catch {
    // تصفح خاص
  }
  const first = LANGS.find((l) => l === saved);
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
  return {
    Ctor,
    // حتى يفتح Chrome ويسمح المستخدم بالميكروفون
    ...(Ctor?.viaBrowser ? { startWatchMs: 60_000 } : {}),
    secure: window.isSecureContext,
    online: () => navigator.onLine,
    phone: /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)),
    langs: first ? [first, ...LANGS.filter((l) => l !== first)] : LANGS,
    remember: (lang) => {
      try {
        localStorage.setItem(LANG_KEY, lang);
      } catch {
        // لا يهم
      }
    },
  };
}

export function voiceSupported(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition);
}

export function voiceViaBrowser(): boolean {
  return Boolean((window as unknown as { SpeechRecognition?: RecognitionCtor }).SpeechRecognition?.viaBrowser);
}
