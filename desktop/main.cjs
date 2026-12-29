// تطبيق كايروس لسطح المكتب: نافذة + خادم Next على 127.0.0.1 + قاعدة بيانات في مجلد المستخدم. يعمل بلا إنترنت.
// المستودع والمحاسبة تطبيقان منفصلان من هذا الملف نفسه (app/config.json يحدد أيهما).
const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell, utilityProcess } = require("electron");
const { execFile } = require("node:child_process");
const { createHash, randomBytes } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const { siteDigest } = require("./digest.cjs");
const { createVoice } = require("./voice.cjs");

// config.json داخل asar الذي يتحقق Electron من سلامته: الخادم ومفتاحه العام وبصمة الموقع لا تتغير بعد البناء
const config = require("./app/config.json");
const SITE = path.join(process.resourcesPath, "site");
const ICON = path.join(__dirname, "app", "icon.png");
const KEEP_BACKUPS = 7;

app.setPath("userData", path.join(app.getPath("appData"), config.dataDir));
const DATA = path.join(app.getPath("userData"), "data");
const BACKUPS = path.join(app.getPath("userData"), "backups");

let win = null;
let server = null;
let quitting = false;
let restarting = false;

const run_ = promisify(execFile);
/** أرقام تضعها بعض اللوحات الأم بدل رقم حقيقي. */
const FAKE_UUID = /^(0{8}|f{8}|03000200|12345678|00020003)-/i;

/**
 * بصمة ثابتة لهذا الجهاز: رقم اللوحة الأم، فلا يغيّرها تثبيت ويندوز من جديد، ولا تُنقل بنسخ الملفات.
 * حيث لا رقم حقيقياً: معرّف ويندوز. تُرسل مُجزّأة، لا الرقم نفسه.
 */
