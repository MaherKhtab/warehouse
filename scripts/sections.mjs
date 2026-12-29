// خيار بديل للخدمات المنفصلة — الأقسام الثلاثة على خدمة واحدة: «المستودع» و«منزلي» و«كايروس للمحاسبة».
//   node scripts/sections.mjs build   → يبني النسخ الثلاث واحدة تلو الأخرى
//   node scripts/sections.mjs start   → موزّع على PORT يوجّه كل زائر إلى نسخة قسمه
// القسم يُختار برابطه (/manzili، /kairos-accounting، /almustawda) ويُحفظ في كوكي. كل قسم عملية Next مستقلة بهويتها
// وجلستها، تبدأ عند أول زيارة وتنام بعد خمول. الثلاثة تبقى عاملة معاً ما دامت الذاكرة تكفي
// (قيس على الخادم: قسمان ≈ 220–300 من 512 م.ب)، لأن تشغيل قسم يخنق المعالج الصغير. وإن ضاقت يُغلق الأقدم استعمالاً
// بعد أن تنتهي طلباته، ولا يُقطع قسم أثناء العمل. والأقسام تبدأ بالدور، واحداً بعد الآخر، ومن بدأ لتوّه يأخذ وقته
// قبل أن يُغلق لغيره: ثلاثة زبائن في ثلاثة أقسام ينتظرون قليلاً، ولا يُسقطون الخدمة. والصفحة المفتوحة تعلن قسمها، فلا يختلط تبويبان من قسمين.
// للفصل لاحقاً: يُشغَّل كل إصدار وحده بـ NEXT_PUBLIC_APP_EDITION (انظر DEPLOY.md) ولا يُستعمل هذا الملف.
import { spawn } from "node:child_process";
import { createReadStream, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { brotliCompressSync, constants, createGzip } from "node:zlib";

export const SECTIONS = {
  warehouse: { path: "/almustawda", dist: ".next", name: "المستودع" },
  homeware: { path: "/manzili", dist: ".next-homeware", name: "منزلي" },
  accounting: { path: "/kairos-accounting", dist: ".next-accounting", name: "كايروس للمحاسبة" },
};
/** تقرؤه الصفحة وتكتبه (SectionKeeper): التبويب الذي أمام المستخدم هو الذي يقرر. */
const COOKIE = "kairos_site";
/** الاسم السابق: زوار اليوم لا يفقدون قسمهم. */
const OLD_COOKIE = "kairos_section";
const DRAIN_MS = 10_000;
const REPLAY_BYTES = 2 * 1024 * 1024;
const IDLE_MS = 15 * 60_000;
const START_TIMEOUT_MS = 90_000;
/** أقل مدة يبقى فيها قسم مشغول قبل أن يأخذ غيره مكانه. */
const HOLD_MS = Number(process.env.SECTION_HOLD_MS ?? 20_000);
/** مهلة إضافية لأول صفحة بعد البدء (تتصل بالقاعدة وقد توقظها): لا تُقطع قبل أن تصل. */
const FIRST_MS = 40_000;
/** قسم بلا طلبات منذ هذه المدة يُخلي مكانه فوراً لمن ينتظر. */
const QUIET_MS = Math.min(8_000, HOLD_MS);
/** هدوء يسبق تجهيز قسم لم يُطلب بعد. */
const WARM_MS = 10_000;
/** راحة بين بدء قسم وبدء الذي يليه: بدايات متلاصقة تجعل Render يردّ 502 عن الخدمة كلها ثواني (قيس على الموقع). */
const GAP_MS = Number(process.env.SECTION_GAP_MS ?? 10_000);
/** من ترك الانتظار يخرج من الدور. */
const LEFT_MS = 30_000;
/** ما يحتاجه قسم جديد ليبدأ (ميغابايت). */
const START_MB = Number(process.env.SECTION_START_MB ?? 130);
const NEXT = process.env.SECTION_BIN ?? path.join("node_modules", "next", "dist", "bin", "next");
/** زواحف معاينة الروابط لا تحمل كوكي: تأخذ صفحة القسم مباشرة بلا تحويل، فتظهر صورته واسمه. */
const CRAWLER = /bot|crawl|spider|facebookexternalhit|whatsapp|telegram|preview|embed/i;

const known = (id) => (typeof id === "string" && Object.hasOwn(SECTIONS, id) ? id : undefined);

/** وجهة داخلية آمنة بعد دخول القسم (/almustawda?to=/signup)، وإلا الرئيسية. */
function target(query) {
  const to = new URLSearchParams(query).get("to") ?? "/";
  return /^\/(?![/\\])[\w\-./?=&%]{0,200}$/.test(to) ? to : "/";
}

/** يقرر القسم: رابط دخوله، ثم ما تعلنه الصفحة المفتوحة (نسخة بنائها)، ثم الكوكي. */
export function route(url, headers = {}) {
  const [raw, query = ""] = url.split("?");
  const pathname = raw.replace(/\/+$/, "") || "/";
  const entry = Object.keys(SECTIONS).find((id) => SECTIONS[id].path === pathname);
  if (entry) return { section: entry, entry: true, to: target(query) };
  const cookie = (name) => known(new RegExp(`(?:^|;\\s*)${name}=([a-z]+)`).exec(headers.cookie ?? "")?.[1]);
  const own = known(headers["x-kairos-section"]) ?? known(headers["x-deployment-id"]?.split("-")[0]);
  return { section: own ?? cookie(COOKIE) ?? cookie(OLD_COOKIE) ?? "warehouse", entry: false };
}

/** ملف بناء طلبته صفحة مفتوحة من قسم آخر: يُخدَم من النسخة التي تملكه. */
export function ownerOfAsset(url, section, exists = existsSync) {
  const pathname = decodeURIComponent(url.split("?")[0]);
  if (!pathname.startsWith("/_next/static/") || pathname.includes("..")) return section;
  const has = (id) => exists(path.join(SECTIONS[id].dist, pathname.slice("/_next/".length)));
  return has(section) ? section : (Object.keys(SECTIONS).find(has) ?? section);
}

/** حد ذاكرة الخدمة بالميغابايت (حاوية لينكس)، أو null حين لا حد معلناً. */
function memoryLimitMb() {
  if (process.env.SECTION_MEMORY_MB) return Number(process.env.SECTION_MEMORY_MB);
  for (const file of ["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"]) {
    try {
      const mb = Number(readFileSync(file, "utf8")) / 1024 / 1024;
      if (mb > 0 && mb < 64 * 1024) return Math.round(mb);
    } catch {}
  }
  return process.env.RENDER ? 512 : null;
}

/** ذاكرة الخدمة كلها الآن بالميغابايت كما تحسبها الاستضافة (كل العمليات، بلا ذاكرة الملفات القابلة للإخلاء)، أو null. */
function memoryUsedMb() {
  for (const [usage, stat, key] of [
    ["/sys/fs/cgroup/memory.current", "/sys/fs/cgroup/memory.stat", "inactive_file"],
    ["/sys/fs/cgroup/memory/memory.usage_in_bytes", "/sys/fs/cgroup/memory/memory.stat", "total_inactive_file"],
  ]) {
    try {
      const cache = Number(new RegExp(`^${key} (\\d+)`, "m").exec(readFileSync(stat, "utf8"))?.[1] ?? 0);
      const mb = (Number(readFileSync(usage, "utf8")) - cache) / 1024 / 1024;
      if (mb > 0) return Math.round(mb);
    } catch {}
  }
  try {
    let kb = 0;
    for (const pid of readdirSync("/proc")) {
      if (!/^\d+$/.test(pid)) continue;
      try {
        kb += Number(/RssAnon:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))?.[1] ?? 0);
      } catch {}
    }
    return kb > 0 ? Math.round(kb / 1024) : null;
  } catch {
    return null;
  }
}

