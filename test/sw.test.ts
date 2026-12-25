// اختبارات Service Worker (public/sw.js): يُشغّل الملف كما هو داخل vm مع Cache Storage وfetch وهميين.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";

const ORIGIN = "https://app.example";
const SOURCE = readFileSync(fileURLToPath(new URL("../public/sw.js", import.meta.url)), "utf8");

type Listener = (event: unknown) => void;
interface ReqLike {
  url: string;
  method: string;
  mode: string;
  headers: Headers;
}
type FetchImpl = (req: ReqLike) => Promise<Response>;

const abs = (u: string) => (u.startsWith("/") ? ORIGIN + u : u);
const keyOf = (r: unknown) => abs(typeof r === "string" ? r : (r as { url: string }).url);
const noSearch = (u: string) => u.split("?")[0];

class FakeCache {
  readonly store = new Map<string, Response>();
  async match(req: unknown, opts?: { ignoreSearch?: boolean }) {
    const key = keyOf(req);
    const hit = this.store.get(key);
    if (hit) return hit.clone();
    if (opts?.ignoreSearch) {
      for (const [k, v] of this.store) if (noSearch(k) === noSearch(key)) return v.clone();
    }
    return undefined;
  }
  async put(req: unknown, res: Response) {
    const key = keyOf(req);
    this.store.delete(key);
    this.store.set(key, res.clone());
  }
  async delete(req: unknown) {
    return this.store.delete(keyOf(req));
  }
  async keys() {
    return [...this.store.keys()].map((url) => ({ url }));
  }
  /** مثل Cache.add: يجلب ويخزن، ويرفض إن لم تكن الاستجابة ناجحة. */
  async add(req: unknown) {
    const res = await this.fetcher(keyOf(req));
    if (!res.ok) throw new TypeError("bad response");
    await this.put(req, res);
  }
  constructor(private readonly fetcher: (url: string) => Promise<Response>) {}
}

class FakeCacheStorage {
  readonly caches = new Map<string, FakeCache>();
  constructor(private readonly fetcher: (url: string) => Promise<Response>) {}
  async open(name: string) {
    let c = this.caches.get(name);
    if (!c) this.caches.set(name, (c = new FakeCache(this.fetcher)));
    return c;
  }
  async delete(name: string) {
    return this.caches.delete(name);
  }
  async keys() {
    return [...this.caches.keys()];
  }
}

type Init = Omit<ResponseInit, "headers"> & { headers?: Record<string, string>; redirected?: boolean };

/** استجابة "basic" من نفس الأصل؛ `app` = تحمل علامة التطبيق X-App-Origin (next.config.ts). */
function respond(body: string, { headers, redirected, ...init }: Init, app: boolean): Response {
  const res = new Response(body, {
    status: 200,
    ...init,
    headers: { "content-type": "text/html; charset=utf-8", ...(app ? { "x-app-origin": "1" } : {}), ...headers },
  });
  Object.defineProperty(res, "type", { value: "basic" });
  if (redirected) Object.defineProperty(res, "redirected", { value: true });
  return res;
}

/** استجابة من التطبيق نفسه. */
const basic = (body: string, init: Init = {}) => respond(body, init, true);
/** صفحة ليست من التطبيق على نفس الرابط: صفحة إيقاظ الاستضافة النائمة أو بوابة واي فاي. */
const foreign = (body: string, init: Init = {}) => respond(body, init, false);

function req(path: string, init: Partial<ReqLike> = {}): ReqLike {
  return { url: abs(path), method: "GET", mode: "cors", headers: new Headers(), ...init };
}

