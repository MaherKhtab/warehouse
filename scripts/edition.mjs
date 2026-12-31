// تشغيل إصدار بعينه محلياً دون حزمة cross-env: يضبط NEXT_PUBLIC_APP_EDITION ثم يشغّل next.
//   node scripts/edition.mjs homeware dev     → «منزلي» على المنفذ 3300 (قاعدة .data/pglite-homeware)
//   node scripts/edition.mjs homeware build   → يبني في .next-homeware
//   node scripts/edition.mjs homeware start   → يشغّل البناء على 3300
// المستودع يبقى على أوامره المعتادة (npm run dev → 3100)، فيعمل الموقعان معاً بجلسات منفصلة.
import { spawn } from "node:child_process";

const PORTS = { warehouse: "3100", homeware: "3300", accounting: "3500", alhadi: "3700" };
const [edition, command] = process.argv.slice(2);
if (!Object.hasOwn(PORTS, edition) || !["dev", "build", "start"].includes(command)) {
  console.error("usage: node scripts/edition.mjs <warehouse|homeware|accounting|alhadi> <dev|build|start>");
  process.exit(1);
}
const args = command === "build" ? ["next", "build"] : ["next", command, "-p", PORTS[edition]];
const env = { ...process.env, NEXT_PUBLIC_APP_EDITION: edition };
if (command !== "build" && !env.BETTER_AUTH_URL) env.BETTER_AUTH_URL = `http://localhost:${PORTS[edition]}`;
const child = spawn("npx", args, { stdio: "inherit", env, shell: process.platform === "win32" });
child.on("exit", (code) => process.exit(code ?? 0));