/** أي قسم يُغلق ليبدأ قسم آخر: الأقدم استعمالاً، والخامل قبل المشغول. null = يوجد متسع. */
export function toEvict(extras, max) {
  if (extras.length < max) return null;
  return [...extras].sort((a, b) => Number(a.open > 0) - Number(b.open > 0) || a.last - b.last)[0]?.id ?? null;
}

/**
 * دور القسم التالي: "go" يبدأ الآن، { evict } يُغلق هذا أولاً، "wait" كل العاملين بدؤوا لتوّهم وعليهم زبائن.
 * @param {{ active: { id: string, open: number, last: number, upAt: number }[], max: number, used?: number | null, limit?: number | null, now: number, hold?: number, quiet?: number }} state
 */
export function nextTurn({ active, max, used = null, limit = null, now, hold = HOLD_MS, quiet = QUIET_MS }) {
  const tight = used !== null && limit !== null && used + START_MB > limit * 0.9;
  if (active.length === 0 || (active.length < max && !tight)) return "go";
  const free = active.filter((s) => now - s.upAt >= hold || (s.open === 0 && now - s.last >= quiet));
  const evict = toEvict(free, 1);
  return evict ? { evict } : "wait";
}

/** يضغط النصوص الثابتة مرة واحدة وقت البناء (أصغر من ضغط كل طلب، وبلا عمل على معالج الخادم). */
export function compressStatic(dir) {
  for (const name of readdirSync(dir, { recursive: true })) {
    if (!/\.(js|css)$/.test(name)) continue;
    const file = path.join(dir, name);
    writeFileSync(`${file}.br`, brotliCompressSync(readFileSync(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }));
  }
}

