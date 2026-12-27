// بصمة ملفات البرنامج التنفيذية. تُحسب عند البناء وتُحفظ داخل asar المحمي، ويقارنها main.cjs عند كل تشغيل:
// تعديل ملف (لتجاوز التفعيل مثلاً) يمنع التشغيل. ما يكتبه الخادم وقت التشغيل ليس كوداً فلا يدخل فيها.
const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const CODE = /\.(js|cjs|mjs|node|wasm|sql)$/;

exports.siteDigest = async (root) => {
  const files = (await fs.readdir(root, { recursive: true, withFileTypes: true }))
    .filter((e) => e.isFile() && CODE.test(e.name))
    .map((e) => path.relative(root, path.join(e.parentPath, e.name)).replaceAll("\\", "/"))
    .sort();
  const hash = createHash("sha256");
  // دفعات: قراءة متوازية وترتيب ثابت
  for (let i = 0; i < files.length; i += 64) {
    const batch = files.slice(i, i + 64);
    const parts = await Promise.all(batch.map((f) => fs.readFile(path.join(root, f))));
    parts.forEach((bytes, k) => hash.update(`${batch[k]}\0${bytes.length}\0`).update(bytes));
  }
  return hash.digest("hex");
};
