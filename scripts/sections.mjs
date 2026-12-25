// خيار بديل للخدمات المنفصلة — الأقسام الثلاثة على خدمة واحدة: «المستودع» و«منزلي» و«كايروس للمحاسبة».
//   node scripts/sections.mjs build   → يبني النسخ الثلاث واحدة تلو الأخرى
//   node scripts/sections.mjs start   → موزّع على PORT يوجّه كل زائر إلى نسخة قسمه
// القسم يُختار برابطه (/manzili، /kairos-accounting، /almustawda) ويُحفظ في كوكي. كل قسم عملية Next مستقلة بهويتها
// وجلستها؛ «المستودع» يعمل دائماً، والقسمان الآخران يبدآن عند أول زيارة وينامان بعد خمول، توفيراً للذاكرة.
// للفصل لاحقاً: يُشغَّل كل إصدار وحده بـ NEXT_PUBLIC_APP_EDITION (انظر DEPLOY.md) ولا يُستعمل هذا الملف.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const SECTIONS = {
  warehouse: { path: "/almustawda", dist: ".next" },
  homeware: { path: "/manzili", dist: ".next-homeware" },
  accounting: { path: "/kairos-accounting", dist: ".next-accounting" },
};
const COOKIE = "kairos_section";
const IDLE_MS = 15 * 60_000;
const START_TIMEOUT_MS = 90_000;
const NEXT = path.join("node_modules", "next", "dist", "bin", "next");
/** زواحف معاينة الروابط لا تحمل كوكي: تأخذ صفحة القسم مباشرة بلا تحويل، فتظهر صورته واسمه. */
const CRAWLER = /bot|crawl|spider|facebookexternalhit|whatsapp|telegram|preview|embed/i;

/** يقرر القسم من المسار والكوكي. entry = رابط دخول قسم (تحويل وحفظ). */
export function route(url, cookieHeader = "") {
  const pathname = url.split("?")[0].replace(/\/+$/, "") || "/";
  const entry = Object.keys(SECTIONS).find((id) => SECTIONS[id].path === pathname);
  if (entry) return { section: entry, entry: true };
  const saved = new RegExp(`(?:^|;\\s*)${COOKIE}=([a-z]+)`).exec(cookieHeader)?.[1];
  return { section: saved && Object.hasOwn(SECTIONS, saved) ? saved : "warehouse", entry: false };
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

/** ذاكرة عملية بالميغابايت (لينكس)، وصفر حيث لا تُعرف. */
function rssMb(pid) {
  try {
    return Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))?.[1] ?? 0) / 1024;
  } catch {
    return 0;
  }
}

/** أي قسم إضافي يُغلق ليبدأ قسم آخر: الأقدم استعمالاً، والخامل قبل المشغول. null = يوجد متسع. */
export function toEvict(extras, max) {
  if (extras.length < max) return null;
  return [...extras].sort((a, b) => Number(a.open > 0) - Number(b.open > 0) || a.last - b.last)[0]?.id ?? null;
}

function build() {
  const ids = Object.keys(SECTIONS);
  const next = () => {
    const id = ids.shift();
    if (!id) return;
    console.log(`\n── ${id} ──`);
    const env = { ...process.env, NEXT_PUBLIC_APP_EDITION: id, NEXT_PUBLIC_COMBINED: "1" };
    spawn(process.execPath, [NEXT, "build"], { stdio: "inherit", env }).on("exit", (code) => (code === 0 ? next() : process.exit(code ?? 1)));
  };
  next();
}

