// ترخيص الأوفلاين الدوري (35 يوماً): الاشتراك في قاعدة البيانات، الشهادة الموقّعة، حارس الجهاز
// (انتهاء المدة، التلاعب بالساعة، الإلغاء) والإيقاف الفوري من لوحة مالك المنصة.
import { IDBFactory } from "fake-indexeddb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DAY_MS, LICENSE_DAYS, encodePayload, verifyLicenseToken, type LicensePayload } from "../src/core/license/certificate";
import { CLOCK_SKEW_MS, evaluateLicense, type StoredLicense } from "../src/core/license/guard";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { getStockOnHand, receiveStock } from "../src/core/services/inventory";
import { adminSubscriptionAction, getLicenseState, issueLicense } from "../src/core/services/license";
import { createLocation } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { adminTrialAction, getTrialState } from "../src/core/services/trial";
import { LicenseController, parseRenewResponse, type RenewResponse } from "../src/lib/license/license-controller";
import { createMemoryLicenseStore, openIndexedDbLicenseStore, type LicenseStore } from "../src/lib/license/license-store";
import { openIndexedDbOutbox } from "../src/lib/offline/outbox-store";
import { deriveSigningKey, signLicense } from "../src/server/license-signer";
import { executeQueuedMovement } from "../src/server/outbox-sync";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";
import { makeEntry } from "./helpers/outbox";

const SECRET = "test-license-secret-0123456789";
const PUBLIC_KEY = deriveSigningKey(SECRET).publicKey;
const sign = (p: LicensePayload) => signLicense(p, SECRET);
const isCode = (code: DomainError["code"]) => (e: unknown) => e instanceof DomainError && e.code === code;

let db: TestDb;
let userId: string;
let tenantId: string;
let mdb: Database;
let shelf: string;
let item: string;

beforeAll(async () => {
  db = await createTestDb();
  userId = (await createTestUser(db, "lic")).id;
  tenantId = (await createTenant(db.app, { slug: "license-store", name: "ترخيص", sectors: ["warehouse"], ownerUserId: userId })).id;
  mdb = memberDatabase(db.app, userId, tenantId);
  shelf = (await createLocation(mdb, tenantId, { code: "S1", name: "رف", kind: "warehouse" })).id;
  const t = await createProductTemplate(mdb, tenantId, { sector: "warehouse", name: "صنف", category: "عام" });
  item = (await createProductVariant(mdb, tenantId, { templateId: t.id, sku: "LIC-1" })).id;
  await receiveStock(mdb, tenantId, { variantId: item, locationId: shelf, quantity: 5 });
});
afterAll(async () => {
  await db.close();
});

/** ساعة جهاز وهمية قابلة للتحريك. */
function fakeClock(start: number) {
  let t = start;
  return { now: () => t, set: (v: number) => (t = v), advance: (ms: number) => (t += ms) };
}

/** «خادم» الاختبار: يصدر الشهادة من قاعدة البيانات الحقيقية بوقت خادم قابل للتحريك. */
function serverFetch(serverNow: () => number): () => Promise<RenewResponse> {
  return async () => {
    const r = await issueLicense(mdb, tenantId, userId, sign, serverNow());
    return r.granted
      ? { kind: "granted", token: r.token, publicKey: PUBLIC_KEY, serverTime: r.payload.issuedAt }
      : { kind: "revoked", reason: r.reason, message: r.message };
  };
}

const offline = async (): Promise<RenewResponse> => {
  throw new TypeError("Failed to fetch");
};

