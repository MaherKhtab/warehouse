// الصوت في تطبيق سطح المكتب، عبر الإنترنت: محرك التطبيق لا يتعرف على الكلام، وChrome المثبّت على الجهاز يتعرف عليه.
// نافذة Chrome صغيرة ظاهرة تسمع حين يضغط المستخدم الميكروفون، وتعيد النص إلى التطبيق عبر هذا الجهاز وحده.
// إذن الميكروفون يعطيه المستخدم بنفسه في Chrome مرة واحدة. لا تسمع النافذة إلا بعد ضغطة، وتُغلق مع التطبيق.
const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const MAX_BODY = 20_000;
/** فتح Chrome أول مرة على جهاز بطيء. */
const OPEN_MS = 30_000;

function findChrome(env = process.env, exists = fs.existsSync) {
  const roots = [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].filter(Boolean);
  return roots.map((r) => path.join(r, "Google", "Chrome", "Application", "chrome.exe")).find((f) => exists(f)) ?? null;
}

/** emit(رسالة إلى نافذة التطبيق)، granted(): سُمح بالميكروفون فتعود نافذة التطبيق إلى الأمام. */
function createVoice({ name, port, profile, emit, granted, chrome = findChrome, launch = spawn }) {
  const token = randomBytes(24).toString("base64url");
  let server = null;
  let origin = "";
  let child = null;
  let helper = null; // اتصال النافذة المفتوحة
  let wanted = null; // طلب استماع ينتظر فتح النافذة
  let waiting = null;
  let session = 0;

  const fail = (id, error) => emit({ id, type: "error", error });
  const tell = (message) => helper?.write(`data: ${JSON.stringify(message)}\n\n`);

  function handle(req, res) {
    const url = new URL(req.url ?? "/", origin);
    // صفحة إنترنت لا تصل إلى هنا: العنوان المحلي والرمز السري لازمان معاً
    if (req.headers.host !== new URL(origin).host || url.searchParams.get("t") !== token) return res.writeHead(403).end();
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
      });
      return res.end(page(name));
    }
    if (req.method === "GET" && url.pathname === "/events") {
      helper?.end();
      helper = res;
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      res.write(":\n\n");
      res.on("close", () => {
        if (helper !== res) return;
        helper = null;
        if (session) fail(session, "aborted");
      });
      if (wanted) {
        clearTimeout(waiting);
        tell(wanted);
        wanted = null;
      }
      return;
    }
    if (req.method === "POST" && url.pathname === "/say") {
      let body = "";
      req.on("data", (c) => {
        body += c;
        if (body.length > MAX_BODY) req.destroy();
      });
      req.on("end", () => {
        res.writeHead(204).end();
        try {
          const m = JSON.parse(body);
          if (m.type === "granted") granted();
          else if (m.id === session) emit(m);
        } catch {}
      });
      return;
    }
    res.writeHead(404).end();
  }

  function listen(at) {
    return new Promise((resolve, reject) => {
      const s = http.createServer(handle);
      s.once("error", (e) => (e.code === "EADDRINUSE" && at < port + 20 ? listen(at + 1).then(resolve, reject) : reject(e)));
      s.listen(at, "127.0.0.1", () => {
        server = s;
        origin = `http://localhost:${at}`; // ثابت ما أمكن: إذن الميكروفون مربوط بالعنوان
        resolve();
      });
    });
  }

  async function start(id, lang) {
    session = id;
    const message = { type: "start", id, lang };
    if (helper) return tell(message);
    const exe = chrome();
    if (!exe) return fail(id, "no-browser");
    wanted = message;
    clearTimeout(waiting);
    waiting = setTimeout(() => {
      wanted = null;
      fail(id, "network");
    }, OPEN_MS);
    try {
      if (!server) await listen(port);
      if (child && child.exitCode === null) return;
      child = launch(exe, [`--app=${origin}/?t=${token}`, `--user-data-dir=${profile}`, "--window-size=420,340", "--no-first-run", "--no-default-browser-check"], { stdio: "ignore" });
      child.once("error", () => {
        child = null;
        fail(id, "network");
      });
      child.once("exit", () => {
        child = null;
      });
    } catch {
      fail(id, "network");
    }
  }

  return {
    start,
    stop: (id) => id === session && tell({ type: "stop", id }),
    abort: (id) => {
      if (id !== session) return;
      session = 0;
      wanted = null;
      clearTimeout(waiting);
      tell({ type: "abort", id });
    },
    close: () => {
      session = 0;
      clearTimeout(waiting);
      tell({ type: "close" });
      helper?.end();
      child?.kill();
      server?.close();
    },
  };
}

