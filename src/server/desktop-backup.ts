// نسخة احتياطية من ملف واحد (فلاشة، هاتف…) واستعادتها، ولو على جهاز جديد. البيانات السابقة تُنقل جانباً ولا تُحذف.
import { existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";

export const restoreFile = () => join(/*turbopackIgnore: true*/ process.env.DESKTOP_DATA_DIR ?? "", "..", "restore.tgz");

/** يفتح ملف الاستعادة في مجلد مؤقت أولاً: لا تُلمس البيانات الحالية إلا بعد التأكد أن الملف نسخة سليمة. */
export async function applyRestore(dir: string, openAt: (dir: string, from?: Blob) => Promise<PGlite>): Promise<void> {
  const file = restoreFile();
  if (!existsSync(file)) return;
  const fresh = `${dir}-restoring`;
  try {
    rmSync(fresh, { recursive: true, force: true });
    const next = await openAt(fresh, new Blob([new Uint8Array(readFileSync(file))]));
    const { rows } = await next.query<{ ok: boolean }>("SELECT EXISTS (SELECT 1 FROM tenants) AS ok");
    if (!rows[0]?.ok) {
      await next.close();
      throw new Error("backup has no store");
    }
    // التفعيل يخص الجهاز لا البيانات: يبقى تفعيل هذا الجهاز كما هو
    await next.query("DELETE FROM platform_settings WHERE key IN ('desktop_license', 'desktop_lan')");
    if (existsSync(dir)) {
      const old = await openAt(dir);
      const { rows: kept } = await old.query<{ key: string; value: unknown }>("SELECT key, value FROM platform_settings WHERE key IN ('desktop_license', 'desktop_lan')");
      // ودخول صاحب المحل أيضاً: نسخة من أيام التجربة لا تعيده إلى حساب بلا كلمة مرور
      const { rows: login } = await old.query<{ email: string; password: string }>(`SELECT u.email, a.password FROM memberships m JOIN auth."user" u ON u.id = m.user_id JOIN auth."account" a ON a."userId" = u.id AND a."providerId" = 'credential' WHERE m.role = 'owner' ORDER BY m.created_at LIMIT 1`);
      await old.close();
      if (login[0]) {
        const owner = `(SELECT user_id FROM memberships WHERE role = 'owner' ORDER BY created_at LIMIT 1)`;
        await next.query(`UPDATE auth."user" SET email = $1 WHERE id = ${owner}`, [login[0].email]);
        await next.query(`UPDATE auth."account" SET password = $1 WHERE "userId" = ${owner} AND "providerId" = 'credential'`, [login[0].password]);
      }
      for (const k of kept) await next.query("INSERT INTO platform_settings (key, value) VALUES ($1, $2::jsonb)", [k.key, JSON.stringify(k.value)]);
    }
    await next.close();
    if (existsSync(dir)) renameSync(dir, `${dir}-before-restore-${Date.now()}`);
    renameSync(fresh, dir);
  } catch (error) {
    console.error("restore failed; keeping current data", error);
    rmSync(fresh, { recursive: true, force: true });
  } finally {
    rmSync(file, { force: true });
  }
}