function setup() {
  const listeners = new Map<string, Listener[]>();
  const calls: string[] = [];
  let impl: FetchImpl = async () => {
    throw new TypeError("Failed to fetch");
  };
  const fetchMock = (input: unknown) => {
    const r = typeof input === "string" ? req(input) : (input as ReqLike);
    calls.push(r.url);
    return impl(r);
  };
  const cacheStorage = new FakeCacheStorage((url) => fetchMock(url));
  class SwRequest extends Request {
    constructor(input: string, init?: RequestInit) {
      super(abs(input), init);
    }
  }
  const self = {
    location: new URL(ORIGIN),
    addEventListener: (type: string, fn: Listener) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
  };
  vm.runInNewContext(SOURCE, {
    self,
    caches: cacheStorage,
    fetch: fetchMock,
    Request: SwRequest,
    Response,
    Headers,
    URL,
    setTimeout,
    clearTimeout,
    console,
  });

  async function dispatch(type: string, data: Record<string, unknown>) {
    const waits: Promise<unknown>[] = [];
    let responded: Promise<Response> | null = null;
    const event = {
      ...data,
      waitUntil: (p: Promise<unknown>) => waits.push(p),
      respondWith: (p: Promise<Response>) => {
        responded = p;
      },
    };
    for (const fn of listeners.get(type) ?? []) fn(event);
    const response = responded ? await responded : null;
    await Promise.all(waits);
    return response as Response | null;
  }

  return {
    cacheStorage,
    calls,
    setFetch: (f: FetchImpl) => {
      impl = f;
    },
    fetchEvent: (r: ReqLike) => dispatch("fetch", { request: r }),
    install: () => dispatch("install", {}),
    session: (payload: Record<string, unknown>, origin: string = ORIGIN) =>
      dispatch("message", { origin, data: { type: "SESSION", warm: [], assets: [], ...payload } }),
    pages: async () => [...(await cacheStorage.open("wh-pages-v4")).store.keys()],
  };
}