function build() {
  const ids = Object.keys(SECTIONS);
  const next = () => {
    const id = ids.shift();
    if (!id) return;
    console.log(`\n── ${id} ──`);
    const env = { ...process.env, NEXT_PUBLIC_APP_EDITION: id, NEXT_PUBLIC_COMBINED: "1" };
    spawn(process.execPath, [NEXT, "build"], { stdio: "inherit", env }).on("exit", (code) => {
      if (code !== 0) process.exit(code ?? 1);
      compressStatic(path.join(SECTIONS[id].dist, "static"));
      next();
    });
  };
  next();
}

const TYPES = { js: "application/javascript; charset=UTF-8", css: "text/css; charset=UTF-8", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", webp: "image/webp", avif: "image/avif", ico: "image/x-icon", woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", json: "application/json", txt: "text/plain", wasm: "application/wasm" };

const READY_FILES = ["woff2", "woff", "png", "jpg", "webp", "avif", "ico"];

/** ملفات الخط والصور من القرص مباشرة: لا توقظ قسماً ولا تشغل واحداً يعمل. وكذلك النصوص المضغوطة وقت البناء، وما لم يُضغط فلـNext إلا إن كان القسم نائماً. */
function serveFile(url, id, req, res, asleep) {
  const pathname = decodeURIComponent(url.split("?")[0]);
  const ext = path.extname(pathname).slice(1);
  const text = ext === "js" || ext === "css";
  if (!pathname.startsWith("/_next/static/") || pathname.includes("..") || !(READY_FILES.includes(ext) || text)) return false;
  const plain = path.join(SECTIONS[id].dist, pathname.slice("/_next/".length));
  const br = text && /\bbr\b/.test(req.headers["accept-encoding"] ?? "") && existsSync(`${plain}.br`);
  if (text && !br && !asleep) return false;
  const file = br ? `${plain}.br` : plain;
  if (!existsSync(file)) return false;
  const gzip = text && !br && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
  res.writeHead(200, { "Content-Type": TYPES[ext], ...(gzip ? { "Content-Encoding": "gzip" } : { "Content-Length": statSync(file).size, ...(br ? { "Content-Encoding": "br" } : {}) }), ...(text ? { Vary: "Accept-Encoding" } : {}), "Cache-Control": "public, max-age=31536000, immutable", "X-App-Origin": "1" });
  const body = createReadStream(file).on("error", () => res.destroy());
  (gzip ? body.pipe(createGzip()) : body).pipe(res);
  return true;
}

