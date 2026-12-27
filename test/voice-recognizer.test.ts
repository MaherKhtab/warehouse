// محرّك الاستماع بمتعرّف وهمي يقلّد عيوب المتصفحات الحقيقية: أندرويد، آيفون، حاسوب، وانقطاع الخدمة.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Recognizer, SILENCE_MS, mergeTranscripts, readResults, type RecognitionLike, type RecognizerEnv, type SpeechEventLike } from "../src/lib/voice/recognizer";

type Seg = { t: string[]; final?: boolean; conf?: number };
const event = (...segs: Seg[]): SpeechEventLike => ({
  results: Object.assign(
    segs.map((s) => Object.assign(s.t.map((transcript, k) => ({ transcript, confidence: s.conf ?? 0.9 - k * 0.1 })), { isFinal: Boolean(s.final) })),
  ) as unknown as SpeechEventLike["results"],
});

let made: Fake[] = [];
class Fake implements RecognitionLike {
  lang = "";
  interimResults = false;
  continuous = false;
  maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onspeechstart: (() => void) | null = null;
  onresult: ((e: SpeechEventLike) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  stopped = false;
  aborted = false;
  constructor() {
    made.push(this);
  }
  start() {}
  stop() {
    this.stopped = true;
  }
  abort() {
    this.aborted = true;
  }
}

const setup = (over: Partial<RecognizerEnv> = {}) => {
  const heard = vi.fn();
  const failed = vi.fn();
  const interim = vi.fn();
  const remember = vi.fn();
  const r = new Recognizer({ Ctor: Fake, secure: true, online: () => true, phone: false, langs: ["ar-SY", "ar-LB", "ar-SA"], remember, ...over }, { onHeard: heard, onFailure: failed, onInterim: interim });
  return { r, heard, failed, interim, remember };
};
const rec = () => made[made.length - 1]!;

beforeEach(() => {
  made = [];
  vi.useFakeTimers();
});

describe("joining transcripts", () => {
  it("cumulative, repeated and overlapping pieces become one sentence", () => {
    expect(mergeTranscripts("كاسات", "كاسات زرقا")).toBe("كاسات زرقا");
    expect(mergeTranscripts("كاسات زرقا", "زرقا")).toBe("كاسات زرقا");
    expect(mergeTranscripts("تلات كاسات", "كاسات زرقا")).toBe("تلات كاسات زرقا");
    expect(mergeTranscripts("كاسات", "صحون")).toBe("كاسات صحون");
  });
  it("Android marks a passing guess as final with zero confidence", () => {
    const r = readResults(event({ t: ["كاسات"], final: true, conf: 0 }, { t: ["كاسات زرقا"], final: true, conf: 0 }));
    expect(r).toMatchObject({ text: "كاسات زرقا", final: false });
  });
  it("keeps every alternative of the last piece, joined to what came before", () => {
    const r = readResults(event({ t: ["بدي"], final: true }, { t: ["خوضة", "خوذة"], final: true }));
    expect(r.alternatives).toEqual(["بدي خوضة", "بدي خوذة"]);
  });
});

describe("a listening session", () => {
  it("ends by itself after a short silence and returns the sentence with its alternatives", () => {
    const { r, heard, interim, remember } = setup();
    r.start();
    rec().onstart?.();
    rec().onresult?.(event({ t: ["كاسات"] }));
    rec().onresult?.(event({ t: ["كاسات زرقا", "كاسات زرقاء"], final: true }));
    expect(interim).toHaveBeenLastCalledWith("كاسات زرقا");
    vi.advanceTimersByTime(SILENCE_MS);
    expect(rec().stopped).toBe(true);
    rec().onend?.();
    expect(heard).toHaveBeenCalledWith({ text: "كاسات زرقا", alternatives: ["كاسات زرقا", "كاسات زرقاء"] });
    expect(remember).toHaveBeenCalledWith("ar-SY");
  });

  it("does not hang when the browser never says it ended", () => {
    const { r, heard } = setup({ phone: true });
    r.start();
    rec().onstart?.();
    rec().onresult?.(event({ t: ["صحون"] }));
    vi.advanceTimersByTime(SILENCE_MS + 2500);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("tries the next dialect when one is not supported", () => {
    const { r, failed } = setup();
    r.start();
    expect(rec().lang).toBe("ar-SY");
    rec().onerror?.({ error: "language-not-supported" });
    vi.advanceTimersByTime(300);
    expect(rec().lang).toBe("ar-LB");
    expect(failed).not.toHaveBeenCalled();
  });

  it("retries a network hiccup once, silently, then explains", () => {
    const { r, failed } = setup();
    r.start();
    rec().onerror?.({ error: "network" });
    vi.advanceTimersByTime(300);
    expect(made).toHaveLength(2);
    expect(failed).not.toHaveBeenCalled();
    rec().onerror?.({ error: "network" });
    vi.advanceTimersByTime(500);
    expect(failed).toHaveBeenCalledWith("service");
  });

  it("names the real reason of each failure", () => {
    const why = (code: string, over: Partial<RecognizerEnv> = {}) => {
      const { r, failed } = setup(over);
      r.start();
      rec().onstart?.();
      rec().onerror?.({ error: code });
      vi.advanceTimersByTime(800);
      rec().onerror?.({ error: code });
      vi.advanceTimersByTime(800);
      return failed.mock.calls[0]?.[0];
    };
    expect(why("not-allowed")).toBe("denied");
    expect(why("audio-capture")).toBe("no-mic");
    expect(why("no-speech")).toBe("no-speech");
    expect(why("network", { online: () => false })).toBe("offline");
    const none = setup({ Ctor: null });
    none.r.start();
    expect(none.failed).toHaveBeenCalledWith("unsupported");
    const http = setup({ secure: false });
    http.r.start();
    expect(http.failed).toHaveBeenCalledWith("insecure");
  });

  it("a cancelled session says nothing", () => {
    const { r, heard, failed } = setup();
    r.start();
    rec().onstart?.();
    rec().onresult?.(event({ t: ["صحون"] }));
    r.cancel();
    vi.advanceTimersByTime(10_000);
    expect(heard).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
    expect(made[0]!.aborted).toBe(true);
  });

  it("silence from the start is reported, not waited on forever", () => {
    const { r, failed } = setup();
    r.start();
    rec().onstart?.();
    vi.advanceTimersByTime(9000 + 2300);
    expect(failed).toHaveBeenCalledWith("no-speech");
  });
});