describe("subscription state in the database", () => {
  it("a new store starts as trial with a 35-day license", async () => {
    const st = await getLicenseState(mdb, tenantId);
    expect(st).toMatchObject({ status: "trial", active: true, daysLeft: LICENSE_DAYS });
  });

  it("the app role cannot change its own subscription or license date", async () => {
    await expect(mdb.transaction((tx) => tx.query("UPDATE tenants SET subscription_status = 'active'"))).rejects.toThrow();
    await expect(mdb.transaction((tx) => tx.query("UPDATE tenants SET license_expires_at = now() + interval '5 years'"))).rejects.toThrow();
  });

  it("a trial certificate ends with the trial window, never later", async () => {
    const now = Date.now();
    const r = await issueLicense(mdb, tenantId, userId, sign, now);
    expect(r.granted).toBe(true);
    if (!r.granted) return;
    const trial = await getTrialState(mdb, tenantId);
    expect(r.payload.expiresAt).toBe(trial?.endsAt?.getTime());
    expect(r.payload.expiresAt).toBeLessThan(now + LICENSE_DAYS * DAY_MS);
    expect(await verifyLicenseToken(r.token, PUBLIC_KEY)).toEqual(r.payload);
  });

  it("an active subscriber gets 35 days, or less when the subscription ends sooner", async () => {
    await adminSubscriptionAction(db.owner, tenantId, "renew");
    const now = Date.now();
    const r = await issueLicense(mdb, tenantId, userId, sign, now);
    if (!r.granted) throw new Error("expected a certificate");
    expect(r.payload).toMatchObject({ status: "active", tenantId, userId, issuedAt: now, expiresAt: now + LICENSE_DAYS * DAY_MS });

    await db.owner.transaction((tx) => tx.query("UPDATE tenants SET license_expires_at = now() + interval '3 days' WHERE id = $1", [tenantId]));
    const soon = await issueLicense(mdb, tenantId, userId, sign, Date.now());
    if (!soon.granted) throw new Error("expected a certificate");
    expect(soon.payload.expiresAt).toBeLessThan(Date.now() + 3 * DAY_MS + 1000);
  });

  it("renewing early adds 35 days to the current end, so no paid day is lost", async () => {
    const before = (await getLicenseState(mdb, tenantId))!.expiresAt.getTime();
    await adminSubscriptionAction(db.owner, tenantId, "renew");
    const after = (await getLicenseState(mdb, tenantId))!.expiresAt.getTime();
    expect(after - before).toBe(LICENSE_DAYS * DAY_MS);
  });

  it("an unrenewed license expires on its own: no certificate, store becomes read-only", async () => {
    await db.owner.transaction((tx) => tx.query("UPDATE tenants SET license_expires_at = now() - interval '1 minute' WHERE id = $1", [tenantId]));
    expect(await getLicenseState(mdb, tenantId)).toMatchObject({ status: "expired", active: false, daysLeft: 0 });
    expect(await issueLicense(mdb, tenantId, userId, sign)).toMatchObject({ granted: false, reason: "expired" });
    await expect(receiveStock(mdb, tenantId, { variantId: item, locationId: shelf, quantity: 1 })).rejects.toSatisfy(isCode("SUBSCRIPTION_INACTIVE"));
    expect(await getStockOnHand(mdb, tenantId)).toHaveLength(1); // القراءة تعمل والبيانات محفوظة
    await adminSubscriptionAction(db.owner, tenantId, "renew");
    expect(await getLicenseState(mdb, tenantId)).toMatchObject({ status: "active", active: true, daysLeft: LICENSE_DAYS });
  });

  it("trial actions keep the license at least as long as the trial", async () => {
    await adminTrialAction(db.owner, tenantId, "back_to_trial");
    const lic = (await getLicenseState(mdb, tenantId))!;
    const trial = (await getTrialState(mdb, tenantId))!;
    expect(lic.status).toBe("trial");
    expect(lic.expiresAt.getTime()).toBeGreaterThanOrEqual(trial.endsAt!.getTime());
    await adminSubscriptionAction(db.owner, tenantId, "renew");
  });
});

describe("certificate signature", () => {
  const payload: LicensePayload = { v: 1, tenantId: "t1", userId: "u1", status: "active", issuedAt: 1_000, expiresAt: 1_000 + DAY_MS };

  it("verifies with the public key only, and rejects any edit or a foreign key", async () => {
    const token = sign(payload);
    expect(await verifyLicenseToken(token, PUBLIC_KEY)).toEqual(payload);

    const forged = `${encodePayload({ ...payload, expiresAt: payload.expiresAt + 365 * DAY_MS })}.${token.split(".")[1]}`;
    expect(await verifyLicenseToken(forged, PUBLIC_KEY)).toBeNull();
    expect(await verifyLicenseToken(signLicense(payload, "another-secret-entirely-xyz"), PUBLIC_KEY)).toBeNull();
    expect(await verifyLicenseToken("garbage", PUBLIC_KEY)).toBeNull();
  });

  it("the derived key is stable across restarts (same secret → same public key)", () => {
    expect(deriveSigningKey(SECRET).publicKey).toBe(PUBLIC_KEY);
    expect(deriveSigningKey("another-secret-entirely-xyz").publicKey).not.toBe(PUBLIC_KEY);
  });
});

