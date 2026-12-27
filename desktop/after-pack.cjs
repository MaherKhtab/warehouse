// ينسخ الموقع إلى التطبيق كما هو. قواعد electron-builder تُسقط ملفات يحتاجها Next (مثل [turbopack]_runtime.js).
const fs = require("node:fs");
const path = require("node:path");

const count = (dir) => fs.readdirSync(dir, { recursive: true }).length;

exports.default = async ({ appOutDir }) => {
  const from = path.join(__dirname, "app", "site");
  const to = path.join(appOutDir, "resources", "site");
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
  if (count(from) !== count(to)) throw new Error("the packaged site is incomplete");
};
