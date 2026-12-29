// يعمل داخل محرك Node على الهاتف: يحضّر البيئة، ينسخ البيانات احتياطياً مرة كل يوم، ثم يشغّل بناء Next القائم بذاته.
// يكلّم التطبيق (Engine.java) بأسطر: KAIROS_READY <العنوان> أو KAIROS_ERROR <السبب>، ويسمع "stop" من stdin.
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const { syncBuiltinESMExports } = require("node:module");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const ROOT = process.env.KAIROS_ROOT;
const SITE = process.env.KAIROS_SITE;
const DATA = path.join(ROOT, "data");
const BACKUPS = path.join(ROOT, "backups");
const KEEP_BACKUPS = 3; // مساحة الهاتف أضيق من الحاسوب
const RESTART = 75;

const say = (line) => process.stdout.write(`${line}\n`);

// أندرويد 11 فأحدث يمنع قراءة بطاقات الشبكة، فترمي بدل أن تعيد قائمة
const interfaces = os.networkInterfaces;
os.networkInterfaces = () => {
  try {
    return interfaces();
  } catch {
    return {};
  }
};
syncBuiltinESMExports();

let closing = null;
/** يغلق القاعدة بهدوء ثم يخرج؛ وبعد مهلة يخرج على أي حال. */
function leave(code) {
  closing ??= (async () => {
    setTimeout(() => process.exit(code), 10_000).unref();
    try {
      await globalThis.__closeDatabase?.();
    } finally {
      process.exit(code);
    }
  })();
}
globalThis.__restartApp = () => leave(RESTART); // بعد وصول ملف استعادة
process.stdin.on("data", (d) => String(d).includes("stop") && leave(0));
process.stdin.on("end", () => leave(0)); // أُغلق التطبيق

function secret(name) {
  const file = path.join(ROOT, `${name}.key`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, randomBytes(32).toString("base64url"), { mode: 0o600 });
  return fs.readFileSync(file, "utf8").trim();
}

/** المنفذ ثابت ما أمكن: جلسة الدخول وإعدادات الواجهة مربوطة بالعنوان. */
function freePort(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(freePort(port + 1)));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(port)));
  });
}

/** نسخة يومية قبل فتح القاعدة (وهي مغلقة، فالنسخة متسقة). فشلها لا يمنع العمل. */
function backup() {
  if (!fs.existsSync(DATA)) return;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const target = path.join(BACKUPS, today);
  if (fs.existsSync(target)) return;
  const partial = `${target}.partial`;
  try {
    fs.rmSync(partial, { recursive: true, force: true });
    fs.cpSync(DATA, partial, { recursive: true });
    fs.renameSync(partial, target);
    const all = fs.readdirSync(BACKUPS).filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort();
    for (const old of all.slice(0, -KEEP_BACKUPS)) fs.rmSync(path.join(BACKUPS, old), { recursive: true, force: true });
  } catch (error) {
    console.error("backup skipped", error);
    fs.rmSync(partial, { recursive: true, force: true });
  }
}

const status = (url) => new Promise((resolve) => {
  http.get(url, (r) => {
    r.resume();
    r.on("end", () => resolve(r.statusCode));
  }).on("error", () => resolve(0));
});

async function main() {
  backup();
  const port = await freePort(Number(process.env.KAIROS_PORT));
  const origin = `http://localhost:${port}`;
  Object.assign(process.env, {
    NODE_ENV: "production",
    HOSTNAME: "127.0.0.1",
    PORT: String(port),
    LOCAL_DATABASE: "1",
    BETTER_AUTH_SECRET: secret("session"),
    BETTER_AUTH_URL: origin,
    DESKTOP_DATA_DIR: DATA,
    DESKTOP_CLOCK_FILE: path.join(ROOT, "clock"),
    DESKTOP_PHONE: "1",
    DESKTOP_APP_VERSION: fs.existsSync(path.join(SITE, "..", "version")) ? fs.readFileSync(path.join(SITE, "..", "version"), "utf8").trim() : "",
  });
  require(path.join(SITE, "server.js"));
  // صفحة الدخول تفتح القاعدة وتطبّق الترحيلات: جوابها يعني أن كل شيء جاهز
  for (const until = Date.now() + 240_000; Date.now() < until; ) {
    const code = await status(`${origin}/login`);
    if (code >= 200 && code < 400) return say(`KAIROS_READY ${origin}`);
    if (code >= 500) throw new Error(`الخادم أجاب ${code}`);
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("لم يبدأ الخادم في الوقت المتوقع");
}

main().catch((error) => {
  console.error(error);
  say(`KAIROS_ERROR ${error.message}`);
  leave(1);
});