async function findDeviceId() {
  const ask = (file, args) => run_(file, args, { encoding: "utf8", windowsHide: true, timeout: 30_000 }).then((r) => r.stdout, () => "");
  const system = path.join(process.env.SystemRoot || "C:\\Windows", "System32");
  const board = async () => {
    const uuid = (await ask(path.join(system, "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", "(Get-CimInstance Win32_ComputerSystemProduct).UUID"])).trim();
    return /^[0-9a-f-]{36}$/i.test(uuid) && !FAKE_UUID.test(uuid) ? `board:${uuid.toLowerCase()}` : null;
  };
  const windows = async () => {
    const out = await ask(path.join(system, "reg.exe"), ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid", "/reg:64"]);
    const guid = /MachineGuid\s+REG_SZ\s+(\S+)/.exec(out)?.[1];
    return guid ? `windows:${guid.toLowerCase()}` : null;
  };
  // الطريقة تُختار مرة وتُحفظ: فشل عابر في القراءة لا يحوّل الجهاز إلى «جهاز آخر» فيُقفل على صاحبه
  const memo = path.join(app.getPath("userData"), "device.txt");
  const chosen = fs.existsSync(memo) ? fs.readFileSync(memo, "utf8").trim() : null;
  let id = null;
  for (let i = 0; i < 3 && !id; i++) id = chosen === "windows" ? await windows() : await board();
  if (!id && !chosen) id = await windows();
  if (!id) throw new Error("تعذر التعرف على هذا الجهاز. أعد تشغيل ويندوز ثم حاول مجدداً.");
  if (!chosen) fs.writeFileSync(memo, id.split(":")[0]);
  return createHash("sha256").update(`kairos-desktop:${id}`).digest("hex");
}
let deviceId = null;

/** قيمة عشوائية تُولّد مرة وتبقى على الجهاز. */
function secret(name) {
  const file = path.join(app.getPath("userData"), `${name}.key`);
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

const backups = () => (fs.existsSync(BACKUPS) ? fs.readdirSync(BACKUPS).filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort() : []);

/** نسخة احتياطية يومية قبل فتح القاعدة (وهي مغلقة، فالنسخة متسقة). تبقى آخر سبع. */
function backup() {
  if (!fs.existsSync(DATA)) return;
  const today = new Date().toLocaleDateString("en-CA");
  const target = path.join(BACKUPS, today);
  if (fs.existsSync(target)) return;
  const partial = `${target}.partial`;
  fs.rmSync(partial, { recursive: true, force: true });
  fs.cpSync(DATA, partial, { recursive: true });
  fs.renameSync(partial, target);
  for (const old of backups().slice(0, -KEEP_BACKUPS)) fs.rmSync(path.join(BACKUPS, old), { recursive: true, force: true });
}

/** يعيد آخر نسخة احتياطية. البيانات الحالية تُنقل جانباً ولا تُحذف. */
function restoreLast() {
  const last = backups().at(-1);
  if (!last) return;
  if (fs.existsSync(DATA)) fs.renameSync(DATA, `${DATA}-${Date.now()}`);
  fs.cpSync(path.join(BACKUPS, last), DATA, { recursive: true });
}

async function startServer() {
  // البصمة وفحص السلامة مرة في كل تشغيل، بالتوازي
  if (!deviceId) {
    const [id, digest] = await Promise.all([findDeviceId(), siteDigest(SITE, config.files).catch(() => "")]);
    if (digest !== config.digest) throw new Error("ملفات البرنامج ناقصة أو معدّلة. ثبّته من جديد من الملف الأصلي؛ بياناتك تبقى.");
    deviceId = id;
  }
  const port = await freePort(config.port);
  const origin = `http://localhost:${port}`;
  const log = fs.createWriteStream(path.join(app.getPath("userData"), "server.log"));
  const env = { ...process.env };
  for (const name of ["NODE_OPTIONS", "NODE_PATH", "LOCAL_DATABASE_DIR", "MIGRATION_DATABASE_URL"]) delete env[name];
  const child = utilityProcess.fork(path.join(__dirname, "server.cjs"), [path.join(SITE, "server.js")], {
    cwd: SITE,
    env: {
      ...env,
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      LOCAL_DATABASE: "1",
      DATABASE_URL: "",
      PLATFORM_ADMIN_EMAILS: "",
      BETTER_AUTH_SECRET: secret("session"),
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_TRUSTED_ORIGINS: "",
      DESKTOP_DATA_DIR: DATA,
      // خارج مجلد البيانات عمداً (src/server/desktop-clock.ts)
      DESKTOP_CLOCK_FILE: path.join(process.env.LOCALAPPDATA || app.getPath("appData"), "Kairos", `${config.dataDir}.clock`),
      DESKTOP_DEVICE_ID: deviceId,
      DESKTOP_DEVICE_NAME: os.hostname(),
      DESKTOP_APP_VERSION: app.getVersion(),
      DESKTOP_SERVER: config.server,
      DESKTOP_PUBLIC_KEY: config.publicKey,
    },
    stdio: ["ignore", "pipe", "pipe"],
    serviceName: "Kairos",
  });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  child.done = new Promise((resolve) => child.once("exit", () => {
    child.gone = true;
    resolve();
  }));
  child.on("message", (m) => {
    if (m === "restart") void restart();
  });
  server = child;
  // ‎/login يفتح القاعدة ويطبّق الترحيلات: جاهزيته تعني أن كل شيء جاهز
  const until = Date.now() + 180_000;
  while (Date.now() < until) {
    if (child.gone) throw new Error("server exited");
    const status = await new Promise((resolve) => {
      http.get(`http://127.0.0.1:${port}/login`, { headers: { host: `localhost:${port}` }, timeout: 120_000 }, (r) => {
        r.resume();
        r.on("end", () => resolve(r.statusCode));
      }).on("error", () => resolve(0));
    });
    if (status >= 200 && status < 400) return origin;
    if (status >= 500) throw new Error(`server answered ${status}`);
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("server did not start in time");
}

/** بعد استعادة نسخة احتياطية: يُغلق الخادم ويُفتح على البيانات الجديدة. */
async function restart() {
  if (quitting) return;
  restarting = true;
  win?.loadFile(path.join(__dirname, "splash.html"));
  await stopServer();
  restarting = false;
  await run();
}

/** يغلق القاعدة ثم العملية؛ وبعد مهلة يُنهيها. */
async function stopServer() {
  const child = server;
  server = null;
  if (!child || child.gone) return;
  const force = setTimeout(() => child.kill(), 15_000);
  child.postMessage("stop");
  await child.done;
  clearTimeout(force);
}

function openWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 380,
    minHeight: 560,
    title: config.name,
    icon: ICON,
    backgroundColor: "#08132d",
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.maximize();
  win.loadFile(path.join(__dirname, "splash.html"));
  win.on("closed", () => {
    win = null;
  });
}

/** الميكروفون في صفحات التطبيق ← نافذة الاستماع في Chrome. */
let voice = null;
function connectVoice(own) {
  let target = null;
  voice = createVoice({
    name: config.name,
    port: config.port + 20,
    profile: path.join(app.getPath("userData"), "voice"),
    emit: (m) => target && !target.isDestroyed() && target.send("voice", m),
    granted: () => win?.focus(),
  });
  ipcMain.on("voice", (e, m) => {
    if (!own(e.senderFrame?.url ?? "") || !Number.isSafeInteger(m?.id)) return;
    target = e.sender;
    if (m.type === "start" && /^ar-[A-Z]{2}$/.test(m.lang)) void voice.start(m.id, m.lang);
    else if (m.type === "stop") voice.stop(m.id);
    else if (m.type === "abort") voice.abort(m.id);
  });
}

let guarded = false;
function guard(origin) {
  if (guarded) return;
  guarded = true;
  const own = (url) => {
    try {
      return new URL(url).origin === origin;
    } catch {
      return false;
    }
  };
  const outside = (url) => {
    if (/^(https:|mailto:|tel:)/.test(url)) void shell.openExternal(url);
  };
  connectVoice(own);
  // واتساب والروابط الخارجية في متصفح الجهاز؛ والنافذة لا تغادر التطبيق
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (own(url)) return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true } };
    outside(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (own(url)) return;
    e.preventDefault();
    outside(url);
  });
  // حفظ النسخة الاحتياطية: يسأل صاحبها أين يضعها (فلاشة مثلاً)
  session.defaultSession.on("will-download", (_e, item) => item.setSaveDialogOptions({ title: "احفظ النسخة الاحتياطية", defaultPath: path.join(app.getPath("documents"), item.getFilename()) }));
  // الكاميرا لمسح الباركود، والحافظة، والإشعارات؛ لا شيء غيرها
  const allowed = new Set(["media", "clipboard-read", "clipboard-sanitized-write", "notifications", "fullscreen"]);
  session.defaultSession.setPermissionRequestHandler((wc, permission, done) => done(own(wc.getURL()) && allowed.has(permission)));
}

