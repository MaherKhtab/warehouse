// تكامل Better Auth مع قاعدة المشروع (دور warehouse_auth، مخطط auth) بنفس خيارات التطبيق.
import { betterAuth } from "better-auth";
import { isAPIError } from "better-auth/api";
import { getMigrations } from "better-auth/db/migration";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { enterStore, listUserStores } from "../src/core/services/memberships";
import { createTenant } from "../src/core/services/tenants";
import { baseAuthOptions, pgliteAuthDatabase } from "../src/server/auth/options";
import { createTestDb, type TestDb } from "./helpers/db";

let db: TestDb;
let auth: ReturnType<typeof makeAuth>;

function makeAuth(test: TestDb) {
  return betterAuth({
    ...baseAuthOptions,
    secret: "test-secret-0123456789-abcdefghijklmnop",
    baseURL: "http://localhost:3000",
    database: pgliteAuthDatabase(test.hub),
  });
}

/** يحوّل set-cookie إلى ترويسة cookie لطلب لاحق. */
function cookieFrom(headers: Headers): Headers {
  const cookies = headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  return new Headers({ cookie: cookies });
}

beforeAll(async () => {
  db = await createTestDb();
  auth = makeAuth(db);
});
afterAll(async () => {
  await db.close();
});

describe("Better Auth on the project database", () => {
  it("migration 0007 matches the library schema exactly (no drift)", async () => {
    const { toBeCreated, toBeAdded } = await getMigrations({
      ...baseAuthOptions,
      secret: "x".repeat(32),
      database: pgliteAuthDatabase(db.hub, null),
    });
    expect(toBeCreated.map((t) => t.table)).toEqual([]);
    expect(toBeAdded.map((t) => t.table)).toEqual([]);
  });

  it("signs up, signs in, and resolves the session from the cookie", async () => {
    const signUp = await auth.api.signUpEmail({
      body: { name: "سارة", email: "sara@example.test", password: "correct-horse-1" },
    });
    expect(signUp.user.email).toBe("sara@example.test");

    await expect(
      auth.api.signInEmail({ body: { email: "sara@example.test", password: "wrong-password" } }),
    ).rejects.toSatisfy((e: unknown) => isAPIError(e) && e.body?.code === "INVALID_EMAIL_OR_PASSWORD");

    const { headers } = await auth.api.signInEmail({
      body: { email: "sara@example.test", password: "correct-horse-1" },
      returnHeaders: true,
    });
    const session = await auth.api.getSession({ headers: cookieFrom(headers) });
    expect(session?.user.email).toBe("sara@example.test");
    expect(session?.session.activeTenantId ?? null).toBeNull();

    // رمز مزوّر = لا جلسة
    expect(await auth.api.getSession({ headers: new Headers({ cookie: "warehouse.session_token=forged.value" }) })).toBeNull();
  });

  it("active store is set server-side after membership check; the client cannot set it", async () => {
    const { headers, response } = await auth.api.signInEmail({
      body: { email: "sara@example.test", password: "correct-horse-1" },
      returnHeaders: true,
    });
    const cookie = cookieFrom(headers);
    const userId = response.user.id;

    const tenant = await createTenant(db.app, { slug: "sara-store", name: "متجر سارة", sectors: ["homeware"], ownerUserId: userId });
    expect((await listUserStores(db.app, userId)).map((m) => m.role)).toEqual(["owner"]);

    // العميل يحاول ضبط المتجر عبر نقطة تحديث الجلسة: الحقل input:false فلا يُقبل
    await auth.api.updateSession({ body: { activeTenantId: tenant.id } as never, headers: cookie }).catch(() => undefined);
    expect((await auth.api.getSession({ headers: cookie }))?.session.activeTenantId ?? null).toBeNull();

    // الخادم: يتحقق من العضوية ثم يحدّث الجلسة
    const membership = await enterStore(db.app, userId, tenant.id);
    expect(membership?.role).toBe("owner");
    const ctx = await auth.$context;
    await ctx.internalAdapter.updateSession(response.token, { activeTenantId: tenant.id });
    expect((await auth.api.getSession({ headers: cookie }))?.session.activeTenantId).toBe(tenant.id);
  });

  it("signing out invalidates the session", async () => {
    const { headers } = await auth.api.signInEmail({
      body: { email: "sara@example.test", password: "correct-horse-1" },
      returnHeaders: true,
    });
    const cookie = cookieFrom(headers);
    await auth.api.signOut({ headers: cookie });
    expect(await auth.api.getSession({ headers: cookie })).toBeNull();
  });
});
