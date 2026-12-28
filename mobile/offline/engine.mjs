// محرك Node لأندرويد (arm64) من حزم Termux المثبتة بصماتها في packages.json. ضع الملفات في packages/<الاسم>.deb.
// أندرويد لا يستخرج من التطبيق إلا ملفات اسمها lib*.so: تُعاد تسمية المكتبات، وتُعدَّل المراجع إليها داخل الملفات.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const { from, packages } = JSON.parse(readFileSync(path.join(HERE, "packages.json"), "utf8"));
const USR = "data/data/com.termux/files/usr";
/** [الحزمة، الملف داخلها، الاسم في التطبيق] */
const FILES = [
  ["nodejs-lts", "bin/node", "libnode.so"],
  ["libc++", "lib/libc++_shared.so", "libc++_shared.so"],
  ["openssl", "lib/libcrypto.so.4", "libcrypto4.so"],
  ["openssl", "lib/libssl.so.4", "libssl4.so"],
  ["c-ares", "lib/libcares.so", "libcares.so"],
  ["libicu", "lib/libicudata.so.79.1", "libicudata79.so"],
  ["libicu", "lib/libicui18n.so.79.1", "libicui18n79.so"],
  ["libicu", "lib/libicuuc.so.79.1", "libicuuc79.so"],
  ["libsqlite", "lib/libsqlite3.so.3.55.0", "libsqlite3.so"],
];
/** المرجع القديم ← الجديد (ليس أطول منه). libz في كل أندرويد. */
const NAMES = { "libz.so.1": "libz.so", "libcrypto.so.4": "libcrypto4.so", "libssl.so.4": "libssl4.so", "libicudata.so.79": "libicudata79.so", "libicui18n.so.79": "libicui18n79.so", "libicuuc.so.79": "libicuuc79.so" };
const SYSTEM = new Set(["libc.so", "libm.so", "libdl.so", "libz.so"]);

/** يقرأ جدول الربط الديناميكي لملف ELF64: موضع نصوصه وما يحتاجه من مكتبات. */
function dynamic(elf) {
  const n = (at) => Number(elf.readBigUInt64LE(at));
  const heads = Array.from({ length: elf.readUInt16LE(56) }, (_, i) => n(32) + i * elf.readUInt16LE(54)).map((p) => ({ type: elf.readUInt32LE(p), offset: n(p + 8), vaddr: n(p + 16), size: n(p + 32) }));
  const seg = heads.find((h) => h.type === 2);
  const tags = [];
  for (let p = seg.offset; p < seg.offset + seg.size && n(p) !== 0; p += 16) tags.push([n(p), n(p + 8)]);
  const vaddr = tags.find(([t]) => t === 5)[1];
  const load = heads.find((h) => h.type === 1 && vaddr >= h.vaddr && vaddr < h.vaddr + h.size);
  const strings = vaddr - load.vaddr + load.offset;
  const text = (at) => elf.toString("latin1", strings + at, elf.indexOf(0, strings + at));
  return { strings, length: tags.find(([t]) => t === 10)[1], needed: () => tags.filter(([t]) => t === 1).map(([, v]) => text(v)) };
}

function rename(elf) {
  const { strings, length } = dynamic(elf);
  for (const [old, now] of Object.entries(NAMES)) {
    const find = Buffer.from(`\0${old}\0`, "latin1");
    for (let at = elf.indexOf(find, strings); at >= 0 && at < strings + length; at = elf.indexOf(find, at + 1)) {
      elf.fill(0, at + 1, at + 1 + old.length);
      elf.write(now, at + 1, "latin1");
    }
  }
  return elf;
}

/** يكتب lib/arm64-v8a/*.so في out، ويعيد شهادات الجذر. */
export function buildEngine(out) {
  const work = path.join(HERE, "build", "packages");
  rmSync(work, { recursive: true, force: true });
  for (const [name, p] of Object.entries(packages)) {
    const deb = path.join(HERE, "packages", `${name}.deb`);
    if (!existsSync(deb)) throw new Error(`نزّل ${from}${p.file} إلى ${deb}`);
    const bytes = readFileSync(deb);
    if (createHash("sha256").update(bytes).digest("hex") !== p.sha256) throw new Error(`بصمة ${name} لا تطابق`);
    // ‎.deb أرشيف ar: ترويسة 60 بايت لكل ملف
    let data = null;
    for (let at = 8; at < bytes.length; ) {
      const size = Number(bytes.toString("latin1", at + 48, at + 58));
      if (bytes.toString("latin1", at, at + 16).startsWith("data.tar.xz")) data = bytes.subarray(at + 60, at + 60 + size);
      at += 60 + size + (size % 2);
    }
    const dir = path.join(work, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "data.tar.xz"), data);
    const want = name === "ca-certificates" ? [`${USR}/etc/tls/cert.pem`] : FILES.filter(([pkg]) => pkg === name).map(([, f]) => `${USR}/${f}`);
    // bash من Git يحمل xz وtar معاً
    const r = spawnSync("bash", ["-c", `tar -xJf data.tar.xz ${want.map((f) => `'./${f}'`).join(" ")}`], { cwd: dir, stdio: "inherit" });
    if (r.status !== 0) throw new Error(`تعذر فك ${name}`);
  }
  const libs = path.join(out, "lib", "arm64-v8a");
  mkdirSync(libs, { recursive: true });
  const ours = new Set(FILES.map(([, , name]) => name));
  for (const [pkg, file, name] of FILES) {
    const elf = rename(readFileSync(path.join(work, pkg, USR, file)));
    const missing = dynamic(elf).needed().filter((l) => !ours.has(l) && !SYSTEM.has(l));
    if (missing.length) throw new Error(`${name} يحتاج ${missing.join(", ")}`);
    writeFileSync(path.join(libs, name), elf);
  }
  return readFileSync(path.join(work, "ca-certificates", USR, "etc/tls/cert.pem"));
}