async function run() {
  for (;;) {
    try {
      fs.mkdirSync(app.getPath("userData"), { recursive: true });
      backup();
      const origin = await startServer();
      if (!win) return;
      guard(origin);
      await win.loadURL(origin).catch(() => undefined); // تحويل الصفحة الأولى يُبلَّغ كإلغاء تحميل
      void server.done.then(() => {
        if (quitting || restarting) return;
        dialog.showErrorBox(config.name, "توقف التطبيق فجأة. بياناتك محفوظة؛ افتحه من جديد.");
        app.quit();
      });
      return;
    } catch (error) {
      if (quitting) return;
      await stopServer();
      const last = backups().at(-1);
      const buttons = ["حاول مجدداً", ...(last ? [`استعد نسخة ${last}`] : []), "إغلاق"];
      const { response } = await dialog.showMessageBox({
        type: "error",
        title: config.name,
        message: "تعذر فتح التطبيق",
        detail: `${last ? "يمكنك استعادة آخر نسخة احتياطية؛ ما سُجّل بعدها لن يظهر، وتبقى البيانات الحالية محفوظة في مجلد جانبي." : "لا نسخة احتياطية بعد."}\n\nملف السجل: ${path.join(app.getPath("userData"), "server.log")}\n${error.message}`,
        buttons,
        cancelId: buttons.length - 1,
      });
      if (response === buttons.length - 1) return app.quit();
      if (last && response === 1) restoreLast();
    }
  }
}

// نسختان معاً تفتحان القاعدة نفسها فتتلفانها: الثانية تُظهر الأولى وتخرج
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.whenReady().then(() => {
    // بلا قائمة، مع إبقاء اختصارات التحرير والتكبير وإعادة التحميل
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: "editMenu" }, { role: "viewMenu" }]));
    app.on("browser-window-created", (_e, w) => w.setMenuBarVisibility(false));
    openWindow();
    win.setMenuBarVisibility(false);
    void run();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", (e) => {
    if (quitting) return;
    e.preventDefault();
    quitting = true;
    voice?.close();
    // خروج فوري بعد إغلاق القاعدة: الخروج العادي يُبقي العملية ثواني، فلا يستجيب التطبيق لمن يفتحه خلالها
    void stopServer()
      .then(() => session.defaultSession.cookies.flushStore())
      .catch(() => undefined)
      .then(() => app.exit(0));
  });
}
