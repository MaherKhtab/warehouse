// Service Worker للتطبيق (كل الإصدارات) — يجعل واجهة التطبيق تفتح وتعمل دون إنترنت.
//
// الاستراتيجيات:
//  - أصول البناء (/_next/static/...): Cache-First. أسماؤها مشفّرة بالمحتوى فلا تتغير أبداً.
//  - أيقونات وبيان التطبيق: Stale-While-Revalidate.
//  - الصفحات (طلبات التنقل GET): Network-First بمهلة قصيرة، ثم النسخة المخزنة من آخر زيارة،
//    ثم صفحة offline.html إن لم تُزر الصفحة على هذا الجهاز قط.
//
// ما لا يُلمس أبداً (يمر للشبكة كما هو):
//  - أي طلب غير GET (Server Actions ومزامنة الطابور وتسجيل الدخول): الكتابة تمر عبر طابور IndexedDB
//    في الواجهة، وهو الذي يقرر الحفظ المحلي وإعادة المحاولة. الـ SW لا يخزّن ولا يعيد أي كتابة.
//  - /api/* (المصادقة وواجهة API والصحة)، وطلبات RSC، وأي طلب من أصل آخر.
//
// العزل الأمني: الصفحات المخزنة تحمل بيانات متجر بعينه، لذا يُمسح مخزن الصفحات كاملاً متى تغيّر
// (المستخدم أو المتجر النشط) أو سُجّل الخروج — الواجهة ترسل النطاق الحالي برسالة SESSION.
// لا تُخزن أبداً: الاستجابات المحوّلة، غير 200، غير HTML، صفحات الدخول، والملفات المنزّلة.
//
// صفحات ليست من التطبيق: الاستضافة المجانية تنام، وأثناء إيقاظها تعيد للمتصفح صفحة انتظار سوداء
// بالإنجليزية بدل الموقع (وكذلك بوابات الواي فاي وصفحات أخطاء الوسطاء). كل استجابة من التطبيق تحمل
// الترويسة X-App-Origin (next.config.ts)؛ صفحة HTML بلا هذه العلامة لا تُخزن أبداً، وإن كانت للصفحة
// نسخة محفوظة تُعرض النسخة فوراً بدلها.

const VERSION = "v5"; // v4: الهوية الليلية (تُمسح الصفحات المخزّنة بالشكل القديم). منذ v3 لا يُخزَّن إلا ما جاء من التطبيق نفسه
const STATIC_CACHE = `wh-static-${VERSION}`;
const PAGES_CACHE = `wh-pages-${VERSION}`;
const META_CACHE = `wh-meta-${VERSION}`;
const CURRENT_CACHES = [STATIC_CACHE, PAGES_CACHE, META_CACHE];

const OFFLINE_URL = "/offline.html";
const SCOPE_KEY = "/__sw/scope";
/** روابط دخول الأقسام (scripts/sections.mjs). */
const SECTION_ENTRIES = new Set(["/almustawda", "/manzili", "/kairos-accounting"]);
const CACHED_AT_HEADER = "x-sw-cached-at";
/** ترويسة يضعها التطبيق على كل استجاباته (next.config.ts). */
const APP_HEADER = "x-app-origin";

/** مهلة الشبكة للصفحات قبل اللجوء للنسخة المخزنة (شبكة المستودع ضعيفة غالباً). */
const NAV_TIMEOUT_MS = 4000;
/** لا يُعاد تسخين صفحة خُزّنت قبل أقل من هذا (حتى لا نوقظ قاعدة البيانات بلا داعٍ). */
const WARM_MAX_AGE_MS = 30 * 60 * 1000;
const MAX_PAGES = 40;
const MAX_STATIC = 400;
const MAX_WARM_URLS = 6;
const MAX_ASSETS_PER_MESSAGE = 250;

/** يُخزَّن مسبقاً عند التثبيت: البيان وحده (يحمل اسم الإصدار وهويته، وتقرؤه offline.html). */
const PUBLIC_ASSETS = new Set(["/manifest.webmanifest"]);

/** أيقونات الإصدار: Stale-While-Revalidate عند أول طلب لها (لا تُخزن مسبقاً: تختلف بين الإصدارات). */
const ICON_RE = /^\/(icon\.svg|apple-icon\.png|icon-192\.png|icon-512\.png|icon-maskable-512\.png|brand\/[a-z-]+\/[\w.-]+\.(png|svg|jpg))$/;

/** صفحات لا تُخزن نسختها أبداً: المصادقة وتنزيل الملفات وواجهات API. */
const NEVER_CACHE_PREFIXES = ["/api/", "/login", "/signup", "/export/"];

const TIMEOUT = Symbol("timeout");

/* ───────────────────────── أدوات ───────────────────────── */

function sameOrigin(url) {
  return url.origin === self.location.origin;
}

function isStaticAsset(url) {
  return url.pathname.startsWith("/_next/static/");
}

function neverCache(pathname) {
  return NEVER_CACHE_PREFIXES.some((p) =>
    p.endsWith("/") ? pathname.startsWith(p) : pathname === p || pathname.startsWith(`${p}/`),
  );
}

