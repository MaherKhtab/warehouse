// نسخة «مركز الهادي» الاحتياطية المشفّرة: AES-256-GCM بمفتاح من كلمة مرور صاحب المركز (scrypt).
// الملف: ترويسة ظاهرة (صيغته واسم المركز)، ثم ملح وعدّاد وبصمة، ثم البيانات. تغيير حرف واحد يُسقط النسخة كلها.
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from "node:crypto";
import { ALHADI_NAME } from "@/core/alhadi";

const HEADER = Buffer.from(`ALHADI-BACKUP-1\n${ALHADI_NAME}\n`, "utf8");
export const BACKUP_PASSWORD_MIN = 6;

const keyOf = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password.normalize("NFC"), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? reject(e) : resolve(k))));

export async function sealBackup(plain: Uint8Array, password: string): Promise<Buffer> {
  const [salt, iv] = [randomBytes(16), randomBytes(12)];
  const cipher = createCipheriv("aes-256-gcm", await keyOf(password, salt), iv).setAAD(HEADER);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([HEADER, salt, iv, cipher.getAuthTag(), body]);
}

export const isSealed = (file: Uint8Array): boolean => file.length > HEADER.length + 44 && HEADER.equals(file.subarray(0, HEADER.length));

/** null = كلمة المرور خاطئة، أو تغيّر الملف. */
export async function openBackup(file: Buffer, password: string): Promise<Buffer | null> {
  if (!isSealed(file)) return null;
  const at = HEADER.length;
  const decipher = createDecipheriv("aes-256-gcm", await keyOf(password, file.subarray(at, at + 16)), file.subarray(at + 16, at + 28))
    .setAAD(HEADER)
    .setAuthTag(file.subarray(at + 28, at + 44));
  try {
    return Buffer.concat([decipher.update(file.subarray(at + 44)), decipher.final()]);
  } catch {
    return null;
  }
}

// كلمة المرور لا تدخل عنوان التنزيل: تُودَع هنا دقائق، والعنوان يحمل رمزاً عشوائياً ينتهي.
const TICKET_MS = 15 * 60_000;
const store = globalThis as typeof globalThis & { __backupTickets?: Map<string, { password: string; until: number }> };
const tickets = () => (store.__backupTickets ??= new Map());

export function backupTicket(password: string, now = Date.now()): string {
  for (const [k, t] of tickets()) if (t.until <= now) tickets().delete(k);
  const id = randomBytes(24).toString("base64url");
  tickets().set(id, { password, until: now + TICKET_MS });
  return id;
}

/** يبقى الرمز حتى موعده: التطبيق يطلب العنوان مرتين (اسم الملف، ثم المحتوى بعد اختيار مكانه). */
export function ticketPassword(id: string, now = Date.now()): string | null {
  const t = tickets().get(id);
  return t && t.until > now ? t.password : null;
}
