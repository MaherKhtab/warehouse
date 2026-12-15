// اتصالات قاعدة البيانات للخادم فقط — مصدر واحد للتطبيق ولـ Better Auth.
// - DATABASE_URL موجود → PostgreSQL عبر pg بمستخدم دخول عضو في الدورين (NOINHERIT):
//     • pool التطبيق: SET ROLE warehouse_app   (بيانات المتاجر تحت RLS)
//     • pool المصادقة: SET ROLE warehouse_auth (مخطط auth فقط)
// - غير موجود (تطوير) → PGlite محلي دائم في .data/pglite مع تطبيق الترحيلات تلقائياً.
import { EDITION } from "@/core/edition";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { PostgresDialect } from "kysely";
import type { Pool } from "pg";
import { createPgDatabase } from "@/core/db/pg-adapter";
import type { Database } from "@/core/db/types";
import { AUTH_DB_ROLE, AUTH_SCHEMA, pgliteAuthDatabase } from "./auth/options";

const APP_DB_ROLE = "warehouse_app";

export type AuthDatabaseConfig = ReturnType<typeof pgliteAuthDatabase> | {
  dialect: PostgresDialect;
  type: "postgres";
  transaction: boolean;
  schemaName: string;
};

export interface DbRuntime {
  app: Database;
  auth: AuthDatabaseConfig;
  /** اتصال مالك الجداول لعمليات الإدارة (تغيير الخطة). null إن لم يُضبط MIGRATION_DATABASE_URL في الإنتاج. */
  admin: Database | null;
}

// singleton على globalThis حتى لا يُفتح ملف PGlite مرتين مع إعادة التحميل (HMR).
const globalStore = globalThis as typeof globalThis & { __warehouseRuntime?: Promise<DbRuntime> };

/**
 * pool يضبط الدور كمعامل بدء للاتصال (-c role=...) فيسري قبل أي استعلام، دون سباق.
 * يتطلب أن يكون مستخدم الدخول عضواً في الدور (انظر db/bootstrap.sql).
 */
function rolePool(PoolCtor: typeof Pool, url: string, role: string, max: number): Pool {
  return new PoolCtor({ connectionString: url, max, options: `-c role=${role}` });
}

async function createRuntime(): Promise<DbRuntime> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("pg");
    return {
      app: createPgDatabase(rolePool(Pool, url, APP_DB_ROLE, 10)),
      auth: {
        dialect: new PostgresDialect({ pool: rolePool(Pool, url, AUTH_DB_ROLE, 5) }),
        type: "postgres",
        transaction: true,
        schemaName: AUTH_SCHEMA,
      },
      admin: process.env.MIGRATION_DATABASE_URL
        ? createPgDatabase(new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL, max: 2 }))
        : null,
    };
  }
  // الإنتاج يتطلب PostgreSQL، إلا استضافة ذاتية على جهاز واحد بموافقة صريحة (LOCAL_DATABASE=1):
  // PGlite في عملية واحدة على قرص الجهاز — مناسب لتجربة العملاء، لا لعدة خوادم.
  if (process.env.NODE_ENV === "production" && process.env.LOCAL_DATABASE !== "1") {
    throw new Error("DATABASE_URL is required in production (or LOCAL_DATABASE=1 for single-machine self-hosting)");
  }
  const [{ PGlite }, { runMigrations, loadMigrations }, adapter] = await Promise.all([
    import("@electric-sql/pglite"),
    import("../../db/migrate"),
    import("@/core/db/pglite-adapter"),
  ]);
  mkdirSync(/*turbopackIgnore: true*/ join(process.cwd(), ".data"), { recursive: true });
  // مجلد مستقل لكل بيئة (LOCAL_DATABASE_DIR) ولكل إصدار (المستودع / منزلي) حتى لا تختلط البيانات
  const pg = new PGlite(join(process.cwd(), ".data", process.env.LOCAL_DATABASE_DIR || EDITION.localDbDir));
  await runMigrations(adapter.pgliteMigrationExecutor(pg), loadMigrations(join(process.cwd(), "db", "migrations")));
  const hub = adapter.createPgliteHub(pg);
  return {
    app: adapter.createPgliteDatabase(hub, APP_DB_ROLE),
    auth: pgliteAuthDatabase(hub),
    admin: adapter.createPgliteDatabase(hub, null), // مالك قاعدة PGlite المحلية
  };
}

export function getRuntime(): Promise<DbRuntime> {
  if (typeof window !== "undefined") throw new Error("getRuntime() is server-only");
  globalStore.__warehouseRuntime ??= createRuntime().catch((error: unknown) => {
    globalStore.__warehouseRuntime = undefined; // السماح بإعادة المحاولة
    throw error;
  });
  return globalStore.__warehouseRuntime;
}

/** قاعدة التطبيق غير المربوطة بمستخدم — للخدمات التي تتحقق من الهوية بنفسها (withUser/enterStore). */
export async function getDatabase(): Promise<Database> {
  return (await getRuntime()).app;
}