describe("device license guard", () => {
  const T0 = Date.UTC(2026, 0, 1);

  it("works offline for 35 days, then locks until the next connection", async () => {
    const clock = fakeClock(T0);
    const store = createMemoryLicenseStore();
    const online = new LicenseController({ userId, tenantId }, { store, fetchLicense: serverFetch(clock.now), now: clock.now });
    expect((await online.renew()).verdict).toMatchObject({ ok: true, daysLeft: LICENSE_DAYS });

    const off = new LicenseController({ userId, tenantId }, { store, fetchLicense: offline, now: clock.now });
    clock.advance(34 * DAY_MS);
    expect((await off.check()).verdict).toMatchObject({ ok: true, daysLeft: 1 });
    clock.advance(DAY_MS); // اليوم 35 بالضبط: آخر لحظة مسموحة
    expect((await off.check()).verdict.ok).toBe(true);
    clock.advance(60_000);
    expect((await off.check()).verdict).toEqual({ ok: false, reason: "expired" });
    expect((await off.renew()).verdict).toEqual({ ok: false, reason: "expired" }); // لا شبكة: يبقى مقفلاً

    expect((await online.renew()).verdict).toMatchObject({ ok: true, daysLeft: LICENSE_DAYS }); // عاد الاتصال
  });

  it("detects the device clock being turned back and stays locked until renewed online", async () => {
    const clock = fakeClock(T0);
    const store = createMemoryLicenseStore();
    await new LicenseController({ userId, tenantId }, { store, fetchLicense: serverFetch(clock.now), now: clock.now }).renew();
    const off = new LicenseController({ userId, tenantId }, { store, fetchLicense: offline, now: clock.now });

    clock.advance(20 * DAY_MS);
    expect((await off.check()).verdict.ok).toBe(true);
    clock.advance(-10 * DAY_MS); // إرجاع التاريخ 10 أيام لكسب مدة
    expect((await off.check()).verdict).toMatchObject({ ok: false, reason: "clock_rollback" });

    clock.advance(10 * DAY_MS); // إعادة الساعة لا تكفي: القفل محفوظ
    expect((await off.check()).verdict).toMatchObject({ ok: false, reason: "clock_rollback" });

    const back = new LicenseController({ userId, tenantId }, { store, fetchLicense: serverFetch(clock.now), now: clock.now });
    expect((await back.renew()).verdict.ok).toBe(true);
  });

  it("tolerates small clock adjustments (NTP) without locking", async () => {
    const clock = fakeClock(T0);
    const store = createMemoryLicenseStore();
    const c = new LicenseController({ userId, tenantId }, { store, fetchLicense: serverFetch(clock.now), now: clock.now });
    await c.renew();
    clock.advance(DAY_MS);
    await c.check();
    clock.advance(-(CLOCK_SKEW_MS - 1000));
    expect((await c.check()).verdict.ok).toBe(true);
  });

  it("a clock set back before renewing earns no extra offline time (server time is the reference)", async () => {
    const server = fakeClock(T0);
    const device = fakeClock(T0 - 365 * DAY_MS); // الجهاز متأخر سنة عند التجديد
    const store = createMemoryLicenseStore();
    await new LicenseController({ userId, tenantId }, { store, fetchLicense: serverFetch(server.now), now: device.now }).renew();
    const off = new LicenseController({ userId, tenantId }, { store, fetchLicense: offline, now: device.now });
    device.advance(LICENSE_DAYS * DAY_MS + 60_000);
    expect((await off.check()).verdict).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects a certificate issued to another user, a tampered one, or none at all", async () => {
    const now = T0;
    const base: StoredLicense = { scope: "x", token: null, publicKey: PUBLIC_KEY, offsetMs: 0, lastSeen: 0, renewedAt: null, lock: null };
    const mine = sign({ v: 1, tenantId, userId, status: "active", issuedAt: now, expiresAt: now + DAY_MS });
    const other = sign({ v: 1, tenantId, userId: "someone-else", status: "active", issuedAt: now, expiresAt: now + DAY_MS });
    expect((await evaluateLicense({ ...base, token: mine }, { userId, tenantId }, now)).verdict.ok).toBe(true);
    expect((await evaluateLicense({ ...base, token: other }, { userId, tenantId }, now)).verdict).toEqual({ ok: false, reason: "mismatch" });
    expect((await evaluateLicense({ ...base, token: `${mine}x` }, { userId, tenantId }, now)).verdict).toEqual({ ok: false, reason: "invalid" });
    expect((await evaluateLicense(null, { userId, tenantId }, now)).verdict).toEqual({ ok: false, reason: "missing" });
  });
});

