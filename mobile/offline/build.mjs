// يبني تطبيق أندرويد الذي يعمل وحده: الخادم وقاعدة البيانات داخل الهاتف.
//   node desktop/build.mjs accounting --site-only   ← الموقع القائم بذاته، ومفتاح التفعيل من الموقع المنشور
//   node mobile/offline/build.mjs accounting        ← mobile/dist/Kairos-Accounting-Phone-<الإصدار>.apk
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildApk, signerDigest } from "../apk.mjs";
import { buildEngine } from "./engine.mjs";

const SHARED = { version: "1.0.9", code: 10 }; // يزيد واحداً مع كل إصدار، وإلا رفض أندرويد التحديث
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..");
const APPS = {
  accounting: { id: "com.kairos.accounting", file: "Kairos-Accounting-Phone", icon: "public/brand/accounting/icon-maskable-512.png" },
  warehouse: { id: "com.kairos.warehouse", file: "Kairos-Warehouse-Phone", icon: "public/icon-maskable-512.png" },
  // لزبون واحد، بإصداره المستقل
  alhadi: { id: "com.kairos.alhadi", file: "AlHadi-Center", icon: "public/brand/alhadi/icon-maskable-512.png", version: "1.1.1", code: 3, loading: { mark: "public/brand/alhadi/icon.svg", texts: [["<title>كايروس</title>", "<title>مركز الهادي</title>"], ["نفتح محلك", "نفتح مركز الهادي"]] } },
};
const id = process.argv[2];
const spec = Object.hasOwn(APPS, id ?? "") ? APPS[id] : null;
if (!spec) {
  console.error("usage: node mobile/offline/build.mjs <accounting|warehouse|alhadi>");
  process.exit(1);
}
const { version: VERSION, code: CODE } = { ...SHARED, ...spec };
const packed = path.join(ROOT, "desktop", "app");
const config = JSON.parse(readFileSync(path.join(packed, "config.json"), "utf8"));
if (config.id !== id) throw new Error(`شغّل أولاً: node desktop/build.mjs ${id} --site-only`);

const build = path.join(HERE, "build");
rmSync(build, { recursive: true, force: true });
const cert = buildEngine(path.join(build, "engine"));

// محتوى site.zip: الموقع ومشغّله
const pack = path.join(build, "pack");
const site = path.join(pack, "site");
// مكتبات ويندوز الأصلية لا تعمل على الهاتف، والتطبيق لا يحتاجها (معالجة الصور في next/image غير مستعملة)
const SKIP = /[\\/]node_modules[\\/](@img|sharp|@emnapi)([\\/]|$)|\.map$/;
cpSync(path.join(packed, "site"), site, { recursive: true, filter: (src) => !SKIP.test(src.slice(packed.length)) });
const native = readdirSync(site, { recursive: true }).filter((f) => /\.(node|dll|exe)$/.test(f));
if (native.length) throw new Error(`ملفات ويندوز في الحزمة: ${native.join(", ")}`);
// مسارات جهاز البناء لا معنى لها على الهاتف
const next = readdirSync(site).find((d) => d.startsWith(".next-desktop-"));
for (const f of ["server.js", path.join(next, "required-server-files.json")]) {
  const file = path.join(site, f);
  const text = readFileSync(file, "utf8").replace(/"[A-Za-z]:(?:\\\\|\/)Users[^"]*"/g, '"/"');
  if (/[A-Za-z]:(\\\\|\/)Users/.test(text)) throw new Error(`مسار جهاز البناء في ${f}`);
  writeFileSync(file, text);
}
writeFileSync(path.join(pack, "cert.pem"), cert);
writeFileSync(path.join(pack, "openssl.cnf"), "");
writeFileSync(path.join(pack, "version"), VERSION);
cpSync(path.join(HERE, "assets", "phone.cjs"), path.join(pack, "phone.cjs"));

const app = path.join(build, "app");
for (const d of ["src", "res"]) cpSync(path.join(HERE, d), path.join(app, d), { recursive: true });
mkdirSync(path.join(app, "assets"), { recursive: true });
let loading = readFileSync(path.join(HERE, "assets", "loading.html"), "utf8");
if (spec.loading) {
  for (const [from, to] of spec.loading.texts) {
    if (!loading.includes(from)) throw new Error(`شاشة البدء تغيّرت: ${from}`);
    loading = loading.replaceAll(from, to);
  }
  loading = loading.replace(/<svg[\s\S]*?<\/svg>/, readFileSync(path.join(ROOT, spec.loading.mark), "utf8").trim());
}
writeFileSync(path.join(app, "assets", "loading.html"), loading);
for (const [f, from, to] of [["AndroidManifest.xml", "__ID__", spec.id], ["res/values/values.xml", "__NAME__", config.name]]) writeFileSync(path.join(app, f), readFileSync(path.join(HERE, f), "utf8").replaceAll(`"${from}"`, `"${to}"`).replaceAll(`>${from}<`, `>${to}<`));
mkdirSync(path.join(app, "res", "drawable-nodpi"), { recursive: true });
cpSync(path.join(ROOT, spec.icon), path.join(app, "res", "drawable-nodpi", "mark.png"));

const zip = path.join(app, "assets", "site.zip");
const jar = path.join([process.env.JAVA_HOME, "C:/Program Files/Android/Android Studio/jbr"].find((d) => d && existsSync(path.join(d, "bin"))), "bin", "jar.exe");
const r = spawnSync(jar, ["-cfM", zip, "-C", pack, "."], { stdio: "inherit" });
if (r.status !== 0) throw new Error("jar failed");
const digest = createHash("sha256").update(readFileSync(zip)).digest("hex").slice(0, 16);
writeFileSync(path.join(app, "assets", "engine.json"), JSON.stringify({ site: digest, port: config.port, server: config.server, publicKey: config.publicKey, signer: signerDigest() }));

buildApk({ dir: app, out: path.join(ROOT, "mobile", "dist", `${spec.file}-${VERSION}.apk`), version: VERSION, code: CODE, rClass: "com.kairos.offline", store: ["zip"], libs: path.join(build, "engine") });
