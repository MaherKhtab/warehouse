// خيارات Better Auth المشتركة بين التطبيق والاختبارات وتوليد ترحيل جداول المصادقة.
// Better Auth مسؤول عن الهوية فقط (مستخدم/جلسة/حساب/تحقق) في مخطط auth المنفصل.
// المتجر النشط يُخزَّن في جلسة الخادم (activeTenantId) ولا يقبله أي إدخال من العميل (input: false).
import type { BetterAuthOptions } from "better-auth";
import { PostgresDialect, type PostgresPool } from "kysely";
import type { PgliteHub } from "@/core/db/pglite-adapter";
import { createPglitePool } from "@/core/db/pglite-adapter";
import { EDITION } from "@/core/edition";
import { AUTH_COOKIE_PREFIX } from "./cookie";

export const AUTH_SCHEMA = "auth";
export const AUTH_DB_ROLE = "warehouse_auth";

export const baseAuthOptions = {
  appName: EDITION.name,
  advanced: { cookiePrefix: AUTH_COOKIE_PREFIX },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    autoSignIn: true,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // أسبوع
    updateAge: 60 * 60 * 24, // تمديد يومي عند الاستخدام
    additionalFields: {
      activeTenantId: { type: "string", required: false, input: false },
    },
  },
} satisfies BetterAuthOptions;

/** قاعدة Better Auth فوق PGlite: كل استعلام بدور warehouse_auth، بلا معاملات متعددة الاستعلامات. */
export function pgliteAuthDatabase(hub: PgliteHub, role: string | null = AUTH_DB_ROLE) {
  const pool = createPglitePool(hub, { role, searchPath: AUTH_SCHEMA });
  return {
    // الواجهة مطابقة لما يستخدمه PostgresDialect فعلاً (connect/query/release/end)؛
    // نوع PostgresPool يتضمن overload للـ cursor غير مستخدم هنا.
    dialect: new PostgresDialect({ pool: pool as unknown as PostgresPool }),
    type: "postgres" as const,
    transaction: false,
    schemaName: AUTH_SCHEMA,
  };
}
