// تهيئة قاعدة سحابية (Neon أو أي PostgreSQL مُدار) مرة واحدة — بديل db/bootstrap.sql + db:migrate.
//
// الاستخدام (من مجلد warehouse):
//   $env:CLOUD_ADMIN_URL="postgresql://neondb_owner:...@ep-xxx.region.aws.neon.tech/neondb?sslmode=require"
//   npm run db:cloud-setup
//
// ما يفعله:
//   1) ينشئ الأدوار (warehouse_owner/app/auth/api) بكلمات مرور عشوائية قوية، أو يجدد كلماتها إن وُجدت.
//   2) يطبّق كل الترحيلات بدور warehouse_owner (غير Superuser، فتبقى RLS مفروضة).
//   3) يتحقق أن اتصال التطبيق يدخل بدوري warehouse_app وwarehouse_auth فعلاً.
//   4) يكتب DATABASE_URL وMIGRATION_DATABASE_URL في .env.cloud.local (مستثنى من git) لنسخها إلى الاستضافة.
//      لإصدار «منزلي»: $env:NEXT_PUBLIC_APP_EDITION="homeware" فتُكتب القيم في .env.cloud.homeware.local.
// كل إصدار في مشروع Neon مستقل: الأدوار على مستوى الخادم، فإعداد قاعدة ثانية على نفس الخادم يجدد كلمات مرور
// أدوار تخدم القاعدة الأولى ويقطعها — لذا يرفض السكربت ذلك ما لم يُضبط CLOUD_ALLOW_ROLE_RESET=1 صراحة.
// استخدم الاتصال المباشر (بدون "-pooler" في اسم المضيف): التطبيق يضبط الدور بمعامل بدء الاتصال.
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
// @ts-expect-error -- node يتطلب الامتداد .ts عند تشغيل الملف مباشرة؛ tsc لا يسمح به دون allowImportingTsExtensions
import { loadMigrations, runMigrations } from "./migrate.ts";

const password = () => randomBytes(24).toString("base64url");

function withCredentials(base: string, user: string, pass: string): string {
  const u = new URL(base);
  u.username = user;
  u.password = pass;
  return u.toString();
}

async function connect(url: string, options?: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: url, ...(options ? { options } : {}) });
  await client.connect();
  return client;
}

async function main(): Promise<void> {
  const adminUrl = process.env.CLOUD_ADMIN_URL;
  if (!adminUrl) throw new Error("CLOUD_ADMIN_URL is not set (the owner connection string from Neon)");
  if (new URL(adminUrl).hostname.includes("-pooler")) {
    throw new Error("Use the direct connection string (host without '-pooler'): the app sets its role at connect time");
  }

  const ownerPass = password();
  const apiPass = password();

  // ── 1) الأدوار ──
  const admin = await connect(adminUrl);
  try {
    const db = (await admin.query<{ db: string }>("SELECT current_database() AS db")).rows[0]!.db;
    const ident = (s: string) => `"${s.replaceAll('"', '""')}"`;
    const lit = (s: string) => `'${s.replaceAll("'", "''")}'`;
    // حماية: أدوار التطبيق تخدم قاعدة أخرى على نفس الخادم؟ تجديد كلماتها سيقطع ذلك الموقع
    const ownerExists = (await admin.query("SELECT 1 FROM pg_roles WHERE rolname = 'warehouse_owner'")).rowCount;
    const others = ownerExists
      ? (
          await admin.query<{ datname: string }>(
            `SELECT d.datname FROM pg_database d
              WHERE d.datname <> current_database() AND NOT d.datistemplate
                AND has_database_privilege('warehouse_owner', d.datname, 'CREATE')`,
          )
        ).rows.map((r) => r.datname)
      : [];
    if (others.length && process.env.CLOUD_ALLOW_ROLE_RESET !== "1") {
      throw new Error(
        `warehouse_owner already serves database(s) ${others.join(", ")} on this server. ` +
          "Use a separate Neon project for each edition (or set CLOUD_ALLOW_ROLE_RESET=1 if you really mean to rotate those passwords).",
      );
    }
    const roles: Array<[string, string]> = [
      ["warehouse_owner", `LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE PASSWORD ${lit(ownerPass)}`],
      ["warehouse_app", "NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE"],
      ["warehouse_auth", "NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE"],
      ["warehouse_api", `LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT PASSWORD ${lit(apiPass)}`],
    ];
    for (const [name, attrs] of roles) {
      const exists = (await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [name])).rowCount;
      await admin.query(`${exists ? "ALTER" : "CREATE"} ROLE ${name} ${attrs}`);
    }
    await admin.query("GRANT warehouse_app TO warehouse_api");
    await admin.query("GRANT warehouse_auth TO warehouse_api");
    await admin.query(`GRANT CONNECT, CREATE ON DATABASE ${ident(db)} TO warehouse_owner`);
    await admin.query(`GRANT CONNECT ON DATABASE ${ident(db)} TO warehouse_api`);
    await admin.query("GRANT CREATE ON SCHEMA public TO warehouse_owner");
    console.log(`roles ready on database "${db}"`);
  } finally {
    await admin.end();
  }

  const ownerUrl = withCredentials(adminUrl, "warehouse_owner", ownerPass);
  const apiUrl = withCredentials(adminUrl, "warehouse_api", apiPass);

  // ── 2) الترحيلات بدور المالك ──
  const owner = await connect(ownerUrl);
  try {
    const ran = await runMigrations(
      {
        exec: async (sql) => {
          await owner.query(sql);
        },
        appliedNames: async () =>
          (await owner.query<{ name: string }>("SELECT name FROM app.schema_migrations")).rows.map((r) => r.name),
      },
      loadMigrations(),
    );
    console.log(ran.length ? `migrations applied: ${ran.length}` : "migrations: already up to date");
  } finally {
    await owner.end();
  }

  // ── 3) التحقق من دخول التطبيق بالدورين (كما يفعل src/server/db.ts) ──
  for (const role of ["warehouse_app", "warehouse_auth"]) {
    const c = await connect(apiUrl, `-c role=${role}`);
    try {
      const who = (await c.query<{ r: string }>("SELECT current_role AS r")).rows[0]!.r;
      if (who !== role) throw new Error(`expected role ${role}, got ${who} — the host ignores startup options`);
    } finally {
      await c.end();
    }
  }
  console.log("app connection verified (warehouse_app + warehouse_auth)");

  // ── 4) القيم لنسخها إلى الاستضافة ──
  const edition = process.env.NEXT_PUBLIC_APP_EDITION?.trim();
  const out = join(process.cwd(), edition && edition !== "warehouse" ? `.env.cloud.${edition}.local` : ".env.cloud.local");
  writeFileSync(
    out,
    [
      "# قيم قاعدة البيانات السحابية — انسخها إلى متغيرات البيئة في الاستضافة. لا ترفع هذا الملف.",
      `DATABASE_URL=${apiUrl}`,
      `MIGRATION_DATABASE_URL=${ownerUrl}`,
      `BETTER_AUTH_SECRET=${randomBytes(32).toString("base64url")}`,
      "",
    ].join("\n"),
    "utf8",
  );
  console.log(`done. values written to ${out}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
