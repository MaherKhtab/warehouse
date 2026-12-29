// أعلى وقت شوهد على هذا الجهاز، محفوظ خارج مجلد البيانات أيضاً: من يعيد نسخة قديمة من المجلد ويُرجع ساعته لا يكسب مدة.
// (الخادم وحده يعرف الوقت الحقيقي؛ وهذا أقصى ما يمكن بلا إنترنت.)
import { createHmac } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const file = () => process.env.DESKTOP_CLOCK_FILE ?? "";
const mac = (n: string) => createHmac("sha256", `kairos-clock:${process.env.DESKTOP_DEVICE_ID ?? ""}`).update(n).digest("base64url");

/** 0 حين لا ملف، أو كُتب بيد أحد، أو نُقل من جهاز آخر. */
export function readClockMark(): number {
  if (!file()) return 0;
  try {
    const [n = "", sign] = readFileSync(/*turbopackIgnore: true*/ file(), "utf8").trim().split(".");
    return /^\d{12,16}$/.test(n) && sign === mac(n) ? Number(n) : 0;
  } catch {
    return 0;
  }
}

/** يفشل بصمت: السجل داخل قاعدة البيانات يبقى المرجع الأول. */
export function writeClockMark(at: number): void {
  if (!file()) return;
  try {
    const n = String(Math.round(at));
    mkdirSync(/*turbopackIgnore: true*/ dirname(file()), { recursive: true });
    writeFileSync(/*turbopackIgnore: true*/ `${file()}.new`, `${n}.${mac(n)}`);
    renameSync(/*turbopackIgnore: true*/ `${file()}.new`, file());
  } catch (error) {
    console.error("clock mark", error);
  }
}