/** مسار داخلي آمن: يبدأ بـ / مفردة وبلا أصل آخر. */
function safePath(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return null;
  try {
    const url = new URL(value, self.location.origin);
    return sameOrigin(url) ? url : null;
  } catch {
    return null;
  }
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(TIMEOUT), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** يحذف أقدم المدخلات (ترتيب الإدراج) حتى لا يتجاوز المخزن حده. */
async function trimCache(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

function isHtml(response) {
  return (response.headers.get("content-type") || "").includes("text/html");
}

/** من التطبيق نفسه؟ صفحة إيقاظ الاستضافة وبوابات الواي فاي لا تحمل العلامة. */
function fromApp(response) {
  return response.headers.has(APP_HEADER);
}

/** يصلح للتخزين: ناجح ومن نفس الأصل، ولا يكون HTML غريباً مكان سكربت أو أيقونة أو صفحة. */
function storable(response) {
  return response.ok && response.type === "basic" && (!isHtml(response) || fromApp(response));
}

function isCacheablePage(request, response) {
  if (!response || response.status !== 200 || response.type !== "basic" || response.redirected) return false;
  const url = new URL(request.url);
  if (!sameOrigin(url) || neverCache(url.pathname)) return false;
  if ((response.headers.get("content-disposition") || "").toLowerCase().includes("attachment")) return false;
  return isHtml(response) && fromApp(response);
}

/* ───────────────────────── الأصول الثابتة ───────────────────────── */

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (storable(response)) {
    await cache.put(request, response.clone());
    void trimCache(STATIC_CACHE, MAX_STATIC);
  }
  return response;
}

async function staleWhileRevalidate(event) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(event.request);
  const refresh = fetch(event.request)
    .then(async (response) => {
      if (storable(response)) await cache.put(event.request, response.clone());
      return response;
    })
    .catch(() => null);
  event.waitUntil(refresh);
  if (hit) return hit;
  const fresh = await refresh;
  return fresh || Response.error();
}

/** يخزن أصول /_next/static المذكورة في صفحة (سكربتات وأنماط وخطوط وأجزاء RSC) إن لم تكن مخزنة. */
async function cacheAssetUrls(paths) {
  const cache = await caches.open(STATIC_CACHE);
  let added = 0;
  for (const path of paths) {
    const url = safePath(path);
    if (!url || !isStaticAsset(url)) continue;
    if (await cache.match(url.href)) continue;
    try {
      const response = await fetch(url.href, { credentials: "same-origin" });
      if (storable(response)) {
        await cache.put(url.href, response);
        added += 1;
      }
    } catch {
      // دون اتصال أو فشل مؤقت: يُجلب عند أول استخدام فعلي
    }
  }
  if (added > 0) await trimCache(STATIC_CACHE, MAX_STATIC);
}

const ASSET_RE = /\/_next\/static\/[A-Za-z0-9_\-./~%]+\.(?:js|css|woff2?|ttf|otf|svg|png|jpg|jpeg|webp|avif|ico)/g;

function assetsInHtml(html) {
  return [...new Set(html.match(ASSET_RE) || [])].slice(0, MAX_ASSETS_PER_MESSAGE);
}

/* ───────────────────────── الصفحات ───────────────────────── */

/** يخزن نسخة الصفحة مع وقت التخزين، ثم أصولها الثابتة كي تعمل كاملة عند إعادة التحميل دون اتصال. */
async function storePage(request, response) {
  const body = await response.text();
  const headers = new Headers(response.headers);
  headers.set(CACHED_AT_HEADER, String(Date.now()));
  const cache = await caches.open(PAGES_CACHE);
  await cache.put(request.url, new Response(body, { status: 200, statusText: response.statusText, headers }));
  await trimCache(PAGES_CACHE, MAX_PAGES);
  await cacheAssetUrls(assetsInHtml(body));
}

async function matchPage(request) {
  const cache = await caches.open(PAGES_CACHE);
  // المطابقة التامة أولاً، ثم نفس المسار بأي معاملات (?kind=receipt يفتح /stock المخزنة)
  return (await cache.match(request.url)) || (await cache.match(request.url, { ignoreSearch: true })) || null;
}