/** صفحة الانتظار ريثما يبدأ القسم: تظهر فوراً وتنتقل وحدها. */
export function waitingPage(id) {
  return `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><noscript><meta http-equiv="refresh" content="4"></noscript><title>${SECTIONS[id].name}</title><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#08132d;color:#eef3fa;font-family:"IBM Plex Sans Arabic","Segoe UI",Tahoma,sans-serif;text-align:center;padding:1.5rem;box-sizing:border-box}h1{font-size:1.5rem;margin:0 0 .5rem}p{margin:0;color:#b3c3d8;line-height:1.8}i{display:block;width:12rem;height:4px;margin:1.75rem auto 0;border-radius:4px;background:#f1c68233;overflow:hidden}i:after{content:"";display:block;width:40%;height:100%;background:#f1c682;border-radius:4px;animation:m 1.2s ease-in-out infinite alternate}@keyframes m{from{transform:translateX(0)}to{transform:translateX(-150%)}}@media(prefers-reduced-motion:reduce){i:after{animation:none;width:100%}}</style><main role="status"><h1>نفتح لك «${SECTIONS[id].name}»</h1><p>أول فتح بعد استراحة الخادم يأخذ ثواني قليلة.<br>تنتقل وحدك، لا حاجة للضغط.</p><i></i></main><script>(function w(){fetch("/api/section-ready",{cache:"no-store"}).then(function(r){return r.json()}).then(function(d){d.ready?location.reload():setTimeout(w,800)}).catch(function(){setTimeout(w,1500)})})()</script></html>`;
}

