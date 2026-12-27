// يبني تطبيق أندرويد بأدوات SDK مباشرة (بلا Gradle ولا تنزيل):  node mobile/build.mjs  ← mobile/dist/Kairos-1.0.0.apk
// مفتاح التوقيع mobile/keys يُنشأ أول مرة ولا يُرفع إلى git. احفظ نسخة منه: بلا هذا المفتاح لا يُحدَّث التطبيق المثبت على الهواتف.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, globSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "1.0.0";
const CODE = 1; // يزيد واحداً مع كل إصدار، وإلا رفض أندرويد التحديث
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SDK = process.env.ANDROID_HOME ?? path.join(process.env.LOCALAPPDATA ?? "", "Android", "Sdk");
const newest = (dir) => path.join(dir, readdirSync(dir).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1));
const TOOLS = newest(path.join(SDK, "build-tools"));
const PLATFORM = path.join(newest(path.join(SDK, "platforms")), "android.jar");
const JAVA = [process.env.JAVA_HOME, "C:/Program Files/Android/Android Studio/jbr"].find((d) => d && existsSync(path.join(d, "bin")));
if (!JAVA) throw new Error("JAVA_HOME غير مضبوط ولا Android Studio مثبت");
const java = (tool) => path.join(JAVA, "bin", `${tool}.exe`);
const run = (file, args) => {
  const r = spawnSync(file, args, { cwd: HERE, stdio: "inherit", env: { ...process.env, JAVA_HOME: JAVA } });
  if (r.status !== 0) throw new Error(`${path.basename(file)} failed ${r.error ?? ""}`);
};

const out = path.join(HERE, "build");
rmSync(out, { recursive: true, force: true });
for (const d of ["gen", "classes", "dex"]) mkdirSync(path.join(out, d), { recursive: true });
mkdirSync(path.join(HERE, "dist"), { recursive: true });

run(path.join(TOOLS, "aapt2.exe"), ["compile", "--dir", "res", "-o", "build/res.zip"]);
run(path.join(TOOLS, "aapt2.exe"), ["link", "build/res.zip", "-I", PLATFORM, "--manifest", "AndroidManifest.xml", "-A", "assets", "--java", "build/gen",
  "--min-sdk-version", "26", "--target-sdk-version", "34", "--version-code", String(CODE), "--version-name", VERSION, "-o", "build/app.apk"]);
run(java("javac"), ["-encoding", "UTF-8", "--release", "11", "-Xlint:all,-options,-classfile", "-classpath", PLATFORM, "-d", "build/classes", ...globSync("{src,build/gen}/**/*.java", { cwd: HERE })]);
run(java("java"), ["-cp", path.join(TOOLS, "lib", "d8.jar"), "com.android.tools.r8.D8", "--release", "--min-api", "26", "--lib", PLATFORM, "--output", "build/dex", ...globSync("build/classes/**/*.class", { cwd: HERE })]);
run(java("jar"), ["-uf0M", "build/app.apk", "-C", "build/dex", "classes.dex"].filter(Boolean));
run(path.join(TOOLS, "zipalign.exe"), ["-f", "-p", "4", "build/app.apk", "build/aligned.apk"]);

const keys = path.join(HERE, "keys");
const store = path.join(keys, "kairos.jks");
const secret = path.join(keys, "password.txt");
if (!existsSync(store)) {
  mkdirSync(keys, { recursive: true });
  writeFileSync(secret, randomBytes(24).toString("base64url"));
  run(java("keytool"), ["-genkeypair", "-keystore", store, "-storepass:file", secret, "-alias", "kairos", "-keyalg", "RSA", "-keysize", "3072", "-validity", "20000", "-dname", "CN=Kairos"]);
}
const apk = path.join(HERE, "dist", `Kairos-${VERSION}.apk`);
run(java("java"), ["-jar", path.join(TOOLS, "lib", "apksigner.jar"), "sign", "--ks", store, "--ks-pass", `file:${secret}`, "--out", apk, "build/aligned.apk"]);
run(java("java"), ["-jar", path.join(TOOLS, "lib", "apksigner.jar"), "verify", "--verbose", apk]);
console.log(`${apk} (${Math.round(readFileSync(apk).length / 1024)} KB)`);
