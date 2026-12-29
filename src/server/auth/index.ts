// مثيل Better Auth للخادم (singleton). القاعدة من getRuntime: نفس PostgreSQL، دور warehouse_auth.
import { SITE_URL } from "../site-url";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { getRuntime, type AuthDatabaseConfig } from "../db";
import { baseAuthOptions } from "./options";

function buildAuth(database: AuthDatabaseConfig) {
  return betterAuth({
    ...baseAuthOptions,
    // الحسابات ينشئها مالك المنصة وحده (core/services/accounts.ts): مسار التسجيل العام في Better Auth مرفوض
    emailAndPassword: { ...baseAuthOptions.emailAndPassword, disableSignUp: true },
    database,
    // في الإنتاج يرفض Better Auth العمل بدون سر حقيقي (انظر .env.example).
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: SITE_URL,
    trustedOrigins: process.env.BETTER_AUTH_TRUSTED_ORIGINS?.split(",").map((o) => o.trim()).filter(Boolean),
    // يضبط كوكي الجلسة عند استدعاء auth.api من Server Actions (يجب أن يكون آخر plugin).
    plugins: [nextCookies()],
  });
}

export type Auth = ReturnType<typeof buildAuth>;

const globalStore = globalThis as typeof globalThis & { __warehouseAuth?: Promise<Auth> };

export function getAuth(): Promise<Auth> {
  globalStore.__warehouseAuth ??= getRuntime()
    .then((runtime) => buildAuth(runtime.auth))
    .catch((error: unknown) => {
      globalStore.__warehouseAuth = undefined;
      throw error;
    });
  return globalStore.__warehouseAuth;
}
