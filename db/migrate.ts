// مشغّل الترحيلات: يطبّق ملفات db/migrations/NNNN_name.sql بالترتيب، كل ملف في معاملة،
// ويسجلها في app.schema_migrations. يعمل مع node-postgres وPGlite عبر واجهة exec بسيطة.
//
// الاستخدام: MIGRATION_DATABASE_URL=postgres://owner@host/db node db/migrate.ts
// (يُشغَّل بدور المالك، وليس بدور التطبيق warehouse_app).
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export interface MigrationExecutor {
  /** ينفّذ نص SQL متعدد الجمل بدون معاملات (simple query protocol). */
  exec(sql: string): Promise<void>;
  /** يعيد أسماء الترحيلات المطبّقة. */
  appliedNames(): Promise<string[]>;
}

export interface MigrationFile {
  name: string;
  sql: string;
}

const NAME_RE = /^\d{4}_[a-z0-9_]+\.sql$/;

export const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "migrations");

export const BOOTSTRAP_SQL = `
  CREATE SCHEMA IF NOT EXISTS app;
  CREATE TABLE IF NOT EXISTS app.schema_migrations (
    name       text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  );`;

export function loadMigrations(dir: string = MIGRATIONS_DIR): MigrationFile[] {
  // turbopackIgnore: المسار يُمرَّر وقت التشغيل؛ لا داعي لتتبّع المشروع كله في الحزمة.
  return readdirSync(/*turbopackIgnore: true*/ dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => {
      if (!NAME_RE.test(name)) throw new Error(`invalid migration file name: ${name}`);
      return { name, sql: readFileSync(/*turbopackIgnore: true*/ join(dir, name), "utf8") };
    });
}

export async function runMigrations(
  executor: MigrationExecutor,
  files: MigrationFile[] = loadMigrations(),
): Promise<string[]> {
  await executor.exec(BOOTSTRAP_SQL);
  const applied = new Set(await executor.appliedNames());
  const ran: string[] = [];
  for (const file of files) {
    if (applied.has(file.name)) continue;
    // الاسم مطابق لـ NAME_RE، فإدراجه نصياً آمن.
    try {
      await executor.exec(
        `BEGIN;\n${file.sql}\n;INSERT INTO app.schema_migrations (name) VALUES ('${file.name}');\nCOMMIT;`,
      );
    } catch (error) {
      await executor.exec("ROLLBACK").catch(() => undefined);
      throw new Error(`migration ${file.name} failed: ${(error as Error).message}`, { cause: error });
    }
    ran.push(file.name);
  }
  return ran;
}

async function main(): Promise<void> {
  const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("MIGRATION_DATABASE_URL is not set");
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const ran = await runMigrations({
      exec: async (sql) => {
        await client.query(sql);
      },
      appliedNames: async () =>
        (await client.query<{ name: string }>("SELECT name FROM app.schema_migrations")).rows.map((r) => r.name),
    });
    console.log(ran.length ? `applied: ${ran.join(", ")}` : "database is up to date");
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