function start() {
  const port = Number(process.env.PORT ?? 3100);
  const heap = Number(process.env.SECTION_HEAP_MB ?? 160);
  // مهلة الخامل هنا أقصر من مهلة القسم: لا يُستعمل اتصال أغلقه الطرف الآخر لتوّه
  const agent = new http.Agent({ keepAlive: true, timeout: 60_000 });
  const running = new Map(); // id → { child, port, ready, up, upAt, asked, last, open, stopped }
  const stopping = new Set(); // أقسام تُغلق الآن: تشغل ذاكرتها ومنفذها حتى تخرج
  const children = new Set();
  let gate = Promise.resolve(); // الدور: قسم واحد يبدأ في كل مرة
  const limit = memoryLimitMb();
  // بلا قياس للذاكرة على خادم صغير: قسمان احتياطاً
  const max = Number(process.env.SECTION_MAX ?? (limit !== null && limit <= 700 && memoryUsedMb() === null ? 2 : Object.keys(SECTIONS).length));
  let lastUp = 0;
  let starts = 0;
  let lag = 0; // أطول توقف للموزّع نفسه منذ بدأ (مللي ثانية): يفرّق بين خادم مخنوق وخطأ من الاستضافة
  let tick = performance.now();
  setInterval(() => {
    const t = performance.now();
    lag = Math.max(lag, Math.round(t - tick - 500));
    tick = t;
  }, 500).unref();
  const roomy = (share) => limit === null || (memoryUsedMb() ?? limit) < limit * share;
  const live = () => [...running].filter(([, s]) => s.up && !s.stopped).map(([id, s]) => ({ id, open: s.open, last: s.last, upAt: s.served ? s.upAt : s.upAt + FIRST_MS }));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let closing = false;

  /** يُغلق قسماً بعد أن تنتهي طلباته الجارية. */
  function stop(id) {
    const s = running.get(id);
    if (!s) return Promise.resolve();
    if (!s.stopped) {
      s.stopped = (async () => {
        for (const until = Date.now() + DRAIN_MS; s.open > 0 && Date.now() < until; ) await sleep(100);
        await kill(s);
        if (running.get(id) === s) running.delete(id);
      })();
      stopping.add(s.stopped);
      void s.stopped.finally(() => stopping.delete(s.stopped));
    }
    return s.stopped;
  }

  async function kill(s) {
    s.child?.kill();
    const hard = setTimeout(() => s.child?.kill("SIGKILL"), 5000);
    await s.exited;
    clearTimeout(hard);
  }

  function ensure(id) {
    const existing = running.get(id);
    if (existing && !existing.stopped) {
      existing.asked = Date.now();
      return existing;
    }
    const now = Date.now();
    const s = { child: null, port: port + 1 + Object.keys(SECTIONS).indexOf(id), up: false, upAt: 0, asked: now, last: now, open: 0, stopped: null, exited: Promise.resolve() };
    running.set(id, s);
    s.ready = gate.then(() => admit(id, s));
    gate = s.ready.catch((e) => {
      if (running.get(id) === s) running.delete(id);
      if (!closing) console.log(`section ${id}: ${e.message}`);
    });
    return s;
  }

  /** ينتظر مكاناً، ثم يشغّل القسم حتى يجهز. */
  async function admit(id, s) {
    for (;;) {
      await Promise.all(stopping);
      if (closing) throw new Error("closing");
      const now = Date.now();
      if (s.open === 0 && now - s.asked > LEFT_MS) throw new Error("visitor left the queue");
      if (live().length > 0 && now - lastUp < GAP_MS) {
        await sleep(300);
        continue;
      }
      const turn = nextTurn({ active: live(), max, used: memoryUsedMb(), limit, now });
      if (turn === "go") break;
      if (turn === "wait") await sleep(300);
      else await stop(turn.evict);
    }
    starts++;
    launch(id, s);
    try {
      await waitReady(s);
    } catch (e) {
      await kill(s);
      throw e;
    }
    s.up = true;
    s.upAt = s.last = lastUp = Date.now();
  }

  function launch(id, s) {
    const env = { ...process.env, NODE_ENV: "production", NEXT_PUBLIC_APP_EDITION: id, NEXT_PUBLIC_COMBINED: "1", PORT: String(s.port), MALLOC_ARENA_MAX: "2" };
    const child = spawn(process.execPath, [`--max-old-space-size=${heap}`, "--max-semi-space-size=4", NEXT, "start", "-H", "127.0.0.1", "-p", String(s.port), "--keepAliveTimeout", "125000"], { stdio: ["ignore", "inherit", "inherit"], env });
    s.child = child;
    children.add(child);
    // بدء قسم يستهلك المعالج كله: الموزّع يبقى أسبق منه، فيردّ على فحص الاستضافة وعلى بقية الزوار
    try {
      os.setPriority(child.pid, 5);
    } catch {}
    s.exited = new Promise((resolve) => {
      const gone = (why) => {
        children.delete(child);
        s.gone = true;
        if (running.get(id) === s && s.up && !s.stopped) running.delete(id); // تعطّل: يبدأ من جديد عند الزيارة التالية
        if (!closing) console.log(`section ${id} stopped (${why})`);
        resolve();
      };
      child.on("exit", (code, signal) => gone(code ?? signal));
      child.on("error", (e) => child.pid === undefined && gone(e.message));
    });
  }

  function waitReady(s) {
    const until = Date.now() + START_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      const attempt = () => {
        if (s.gone || Date.now() > until) return reject(new Error("section did not start"));
        const again = () => setTimeout(attempt, 250);
        http
          .get({ host: "127.0.0.1", port: s.port, path: "/api/health", timeout: 5000 }, (r) => {
            r.resume();
            resolve();
          })
          .on("timeout", function () {
            this.destroy();
          })
          .on("error", again);
      };
      attempt();
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = req.url ?? "/";
    const plain = url.split("?")[0];
    // صحة الخدمة من الموزّع نفسه: الفحص الدوري لا يوقظ قسماً ولا يُبقيه حياً
    if (plain === "/api/health") {
      res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
      return res.end("ok");
    }
    const picked = route(url, req.headers);
    const crawler = CRAWLER.test(req.headers["user-agent"] ?? "");
    let to = url;
    if (picked.entry) {
      if (crawler) to = "/";
      else {
        ensure(picked.section);
        const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
        res.writeHead(302, { Location: picked.to, "Set-Cookie": `${COOKIE}=${picked.section}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`, "Cache-Control": "no-store" });
        return res.end();
      }
    }
    let id;
    try {
      id = ownerOfAsset(url, picked.section);
      if (serveFile(url, id, req, res, !running.get(id)?.up)) return;
    } catch {
      res.writeHead(400);
      return res.end();
    }
    const s = ensure(id);
    if (plain === "/api/section-ready") {
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      return res.end(JSON.stringify({ ready: s.up, uptime: Math.round(process.uptime()), memory: memoryUsedMb(), limit, active: live().map((x) => x.id), starts, lag }));
    }
    s.open++;
    s.last = Date.now();
    res.on("close", () => {
      s.open--;
      s.last = Date.now();
      // أول صفحة بعد البدء بطيئة: مدة القسم تُحسب من وصولها إلى الزبون
      if (s.up && !s.served) {
        s.served = true;
        s.upAt = s.last;
      }
    });
    const page = req.method === "GET" && !req.headers.rsc && (req.headers.accept ?? "").includes("text/html");
    const waiting = () => {
      if (res.headersSent) return res.destroy();
      res.writeHead(503, { "Content-Type": page ? "text/html; charset=utf-8" : "text/plain; charset=utf-8", "Retry-After": "5", "Cache-Control": "no-store" });
      res.end(page ? waitingPage(id) : "starting");
    };
    if (!s.up && page && !crawler) return waiting();
    try {
      await s.ready;
    } catch {
      return waiting();
    }
    if (res.destroyed) return;
    const headers = { ...req.headers };
    for (const h of ["connection", "keep-alive", "proxy-connection"]) delete headers[h];
    const sent = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size <= REPLAY_BYTES) sent.push(c);
      else sent.length = 0;
    });
    let upstream;
    const forward = (retry) => {
      upstream = http.request({ host: "127.0.0.1", port: s.port, method: req.method, path: to, headers, agent: retry ? false : agent }, (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
        r.on("error", () => res.destroy());
      });
      upstream.on("error", (e) => {
        // اتصال معاد استعماله أغلقه القسم قبل أن يقرأ الطلب: يُعاد مرة على اتصال جديد
        if (!retry && upstream.reusedSocket && e.code === "ECONNRESET" && !res.headersSent && !res.destroyed && req.complete && size <= REPLAY_BYTES) return forward(true);
        waiting();
      });
      if (retry) upstream.end(Buffer.concat(sent));
      else req.pipe(upstream);
    };
    forward(false);
    res.on("close", () => upstream.destroy());
  });
  // أطول من مهلة موازن الاستضافة، فلا يُغلق اتصال وهو على وشك الاستعمال
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000;

  setInterval(() => {
    if (!roomy(0.7)) for (const { id, open, last } of live()) if (open === 0 && Date.now() - last > IDLE_MS) void stop(id);
    // وقت هدوء ومتسع: يُجهَّز قسم لم يبدأ بعد، فلا ينتظر زائره
    const now = Date.now();
    const all = live();
    const rest = Object.keys(SECTIONS).find((id) => !running.has(id));
    if (!closing && rest && running.size === all.length && all.length > 0 && all.length < max && roomy(0.65) && all.every((x) => x.open === 0 && now - x.last > WARM_MS)) ensure(rest);
    // قبل أن تقتل الاستضافة الخدمة كلها: يُغلق القسم الأقدم ويعود عند الزيارة التالية
    if (limit !== null && live().length > 1) {
      const total = memoryUsedMb() ?? 0;
      const victim = total > limit * 0.94 ? toEvict(live(), 1) : null;
      if (victim) {
        console.log(`memory ${total}/${limit} MB: closing ${victim}`);
        void stop(victim);
      }
    }
  }, 5_000).unref();
  // خطأ في اتصال واحد لا يُسقط الأقسام كلها
  process.on("uncaughtException", (e) => {
    console.error("launcher:", e);
    if (e.code === "EADDRINUSE" && !server.listening) process.exit(1);
  });
  process.on("unhandledRejection", (e) => console.error("launcher:", e));
  for (const signal of ["SIGTERM", "SIGINT"])
    process.on(signal, () => {
      closing = true;
      for (const child of children) child.kill();
      server.close();
      setTimeout(() => process.exit(0), 3000).unref();
    });
  server.listen(port, "0.0.0.0", () => {
    console.log(`sections on :${port} (memory ${limit ?? "unlimited"} MB, up to ${max} at once)`);
    // لم يأت زائر يحدد قسمه: يُجهَّز المستودع (تفتحه صفحة الواجهة)
    setTimeout(() => running.size === 0 && ensure("warehouse"), 3000).unref();
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const command = process.argv[2];
  if (command === "build") build();
  else if (command === "start") start();
  else {
    console.error("usage: node scripts/sections.mjs <build|start>");
    process.exit(1);
  }
}