const escape = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function page(name) {
  return `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>صوت ${escape(name)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#08132d;color:#eef3fa;font:1rem/1.8 "Segoe UI",Tahoma,sans-serif;text-align:center}main{padding:1.25rem;max-width:22rem}h1{font-size:1.25rem;margin:0 0 .4rem}p{margin:0;color:#b3c3d8}i{display:block;width:3.5rem;height:3.5rem;margin:0 auto 1rem;border-radius:50%;border:3px solid #355277;box-sizing:border-box}.on i{background:#f1c682;border-color:#f1c682}</style>
<main id="m"><i></i><h1 id="h" role="status">لحظة…</h1><p id="p"></p></main>
<script>${`(${client})()`}</script></html>`;
}

/* يعمل داخل Chrome */
function client() {
  const t = new URLSearchParams(location.search).get("t");
  const $ = (id) => document.getElementById(id);
  const show = (on, h, p) => {
    $("m").className = on ? "on" : "";
    $("h").textContent = h;
    $("p").textContent = p;
  };
  // بالترتيب: نتيجة لا تسبق أختها
  let queue = Promise.resolve();
  const say = (m) => {
    queue = queue.then(() => fetch(`/say?t=${t}`, { method: "POST", body: JSON.stringify(m) })).catch(() => {});
  };
  const ready = () => show(false, "جاهز", "اضغط الميكروفون في البرنامج وتكلّم. يمكنك تصغير هذه النافذة، ولا تسمع إلا بعد ضغطك.");
  let rec = null;
  let id = 0;
  let known = false;
  async function start(m) {
    abort();
    id = m.id;
    const mine = m.id;
    if (!navigator.onLine) return say({ id: mine, type: "error", error: "offline" });
    let stream;
    try {
      if (!known) show(false, "اسمح بالميكروفون", "اضغط «السماح» في أعلى هذه النافذة. تُسأل مرة واحدة.");
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      show(false, "الميكروفون غير مسموح", "اضغط رمز الإعدادات في أعلى النافذة واسمح بالميكروفون، ثم أعد المحاولة من البرنامج.");
      return say({ id: mine, type: "error", error: e.name === "NotFoundError" ? "audio-capture" : "not-allowed" });
    }
    const release = () => stream.getTracks().forEach((x) => x.stop());
    if (!known) {
      known = true;
      say({ type: "granted" });
    }
    if (id !== mine) return release();
    const r = (rec = new webkitSpeechRecognition());
    r.lang = m.lang;
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 5;
    r.onstart = () => {
      show(true, "أسمعك…", "تكلّم الآن.");
      say({ id: mine, type: "start" });
    };
    r.onspeechstart = () => say({ id: mine, type: "speechstart" });
    r.onresult = (e) => say({ id: mine, type: "result", results: [...e.results].map((x) => ({ isFinal: x.isFinal, alternatives: [...x].map((a) => ({ transcript: a.transcript, confidence: a.confidence })) })) });
    r.onerror = (e) => say({ id: mine, type: "error", error: e.error === "network" && !navigator.onLine ? "offline" : e.error });
    r.onend = () => {
      release();
      if (rec === r) {
        rec = null;
        ready();
      }
      say({ id: mine, type: "end" });
    };
    try {
      r.start(stream.getAudioTracks()[0]);
    } catch {
      release();
      say({ id: mine, type: "error", error: "network" });
    }
  }
  function abort() {
    id = 0;
    rec?.abort();
  }
  const events = new EventSource(`/events?t=${t}`);
  events.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "start") void start(m);
    else if (m.type === "stop") rec?.stop();
    else if (m.type === "abort") abort();
    else if (m.type === "close") window.close();
  };
  events.onerror = () => {
    abort();
    show(false, "أُغلق البرنامج", "يمكنك إغلاق هذه النافذة.");
  };
  ready();
}

module.exports = { createVoice, findChrome };