async function offlineFallback() {
  const cache = await caches.open(STATIC_CACHE);
  const page = await cache.match(OFFLINE_URL);
  if (page) return page;
  return new Response(
    '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>دون اتصال</title><p style="font-family:system-ui;padding:2rem">لا يوجد اتصال بالإنترنت، وهذه الصفحة لم تُفتح على هذا الجهاز من قبل.</p></html>',
    { status: 503, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

async function networkFirstPage(event) {
  const { request } = event;
  const network = fetch(request).then(async (response) => {
    if (isCacheablePage(request, response)) await storePage(request, response.clone());
    return response;
  });
  // يكمل التخزين في الخلفية حتى لو أُعيدت النسخة المخزنة بسبب المهلة
  event.waitUntil(network.catch(() => undefined));

  let result;
  try {
    result = await withTimeout(network, NAV_TIMEOUT_MS);
  } catch {
    result = null; // فشل شبكة فعلي (دون اتصال)
  }
  // صفحة HTML ليست من التطبيق (الخادم يستيقظ، بوابة واي فاي): النسخة المحفوظة أولى منها
  const foreign = result && result !== TIMEOUT && isHtml(result) && !fromApp(result);
  if (result && result !== TIMEOUT && result.status < 500 && !foreign) return result;

  const cached = await matchPage(request);
  if (cached) return cached;
  if (result === TIMEOUT) {
    try {
      return await network; // لا نسخة مخزنة: ننتظر الشبكة البطيئة بدل صفحة الانقطاع
    } catch {
      return offlineFallback();
    }
  }
  return result || offlineFallback(); // خطأ خادم بلا نسخة مخزنة يُعرض كما هو
}

/** يجلب صفحة أساسية ويخزنها مسبقاً (مثل /floor) إن كانت نسختها قديمة أو غير موجودة. */
async function warmPage(url) {
  const cache = await caches.open(PAGES_CACHE);
  const existing = await cache.match(url.href);
  const cachedAt = Number(existing?.headers.get(CACHED_AT_HEADER) || 0);
  if (existing && Date.now() - cachedAt < WARM_MAX_AGE_MS) return;
  try {
    const request = new Request(url.href, {
      credentials: "same-origin",
      redirect: "manual",
      headers: { accept: "text/html" },
    });
    const response = await fetch(request);
    if (isCacheablePage(request, response)) await storePage(request, response);
  } catch {
    // دون اتصال: تبقى النسخة السابقة إن وجدت
  }
}

/* ───────────────────────── عزل الجلسة ───────────────────────── */

async function readScope() {
  const meta = await caches.open(META_CACHE);
  const hit = await meta.match(SCOPE_KEY);
  if (!hit) return undefined;
  try {
    const data = await hit.json();
    return typeof data.scope === "string" ? data.scope : null;
  } catch {
    return undefined;
  }
}

async function writeScope(scope) {
  const meta = await caches.open(META_CACHE);
  await meta.put(SCOPE_KEY, new Response(JSON.stringify({ scope }), { headers: { "content-type": "application/json" } }));
}

/**
 * الواجهة تعلن (المستخدم:المتجر) الحالي. أي تغيير — خروج، مستخدم آخر، متجر آخر — يمسح كل الصفحات
 * المخزنة قبل أي شيء آخر، فلا تظهر بيانات متجر لغير أصحابه على الجهاز نفسه.
 */
async function handleSession(data) {
  const scope = typeof data.scope === "string" && data.scope.length > 0 && data.scope.length < 200 ? data.scope : null;
  const previous = await readScope();
  if (previous !== scope) {
    await caches.delete(PAGES_CACHE);
    await writeScope(scope);
  }
  if (!scope) return;

  const assets = Array.isArray(data.assets) ? data.assets.slice(0, MAX_ASSETS_PER_MESSAGE) : [];
  await cacheAssetUrls(assets);

  const warm = Array.isArray(data.warm) ? data.warm.slice(0, MAX_WARM_URLS) : [];
  for (const path of warm) {
    const url = safePath(path);
    if (url && !neverCache(url.pathname)) await warmPage(url);
  }
}

/* ───────────────────────── دورة الحياة ───────────────────────── */

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      await cache.add(new Request(OFFLINE_URL, { cache: "reload" }));
      // الأيقونات والبيان تحسين؛ فشلها لا يمنع التثبيت
      await Promise.all(
        [...PUBLIC_ASSETS].map((path) => cache.add(new Request(path, { cache: "reload" })).catch(() => undefined)),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith("wh-") && !CURRENT_CACHES.includes(n)).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (event.origin && event.origin !== self.location.origin) return;
  if (data.type === "SESSION") event.waitUntil(handleSession(data));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return; // الكتابة لا تمر عبر الـ SW أبداً
  if (request.headers.has("range")) return;
  const url = new URL(request.url);
  if (!sameOrigin(url) || url.pathname.startsWith("/api/")) return;

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (PUBLIC_ASSETS.has(url.pathname) || ICON_RE.test(url.pathname) || url.pathname === OFFLINE_URL) {
    event.respondWith(staleWhileRevalidate(event));
    return;
  }
  if (request.mode === "navigate") {
    if (SECTION_ENTRIES.has(url.pathname.replace(/\/+$/, ""))) {
      // دخول قسم آخر: صفحات القسم السابق لا تُعرض مكانه مهما تأخر الخادم
      event.respondWith(caches.delete(PAGES_CACHE).then(() => fetch(request)).catch(() => offlineFallback()));
      return;
    }
    event.respondWith(networkFirstPage(event));
  }
  // غير ذلك (طلبات RSC والجلب المسبق والصور الديناميكية): الشبكة مباشرة.
  // فشل RSC دون اتصال يجعل Next ينتقل تنقلاً كاملاً، فيلتقطه فرع navigate أعلاه من المخزن.
});
