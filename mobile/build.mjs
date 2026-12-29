// يبني تطبيق أندرويد المرتبط بحاسوب المحل:  node mobile/build.mjs  ← mobile/dist/Kairos-1.0.0.apk
// (التطبيق الذي يعمل وحده بلا حاسوب: mobile/offline/build.mjs)
import { rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildApk } from "./apk.mjs";

const VERSION = "1.0.0";
const CODE = 1; // يزيد واحداً مع كل إصدار، وإلا رفض أندرويد التحديث
const dir = path.dirname(fileURLToPath(import.meta.url));
rmSync(path.join(dir, "build"), { recursive: true, force: true });
buildApk({ dir, out: path.join(dir, "dist", `Kairos-${VERSION}.apk`), version: VERSION, code: CODE });
