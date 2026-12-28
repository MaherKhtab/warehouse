// وصلة الصوت في تطبيق سطح المكتب: الترتيب، والأخطاء، ولا أحد غير نافذتها يكلّمها.
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";

const { createVoice, findChrome } = createRequire(import.meta.url)("../desktop/voice.cjs");
type Message = { id?: number; type: string; error?: string; lang?: string };
const wait = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
  expect(ok()).toBe(true);
};

describe("desktop voice", () => {
  const port = 41_000 + (process.pid % 2_000);
  let voice: ReturnType<typeof createVoice>;
  let streams: http.ClientRequest[] = [];
  const setup = (chrome: string | null = "chrome.exe") => {
    const out: Message[] = [];
    const opened: string[] = [];
    let granted = 0;
    voice = createVoice({
      name: "المستودع", port, profile: "p", chrome: () => chrome, emit: (m: Message) => out.push(m), granted: () => granted++,
      launch: (_exe: string, args: string[]) => {
        opened.push(args[0]!.slice("--app=".length));
        return Object.assign(new EventEmitter(), { exitCode: null, kill: () => true });
      },
    });
    return { out, opened, granted: () => granted };
  };
  const connect = (app: string) => {
    const got: Message[] = [];
    const url = new URL(app);
    streams.push(http.get({ host: "127.0.0.1", port: url.port, path: `/events${url.search}`, headers: { host: url.host }, agent: false }, (r) => r.on("data", (d) => String(d).split("\n").filter((l) => l.startsWith("data: ")).forEach((l) => got.push(JSON.parse(l.slice(6)))))).on("error", () => {}));
    return got;
  };
  const say = (app: string, m: Message, headers: Record<string, string> = {}, search = new URL(app).search) =>
    new Promise<number>((resolve) => {
      const url = new URL(app);
      http.request({ host: "127.0.0.1", port: url.port, path: `/say${search}`, method: "POST", headers: { host: url.host, ...headers }, agent: false }, (r) => (r.resume(), resolve(r.statusCode ?? 0))).end(JSON.stringify(m));
    });
  afterEach(() => {
    streams.forEach((s) => s.destroy());
    streams = [];
    voice?.close();
  });

  it("opens Chrome once, sends the request when the window is ready, and returns what it heard", async () => {
    const t = setup();
    await voice.start(1, "ar-SY");
    const got = connect(t.opened[0]!);
    await wait(() => got.length === 1);
    expect(got[0]).toEqual({ type: "start", id: 1, lang: "ar-SY" });
    await say(t.opened[0]!, { type: "granted" });
    await say(t.opened[0]!, { id: 1, type: "start" });
    expect(t.granted()).toBe(1);
    await voice.start(2, "ar-SY");
    await wait(() => got.length === 2);
    expect(t.opened).toHaveLength(1);
    await say(t.opened[0]!, { id: 1, type: "end" }); // جلسة سابقة لا تنهي الحالية
    await say(t.opened[0]!, { id: 2, type: "end" });
    expect(t.out.map((m) => `${m.id}:${m.type}`)).toEqual(["1:start", "2:end"]);
  });

  it("refuses anyone without the secret or with another host name", async () => {
    const t = setup();
    await voice.start(1, "ar-SY");
    const app = t.opened[0]!;
    expect(await say(app, { id: 1, type: "result" }, {}, "?t=wrong")).toBe(403);
    expect(await say(app, { id: 1, type: "result" }, { host: "evil.example" })).toBe(403);
    expect(t.out).toEqual([]);
  });

  it("says what is missing: no Chrome, or its window closed while listening", async () => {
    const none = setup(null);
    await voice.start(1, "ar-SY");
    expect(none.out).toEqual([{ id: 1, type: "error", error: "no-browser" }]);
    const t = setup();
    await voice.start(2, "ar-SY");
    const got = connect(t.opened[0]!);
    await wait(() => got.length === 1);
    streams.forEach((s) => s.destroy());
    await wait(() => t.out.length === 1);
    expect(t.out[0]).toEqual({ id: 2, type: "error", error: "aborted" });
  });

  it("finds Chrome in the usual places", () => {
    expect(findChrome({ LOCALAPPDATA: "C:\\u" }, (f: string) => f.startsWith("C:\\u"))).toMatch(/chrome\.exe$/);
    expect(findChrome({ ProgramFiles: "C:\\p" }, () => false)).toBeNull();
  });
});
