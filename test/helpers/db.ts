// قاعدة بيانات اختبار: PostgreSQL حقيقي (PGlite/WASM) داخل العملية.
// الترحيلات تُطبَّق بدور المالك، ثم كل معاملات الخدمات تعمل بدور warehouse_app
// حتى تُختبر RLS والصلاحيات كما في الإنتاج — لا تجاوز عبر Superuser.
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { runMigrations } from "../../db/migrate";
import {
  createPgliteDatabase,
  createPgliteHub,
  pgliteMigrationExecutor,
  type PgliteHub,
} from "../../src/core/db/pglite-adapter";
import type { Database } from "../../src/core/db/types";

export interface TestDb {
  /** قاعدة بدور التطبيق (خاضعة لـ RLS والصلاحيات). */
  app: Database;
  /** قاعدة بدور المالك/Superuser — لتهيئة بيانات الاختبار والتحقق من الحمايات على مستوى الـ triggers. */
  owner: Database;
  hub: PgliteHub;
  pg: PGlite;
  close(): Promise<void>;
}

export async function createTestDb(): Promise<TestDb> {
  const pg = new PGlite();
  await runMigrations(pgliteMigrationExecutor(pg));
  const hub = createPgliteHub(pg);
  return {
    app: createPgliteDatabase(hub, "warehouse_app"),
    owner: createPgliteDatabase(hub, null),
    hub,
    pg,
    close: () => pg.close(),
  };
}

/** مستخدم في auth."user" مباشرة (بدور المالك) — بديل سريع عن التسجيل عبر Better Auth. */
export async function createTestUser(db: TestDb, label = "user"): Promise<{ id: string; email: string; name: string }> {
  const id = randomUUID().replace(/-/g, "");
  const email = `${label}-${id.slice(0, 8)}@example.test`;
  await db.owner.transaction((tx) =>
    tx.query(
      `INSERT INTO auth."user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, false, now(), now())`,
      [id, label, email],
    ),
  );
  return { id, email, name: label };
}

/** تغيير خطة المتجر كما تفعل الإدارة/الفوترة (مالك الجداول) — التطبيق نفسه لا يملك ذلك. */
export async function setPlan(db: TestDb, tenantId: string, plan: "trial" | "pro"): Promise<void> {
  await db.owner.transaction((tx) => tx.query("UPDATE tenants SET plan = $1 WHERE id = $2", [plan, tenantId]));
}
