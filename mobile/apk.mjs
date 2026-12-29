// أدوات SDK مباشرة (بلا Gradle ولا تنزيل): من مجلد فيه AndroidManifest.xml وres وassets وsrc إلى APK موقّع.
// مفتاح التوقيع mobile/keys يُنشأ أول مرة ولا يُرفع إلى git. احفظ نسخة منه: بلا هذا المفتاح لا يُحدَّث التطبيق المثبت على الهواتف.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, globSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SDK = process.env.ANDROID_HOME ?? path.join(process.env.LOCALAPPDATA ?? "", "Android", "Sdk");
const newest = (dir) => path.join(dir, readdirSync(dir).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1));

/** بصمة شهادة التوقيع (SHA-256)، ليتأكد التطبيق أن من وقّعه هو كايروس. */
export function signerDigest() {
  const JAVA = [process.env.JAVA_HOME, "C:/Program Files/Android/Android Studio/jbr"].find((d) => d && existsSync(path.join(d, "bin")));
  const keys = path.join(HERE, "keys");
  if (!JAVA || !existsSync(path.join(keys, "kairos.jks"))) throw new Error("مفتاح التوقيع mobile/keys غير موجود. استعد نسخته قبل البناء.");
  const r = spawnSync(path.join(JAVA, "bin", "keytool.exe"), ["-exportcert", "-keystore", path.join(keys, "kairos.jks"), "-storepass:file", path.join(keys, "password.txt"), "-alias", "kairos"]);
  if (r.status !== 0) throw new Error("keytool failed");
  return createHash("sha256").update(r.stdout).digest("hex");
}

/**
 * @param {{ dir: string, out: string, version: string, code: number, rClass?: string, store?: string[], libs?: string }} app
 * dir مجلد التطبيق؛ out ملف الناتج؛ code يزيد واحداً مع كل إصدار وإلا رفض أندرويد التحديث؛
 * store امتدادات لا تُضغط ثانية؛ libs مجلد فيه lib/<abi>/*.so
 */
export function buildApk({ dir, out, version, code, rClass, store = [], libs }) {
  const TOOLS = newest(path.join(SDK, "build-tools"));
  const PLATFORM = path.join(newest(path.join(SDK, "platforms")), "android.jar");
  const JAVA = [process.env.JAVA_HOME, "C:/Program Files/Android/Android Studio/jbr"].find((d) => d && existsSync(path.join(d, "bin")));
  if (!JAVA) throw new Error("JAVA_HOME غير مضبوط ولا Android Studio مثبت");
  const java = (tool) => path.join(JAVA, "bin", `${tool}.exe`);
  const run = (file, args) => {
    const r = spawnSync(file, args, { cwd: dir, stdio: "inherit", env: { ...process.env, JAVA_HOME: JAVA } });
    if (r.status !== 0) throw new Error(`${path.basename(file)} failed ${r.error ?? ""}`);
  };
  for (const d of ["gen", "classes", "dex"]) mkdirSync(path.join(dir, "build", d), { recursive: true });
  mkdirSync(path.dirname(out), { recursive: true });

  run(path.join(TOOLS, "aapt2.exe"), ["compile", "--dir", "res", "-o", "build/res.zip"]);
  run(path.join(TOOLS, "aapt2.exe"), ["link", "build/res.zip", "-I", PLATFORM, "--manifest", "AndroidManifest.xml", "-A", "assets", "--java", "build/gen", ...(rClass ? ["--custom-package", rClass] : []),
    ...store.flatMap((s) => ["-0", s]), "--min-sdk-version", "26", "--target-sdk-version", "34", "--version-code", String(code), "--version-name", version, "-o", "build/app.apk"]);
  run(java("javac"), ["-encoding", "UTF-8", "--release", "11", "-Xlint:all,-options,-classfile", "-classpath", PLATFORM, "-d", "build/classes", ...globSync("{src,build/gen}/**/*.java", { cwd: dir })]);
  run(java("java"), ["-cp", path.join(TOOLS, "lib", "d8.jar"), "com.android.tools.r8.D8", "--release", "--min-api", "26", "--lib", PLATFORM, "--output", "build/dex", ...globSync("build/classes/**/*.class", { cwd: dir })]);
  run(java("jar"), ["-uf0M", "build/app.apk", "-C", "build/dex", "classes.dex"]);
  if (libs) run(java("jar"), ["-ufM", "build/app.apk", "-C", libs, "lib"]);
  run(path.join(TOOLS, "zipalign.exe"), ["-f", "-p", "4", "build/app.apk", "build/aligned.apk"]);

  const keys = path.join(HERE, "keys");
  const keystore = path.join(keys, "kairos.jks");
  const secret = path.join(keys, "password.txt");
  if (!existsSync(keystore)) {
    mkdirSync(keys, { recursive: true });
    writeFileSync(secret, randomBytes(24).toString("base64url"));
    run(java("keytool"), ["-genkeypair", "-keystore", keystore, "-storepass:file", secret, "-alias", "kairos", "-keyalg", "RSA", "-keysize", "3072", "-validity", "20000", "-dname", "CN=Kairos"]);
  }
  run(java("java"), ["-jar", path.join(TOOLS, "lib", "apksigner.jar"), "sign", "--ks", keystore, "--ks-pass", `file:${secret}`, "--out", out, "build/aligned.apk"]);
  run(java("java"), ["-jar", path.join(TOOLS, "lib", "apksigner.jar"), "verify", "--verbose", out]);
  console.log(`${out} (${Math.round(readFileSync(out).length / 1024)} KB)`);
}