describe("Service Worker", () => {
  let sw: ReturnType<typeof setup>;
  beforeEach(async () => {
    sw = setup();
    sw.setFetch(async (r) => basic(r.url.endsWith("/offline.html") ? "<p>OFFLINE-PAGE</p>" : ""));
    await sw.install();
  });

  it("لا يعترض أي كتابة (POST) ولا /api ولا طلبات أصل آخر", async () => {
    expect(await sw.fetchEvent(req("/stock", { method: "POST", mode: "navigate" }))).toBeNull();
    expect(await sw.fetchEvent(req("/api/auth/get-session"))).toBeNull();
    expect(await sw.fetchEvent(req("/api/auth/callback", { mode: "navigate" }))).toBeNull();
    expect(await sw.fetchEvent(req("https://wa.me/123", { mode: "navigate" }))).toBeNull();
    // طلبات RSC تمر للشبكة؛ فشلها يحوّلها Next إلى تنقل كامل يخدمه المخزن
    expect(await sw.fetchEvent(req("/floor?_rsc=abc", { headers: new Headers({ rsc: "1" }) }))).toBeNull();
  });

  it("يخزن الصفحة المزارة ويعيدها عند انقطاع الإنترنت مع أصولها", async () => {
    sw.setFetch(async () => basic('<script src="/_next/static/chunks/floor-abc.js"></script><h1>FLOOR</h1>'));
    const online = await sw.fetchEvent(req("/floor", { mode: "navigate" }));
    expect(await online!.text()).toContain("FLOOR");
    expect(await sw.pages()).toEqual([`${ORIGIN}/floor`]);
    const statics = (await sw.cacheStorage.open("wh-static-v4")).store;
    expect(statics.has(`${ORIGIN}/_next/static/chunks/floor-abc.js`)).toBe(true);

    sw.setFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    const offline = await sw.fetchEvent(req("/floor", { mode: "navigate" }));
    expect(await offline!.text()).toContain("FLOOR");
    // نفس المسار بمعاملات أخرى يُخدم من النسخة المخزنة
    const withQuery = await sw.fetchEvent(req("/floor?kind=receipt", { mode: "navigate" }));
    expect(await withQuery!.text()).toContain("FLOOR");
  });

  it("يعرض صفحة الانقطاع فقط لصفحة لم تُزر من قبل", async () => {
    sw.setFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    const res = await sw.fetchEvent(req("/reports", { mode: "navigate" }));
    expect(await res!.text()).toContain("OFFLINE-PAGE");
  });

  it("الأصول الثابتة Cache-First: لا طلب شبكة بعد أول تخزين", async () => {
    sw.setFetch(async () => basic("console.log(1)", { headers: { "content-type": "text/javascript" } }));
    await sw.fetchEvent(req("/_next/static/chunks/app.js"));
    sw.setFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    const res = await sw.fetchEvent(req("/_next/static/chunks/app.js"));
    expect(await res!.text()).toBe("console.log(1)");
  });

  it("لا يخزن صفحات الدخول ولا الاستجابات المحوّلة ولا غير HTML", async () => {
    sw.setFetch(async () => basic("<form>login</form>"));
    await sw.fetchEvent(req("/login", { mode: "navigate" }));
    sw.setFetch(async () => basic("<p>redirected</p>", { redirected: true }));
    await sw.fetchEvent(req("/stock", { mode: "navigate" }));
    sw.setFetch(async () => basic("a,b", { headers: { "content-type": "text/csv" } }));
    await sw.fetchEvent(req("/reports/raw", { mode: "navigate" }));
    expect(await sw.pages()).toEqual([]);
  });

  it("خطأ خادم (5xx) يرجع للنسخة المخزنة إن وجدت", async () => {
    sw.setFetch(async () => basic("<h1>STOCK</h1>"));
    await sw.fetchEvent(req("/stock", { mode: "navigate" }));
    sw.setFetch(async () => basic("down", { status: 503 }));
    const res = await sw.fetchEvent(req("/stock", { mode: "navigate" }));
    expect(await res!.text()).toContain("STOCK");
  });

  it("الخادم يستيقظ (صفحة انتظار ليست من التطبيق): تُعرض النسخة المحفوظة فوراً ولا تُخزن صفحة الانتظار", async () => {
    sw.setFetch(async () => basic("<h1>HOME</h1>"));
    await sw.fetchEvent(req("/", { mode: "navigate" }));

    const wakeUp = "<title>Service waking up</title><body style=background:#000>APPLICATION LOADING</body>";
    sw.setFetch(async () => foreign(wakeUp));
    const res = await sw.fetchEvent(req("/", { mode: "navigate" }));
    expect(await res!.text()).toContain("HOME");

    // صفحة لم تُحفظ بعد: لا بديل لدينا، فتمر صفحة الانتظار كما هي لكن لا تُخزن مكان الصفحة
    const unseen = await sw.fetchEvent(req("/reports", { mode: "navigate" }));
    expect(await unseen!.text()).toContain("APPLICATION LOADING");
    expect(await sw.pages()).toEqual([`${ORIGIN}/`]);
    const cachedHome = await (await sw.cacheStorage.open("wh-pages-v4")).match(`${ORIGIN}/`);
    expect(await cachedHome!.text()).toContain("HOME");
  });

  it("لا يخزن HTML غريباً مكان سكربت أو أيقونة (وإلا بقي معطوباً إلى الأبد)", async () => {
    sw.setFetch(async () => foreign("<p>waking up</p>"));
    await sw.fetchEvent(req("/_next/static/chunks/app.js"));
    await sw.fetchEvent(req("/icon-192.png"));
    const statics = (await sw.cacheStorage.open("wh-static-v4")).store;
    expect(statics.has(`${ORIGIN}/_next/static/chunks/app.js`)).toBe(false);
    expect(statics.has(`${ORIGIN}/icon-192.png`)).toBe(false);
  });

  it("تغيّر المستخدم أو المتجر أو الخروج يمسح كل الصفحات المخزنة", async () => {
    await sw.session({ scope: "user-a:store-1" });
    sw.setFetch(async () => basic("<h1>STORE-1</h1>"));
    await sw.fetchEvent(req("/stock", { mode: "navigate" }));
    await sw.session({ scope: "user-a:store-1" }); // نفس النطاق: لا مسح
    expect(await sw.pages()).toHaveLength(1);

    await sw.session({ scope: "user-a:store-2" });
    expect(await sw.pages()).toEqual([]);

    await sw.fetchEvent(req("/stock", { mode: "navigate" }));
    await sw.session({ scope: null }); // خروج
    expect(await sw.pages()).toEqual([]);
  });

  it("يسخّن الصفحات الأساسية مرة واحدة ويرفض المسارات الخارجية أو الممنوعة", async () => {
    sw.setFetch(async () => basic("<h1>WARM</h1>"));
    await sw.session({ scope: "u:t", warm: ["/floor", "//evil.example/x", "https://evil.example/", "/login", "/api/v1/stock"] });
    expect(await sw.pages()).toEqual([`${ORIGIN}/floor`]);
    expect(sw.calls.filter((u) => u.includes("evil") || u.includes("/api/") || u.endsWith("/login"))).toEqual([]);

    const before = sw.calls.length;
    await sw.session({ scope: "u:t", warm: ["/floor"] }); // حديثة: لا جلب جديد
    expect(sw.calls.length).toBe(before);
  });

  it("يتجاهل رسائل من أصل آخر", async () => {
    await sw.session({ scope: "u:t" });
    sw.setFetch(async () => basic("<h1>X</h1>"));
    await sw.fetchEvent(req("/stock", { mode: "navigate" }));
    // رسالة من أصل آخر تحاول مسح المخزن بنطاق مختلف أو تسخين صفحة
    await sw.session({ scope: "attacker:x", warm: ["/reports"] }, "https://evil.example");
    expect(await sw.pages()).toEqual([`${ORIGIN}/stock`]);
  });
});