describe("instant suspension from the platform owner's dashboard", () => {
  it("refuses renewal, cancels the device license on first contact, blocks writes, and keeps pending data", async () => {
    const factory = new IDBFactory();
    const store: LicenseStore = await openIndexedDbLicenseStore(factory);
    const outbox = await openIndexedDbOutbox(userId, tenantId, factory);
    const pending = makeEntry(userId, tenantId, { payload: { kind: "receipt", variantId: item, locationId: shelf, quantity: "2" } });
    await outbox.append(pending);

    const clock = fakeClock(Date.now());
    const device = new LicenseController({ userId, tenantId }, { store, fetchLicense: serverFetch(clock.now), now: clock.now });
    expect((await device.renew()).verdict.ok).toBe(true);

    await adminSubscriptionAction(db.owner, tenantId, "suspend"); // زر «إيقاف الاشتراك فوراً»

    expect(await issueLicense(mdb, tenantId, userId, sign)).toMatchObject({ granted: false, reason: "suspended" });
    await expect(receiveStock(mdb, tenantId, { variantId: item, locationId: shelf, quantity: 1 })).rejects.toSatisfy(isCode("SUBSCRIPTION_INACTIVE"));

    // أول اتصال: الخادم يرفض، والترخيص المحلي يُلغى رغم أن مدته لم تنتهِ
    const verdict = (await device.renew()).verdict;
    expect(verdict).toMatchObject({ ok: false, reason: "revoked" });
    expect((await store.get(device.scope))?.token).toBeNull();

    // الحركة المعلّقة: لا تُحذف من IndexedDB، والمزامنة تُبقيها معلّقة (لا رفض نهائي)
    expect((await outbox.list()).map((e) => e.idempotencyKey)).toEqual([pending.idempotencyKey]);
    const sync = await executeQueuedMovement({ db: mdb, tenantId, userId, role: "owner" }, pending);
    expect(sync).toMatchObject({ status: "retry", error: { code: "SUBSCRIPTION_INACTIVE" } });

    // «تجديد 35 يوماً» يعيد كل شيء: الترخيص، ثم مزامنة الحركة المعلّقة نفسها
    await adminSubscriptionAction(db.owner, tenantId, "renew");
    expect((await device.renew()).verdict).toMatchObject({ ok: true, daysLeft: LICENSE_DAYS });
    expect(await executeQueuedMovement({ db: mdb, tenantId, userId, role: "owner" }, pending)).toMatchObject({ status: "synced" });
  });

  it("an unreachable server never cancels the local license (only an explicit refusal does)", async () => {
    const html = new Response("<html>login</html>", { status: 200, headers: { "content-type": "text/html" } });
    expect(await parseRenewResponse(html)).toEqual({ kind: "unavailable" });
    const unauth = Response.json({ status: "unauthenticated" }, { status: 401 });
    expect(await parseRenewResponse(unauth)).toEqual({ kind: "unavailable" });
    const revoked = Response.json({ status: "revoked", reason: "suspended", message: "موقوف" }, { status: 403 });
    expect(await parseRenewResponse(revoked)).toEqual({ kind: "revoked", reason: "suspended", message: "موقوف" });
  });
});
