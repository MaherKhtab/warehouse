// يبني تطبيقي سطح المكتب:
//   node desktop/build.mjs warehouse          → مثبّت «المستودع» في desktop/dist
//   node desktop/build.mjs accounting         → مثبّت «كايروس للمحاسبة»
//   node desktop/build.mjs warehouse --dir    → نسخة مفكوكة للتجربة بلا مثبّت
//   --skip-next يعيد استعمال آخر بناء Next
//   --site-only يتوقف قبل تحزيم ويندوز: الموقع في desktop/app لتطبيق الهاتف (mobile/offline/build.mjs)
// ELECTRON_DIST: مجلد فيه ملف electron-vX-win32-x64.zip منزّلاً مسبقاً (حين ينقطع التنزيل التلقائي).
// خادم التفعيل: KAIROS_SERVER، والافتراضي الموقع المنشور. مفتاحه العام يُؤخذ منه ويُبنى داخل التطبيق، فانشر الموقع أولاً.
// KAIROS_TEST=1: مجلد بيانات منفصل، لتجربة لا تلمس بيانات النسخة المثبتة على هذا الجهاز.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const APPS = {
  warehouse: { name: "المستودع", file: "Kairos-Warehouse", appId: "com.kairos.warehouse", dataDir: "KairosWarehouse", port: 47310, icon: "public/icon-512.png" },
  accounting: { name: "كايروس للمحاسبة", file: "Kairos-Accounting", appId: "com.kairos.accounting", dataDir: "KairosAccounting", port: 47350, icon: "public/brand/accounting/icon-512.png" },
  // تطبيق أندرويد وحده: نسخة ويندوز متوقفة بطلب المالك (أزل siteOnly لتفعيلها)
  alhadi: { name: "مركز الهادي", file: "AlHadi", appId: "com.kairos.alhadi", dataDir: "AlHadi", port: 47390, icon: "public/brand/alhadi/icon-512.png", siteOnly: true },
};
const id = process.argv[2];
const spec = Object.hasOwn(APPS, id ?? "") ? APPS[id] : null;
if (!spec) {
  console.error("usage: node desktop/build.mjs <warehouse|accounting|alhadi> [--dir] [--skip-next]");
  process.exit(1);
}
if (spec.siteOnly && !process.argv.includes("--site-only")) {
  console.error(`${spec.name}: أندرويد فقط. شغّله مع --site-only ثم node mobile/offline/build.mjs ${id}`);
  process.exit(1);
}
const server = (process.env.KAIROS_SERVER ?? "https://warehouse-l0k6.onrender.com").replace(/\/+$/, "");
if (process.env.KAIROS_TEST) spec.dataDir += "-Test";
const publicKey = await fetch(`${server}/api/app/key`, { signal: AbortSignal.timeout(120_000) }).then((r) => r.json()).then((k) => k.publicKey, () => null);
if (!/^[A-Za-z0-9_-]{87}$/.test(publicKey ?? "")) {
  console.error(`لم يعطِ ${server} مفتاح التفعيل. انشر الموقع بهذا الإصدار أولاً ثم أعد البناء.`);
  process.exit(1);
}

function run(args, cwd, env = {}) {
  const r = spawnSync(process.execPath, args, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const next = path.join(ROOT, `.next-desktop-${id}`);
if (!process.argv.includes("--skip-next")) {
  run([path.join("node_modules", "next", "dist", "bin", "next"), "build"], ROOT, { NEXT_PUBLIC_APP_EDITION: id, NEXT_PUBLIC_DESKTOP: "1", NEXT_PUBLIC_COMBINED: "" });
}

// البناء القائم بذاته يحفظ بنية المجلدات من جذر التتبع: نجد server.js أينما وقع
const standalone = path.join(next, "standalone");
const find = (dir, depth = 0) => {
  if (existsSync(path.join(dir, "server.js"))) return dir;
  if (depth > 3) return null;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name === "node_modules") continue;
    const hit = find(path.join(dir, e.name), depth + 1);
    if (hit) return hit;
  }
  return null;
};
const site = find(standalone);
if (!site) throw new Error("standalone server.js not found");

