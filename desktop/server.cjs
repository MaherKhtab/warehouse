// عملية الخادم داخل تطبيق سطح المكتب: تشغّل بناء Next القائم بذاته، وتغلق قاعدة البيانات بهدوء قبل الخروج.
// (إنهاء العملية فجأة قد يقطع كتابة على القرص.)
const path = require("node:path");

process.parentPort.on("message", async ({ data }) => {
  if (data !== "stop") return;
  try {
    await globalThis.__closeDatabase?.();
  } finally {
    process.exit(0);
  }
});
// بعد وصول ملف استعادة (src/app/api/desktop/restore)
globalThis.__restartApp = () => process.parentPort.postMessage("restart");

require(path.resolve(process.argv[2]));
