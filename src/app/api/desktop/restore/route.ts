// يستقبل ملف نسخة احتياطية ثم يعيد تشغيل التطبيق، فتُفحص النسخة وتُفتح قبل أي شيء (src/server/desktop-backup.ts).
import { createWriteStream, rmSync, writeFileSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeStream } from "node:stream/web";
import { ALHADI, DESKTOP } from "@/core/edition";
import { getStoreContext } from "@/server/auth/session";
import { isSealed, openBackup } from "@/server/backup-seal";
import { restoreFile } from "@/server/desktop-backup";

export async function POST(request: Request): Promise<Response> {
  const ctx = DESKTOP ? await getStoreContext() : null;
  if (ctx?.role !== "owner") return new Response(null, { status: 404 });
  const restart = (globalThis as { __restartApp?: () => void }).__restartApp;
  if (!request.body || !restart) return Response.json({ message: "لم يصل الملف" }, { status: 400 });
  if (ALHADI) {
    // ملف مركز الهادي مشفّر: يُفتح هنا بكلمة مروره (في ترويسة الطلب، base64)، ولا يُكتب شيء إن لم تصح
    const file = Buffer.from(await request.arrayBuffer());
    if (!isSealed(file)) return Response.json({ message: "هذا ليس ملف نسخة احتياطية من مركز الهادي" }, { status: 400 });
    const plain = await openBackup(file, Buffer.from(request.headers.get("x-backup-password") ?? "", "base64").toString("utf8"));
    if (!plain) return Response.json({ message: "كلمة المرور غير صحيحة، أو الملف تالف" }, { status: 400 });
    writeFileSync(restoreFile(), plain);
    setTimeout(restart, 500);
    return Response.json({ ok: true });
  }
  let head = Buffer.alloc(0);
  const check = async function* (source: AsyncIterable<Buffer>) {
    for await (const chunk of source) {
      if (head.length < 2) {
        head = Buffer.concat([head, chunk]).subarray(0, 2);
        if (head.length === 2 && !(head[0] === 0x1f && head[1] === 0x8b)) throw new Error("not a backup");
      }
      yield chunk;
    }
  };
  try {
    await pipeline(Readable.fromWeb(request.body as unknown as NodeStream), check, createWriteStream(restoreFile()));
    if (head.length < 2) throw new Error("empty");
  } catch {
    rmSync(restoreFile(), { force: true });
    return Response.json({ message: "هذا ليس ملف نسخة احتياطية من كايروس" }, { status: 400 });
  }
  setTimeout(restart, 500);
  return Response.json({ ok: true });
}