const out = path.join(HERE, "app");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
// dereference: الوصلات (junction) تصبح ملفات حقيقية داخل التطبيق
const target = path.join(out, "site");
const PRIVATE = /[\\/]\.(env[^\\/]*|data|git)$/;
cpSync(site, target, { recursive: true, dereference: true, filter: (src) => !PRIVATE.test(src) });
cpSync(path.join(next, "static"), path.join(target, path.basename(next), "static"), { recursive: true });
cpSync(path.join(ROOT, "public"), path.join(target, "public"), { recursive: true });
cpSync(path.join(ROOT, "db", "migrations"), path.join(target, "db", "migrations"), { recursive: true });
const leaked = readdirSync(out, { recursive: true }).filter((f) => PRIVATE.test(`/${f}`));
if (leaked.length) throw new Error(`private files in the package: ${leaked.join(", ")}`);
// ما سوى هذا دخل بالخطأ (ملفات بناء سابقة تتداخل فتطول مساراتها، ويُسقطها مثبّت ويندوز فيرفض البرنامج أن يعمل)
const KNOWN = new Set(["db", "node_modules", "package.json", "public", "server.js", path.basename(next)]);
const strange = readdirSync(target).filter((f) => !KNOWN.has(f));
if (strange.length) throw new Error(`unexpected files in the package: ${strange.join(", ")}`);
const longest = readdirSync(target, { recursive: true }).reduce((a, b) => (b.length > a.length ? b : a), "");
// مجلد التثبيت عند الزبون يأخذ حتى 100 حرف، وحد ويندوز 260
if (longest.length > 150) throw new Error(`path too long for Windows (${longest.length}): ${longest}`);
cpSync(path.join(ROOT, spec.icon), path.join(out, "icon.png"));
// يشغّل الموقع المحزوم فعلاً على قاعدة مؤقتة: صفحة الدخول تفتح القاعدة وتطبّق الترحيلات، فنجاحها يعني أن لا ملف ناقصاً
const probe = path.join(HERE, "dist", `probe-${id}`);
rmSync(probe, { recursive: true, force: true });
const child = spawn(process.execPath, [path.join(target, "server.js")], {
  cwd: target,
  stdio: ["ignore", "ignore", "inherit"],
  env: { ...process.env, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: "47399", LOCAL_DATABASE: "1", DATABASE_URL: "", BETTER_AUTH_SECRET: "build-probe-only-0123456789abcdef", BETTER_AUTH_URL: "http://localhost:47399", DESKTOP_DATA_DIR: probe, DESKTOP_DEVICE_ID: "0".repeat(64) },
});
let status = 0;
for (let i = 0; i < 90 && status === 0 && child.exitCode === null; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  status = await fetch("http://127.0.0.1:47399/login", { redirect: "manual", signal: AbortSignal.timeout(150_000) })
    .then(async (r) => ((await r.text()).includes("/activate") ? r.status : 500))
    .catch(() => 0); // لم يجهز بعد، أو الجهاز بطيء: نعيد المحاولة
}
child.kill();
await new Promise((r) => setTimeout(r, 1500));
rmSync(probe, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
if (status < 200 || status >= 400) throw new Error(`the packaged site does not start (${status})`);
console.log("packaged site starts correctly");

// بعد الفحص: البصمة تُحسب على ما سيُحزَم فعلاً، وتُحفظ مع الإعدادات داخل asar
const { siteDigest, siteFiles } = createRequire(import.meta.url)("./digest.cjs");
const files = await siteFiles(target);
const digest = await siteDigest(target, files);
writeFileSync(path.join(out, "config.json"), JSON.stringify({ id, name: spec.name, dataDir: spec.dataDir, port: spec.port, server, publicKey, digest, files }));

if (process.argv.includes("--site-only")) process.exit(0);

const { version } = JSON.parse(readFileSync(path.join(HERE, "package.json"), "utf8"));
const builderConfig = path.join(HERE, "dist", `builder-${id}.json`);
mkdirSync(path.dirname(builderConfig), { recursive: true });
writeFileSync(
  builderConfig,
  JSON.stringify({
    appId: spec.appId,
    productName: spec.file,
    // مجلد التثبيت يأخذ اسم الحزمة: اسم لكل تطبيق، وإلا كُتب أحدهما فوق الآخر على الجهاز نفسه
    extraMetadata: { name: spec.file.toLowerCase() },
    directories: { output: `dist/${id}`, buildResources: "app" },
    files: ["main.cjs", "preload.cjs", "server.cjs", "digest.cjs", "voice.cjs", "splash.html", "app/config.json", "app/icon.png"],
    // الموقع نفسه ينسخه after-pack.cjs
    afterPack: path.join(HERE, "after-pack.cjs"),
    asar: true,
    // لا يعمل البرنامج إلا من asar سليم، ولا يُستعمل كمحرك Node ولا يُفتح للتنقيح
    electronFuses: {
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
      enableCookieEncryption: true,
    },
    npmRebuild: false,
    ...(process.env.ELECTRON_DIST ? { electronDist: process.env.ELECTRON_DIST } : {}),
    electronLanguages: ["ar", "en-US"],
    win: { target: [{ target: "nsis", arch: ["x64"] }], icon: "app/icon.png" },
    nsis: {
      artifactName: `${spec.file}-Setup-${version}.exe`,
      shortcutName: spec.name,
      uninstallDisplayName: spec.name,
      oneClick: true,
      perMachine: false,
      // إزالة البرنامج لا تحذف بيانات الزبون
      deleteAppDataOnUninstall: false,
    },
  }, null, 2),
);
run([path.join("node_modules", "electron-builder", "cli.js"), "--win", ...(process.argv.includes("--dir") ? ["--dir"] : []), "--config", builderConfig, "--publish", "never"], HERE);