function start() {
  const port = Number(process.env.PORT ?? 3100);
  const heap = Number(process.env.SECTION_HEAP_MB ?? 160);
  const agent = new http.Agent({ keepAlive: true });
  const running = new Map(); // id → { child, port, ready, last, open }
  const limit = memoryLimitMb();
  // سيرفر صغير (512MB): «المستودع» وقسم إضافي واحد معاً؛ وإلا فالكل
  const maxExtra = limit !== null && limit <= 700 ? 1 : Object.keys(SECTIONS).length - 1;
  const extras = () => [...running].filter(([id]) => id !== "warehouse").map(([id, s]) => ({ id, open: s.open, last: s.last }));
  let closing = false;

  function ensure(id) {
    const existing = running.get(id);
    if (existing) return existing;
    if (id !== "warehouse") {
      const victim = toEvict(extras(), maxExtra);
      if (victim) {
        running.get(victim).child.kill();
        running.delete(victim);
      }
    }
    const childPort = port + 1 + Object.keys(SECTIONS).indexOf(id);
    const env = { ...process.env, NODE_ENV: "production", NEXT_PUBLIC_APP_EDITION: id, NEXT_PUBLIC_COMBINED: "1", PORT: String(childPort) };
    const child = spawn(process.execPath, [`--max-old-space-size=${heap}`, "--max-semi-space-size=4", NEXT, "start", "-H", "127.0.0.1", "-p", String(childPort)], { stdio: ["ignore", "inherit", "inherit"], env });
    const s = { child, port: childPort, last: Date.now(), open: 0, ready: null };
    s.ready = waitReady(childPort, child);
    s.ready.catch(() => child.kill());
    running.set(id, s);
    child.on("exit", (code) => {
      if (running.get(id) === s) running.delete(id);
      if (closing) return;
      console.log(`section ${id} stopped (${code})`);
      if (id === "warehouse") ensure(id);
    });
    return s;
  }

  function waitReady(childPort, child) {
    const until = Date.now() + START_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      const attempt = () => {
        if (child.exitCode !== null || Date.now() > until) return reject(new Error("section did not start"));
        http
          .get({ host: "127.0.0.1", port: childPort, path: "/api/health", timeout: 5000 }, (r) => {
            r.resume();
            resolve();
          })
          .on("error", () => setTimeout(attempt, 250));
      };
      attempt();
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = req.url ?? "/";
    const picked = route(url, req.headers.cookie);
    let target = url;
    if (picked.entry) {
      if (CRAWLER.test(req.headers["user-agent"] ?? "")) target = "/";
      else {
        const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
        res.writeHead(302, { Location: "/", "Set-Cookie": `${COOKIE}=${picked.section}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly${secure}`, "Cache-Control": "no-store" });
        return res.end();
      }
    }
    let id;
    try {
      id = ownerOfAsset(url, picked.section);
    } catch {
      res.writeHead(400);
      return res.end();
    }
    const s = ensure(id);
    s.open++;
    s.last = Date.now();
    res.on("close", () => {
      s.open--;
      s.last = Date.now();
    });
    const failed = () => {
      if (res.headersSent) return res.destroy();
      res.writeHead(503, { "Content-Type": "text/html; charset=utf-8", "Retry-After": "5" });
      res.end('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>لحظة</title><body style="background:#08132d;color:#eef3fa;font-family:sans-serif;display:grid;place-items:center;min-height:100vh;margin:0"><p>نجهّز القسم، لحظات…</p>');
    };
    try {
      await s.ready;
    } catch {
      return failed();
    }
    if (res.destroyed) return;
    const upstream = http.request({ host: "127.0.0.1", port: s.port, method: req.method, path: target, headers: req.headers, agent }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
      r.on("error", () => res.destroy());
    });
    upstream.on("error", failed);
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  });
  // أطول من مهلة موازن الاستضافة، فلا يُغلق اتصال وهو على وشك الاستعمال
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000;

  setInterval(() => {
    for (const [id, s] of running) if (id !== "warehouse" && s.open === 0 && Date.now() - s.last > IDLE_MS) s.child.kill();
    // قبل أن تقتل الاستضافة الخدمة كلها: يُغلق القسم الإضافي ويعود عند الزيارة التالية
    if (limit !== null) {
      const total = rssMb(process.pid) + [...running.values()].reduce((n, s) => n + rssMb(s.child.pid), 0);
      const victim = total > limit * 0.9 ? toEvict(extras(), 1) : null;
      if (victim) {
        console.log(`memory ${Math.round(total)}/${limit} MB: closing ${victim}`);
        running.get(victim).child.kill();
      }
    }
  }, 15_000).unref();
  for (const signal of ["SIGTERM", "SIGINT"])
    process.on(signal, () => {
      closing = true;
      for (const s of running.values()) s.child.kill();
      server.close();
      setTimeout(() => process.exit(0), 3000).unref();
    });
  ensure("warehouse");
  server.listen(port, "0.0.0.0", () => console.log(`sections on :${port} (memory ${limit ?? "unlimited"} MB, extra sections ${maxExtra})`));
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
