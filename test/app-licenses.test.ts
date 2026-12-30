// تطبيقات سطح المكتب: كلمة مرور لجهاز واحد، ثلاثة أيام من أول تفعيل، والقرار على الجهاز بلا إنترنت. وحسابات المواقع من غرفة التحكم وحدها.
import type { NetworkInterfaceInfo } from "node:os";
import { betterAuth } from "better-auth";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APP_CLOCK_SKEW_MS, encodeAppCertificate, FOREVER, evaluateAppLicense, verifyAppCertificate, type AppCertificate, type AppLicenseRecord } from "../src/core/license/app-certificate";
import { DAY_MS, verifyLicenseToken } from "../src/core/license/certificate";
import { createSiteAccount } from "../src/core/services/accounts";
import { activateApp, approveTrial, createAppLicense, listAppLicenses, refreshApp, renewAppLicense, resetAppPassword, runAppLicenseOp, startAppTrial, type AppGrant } from "../src/core/services/app-licenses";
import { listUserStores } from "../src/core/services/memberships";
import { lanUrls } from "../src/server/desktop-lan";
import { whatsappNumber } from "../src/core/phone";
import { suggestPassword } from "../src/core/suggest-password";
import { isOtherShell } from "../src/proxy";
import { baseAuthOptions, pgliteAuthDatabase } from "../src/server/auth/options";
import { deriveSigningKey, signSegment } from "../src/server/license-signer";
import { createTestDb, type TestDb } from "./helpers/db";

const SECRET = "test-secret-0123456789-abcdefghijklmnop";
const PC = "a".repeat(64);
const OTHER = "b".repeat(64);
let db: TestDb;
beforeAll(async () => { db = await createTestDb(); });
afterAll(() => db.close());

const create = (email: string, password: string, days: number | null = 3) =>
  createAppLicense(db.owner, { app: "warehouse", name: "أبو أحمد", storeName: "مستودع النور", email, password, days, whatsapp: null, actor: "owner@k.test" });
const trial = (device: string) => startAppTrial(db.owner, { app: "warehouse", device, deviceName: "PC", name: "ليث", storeName: "محل ليث", whatsapp: "963911111111", version: "1.3.0" });
const activate = (email: string, password: string, device = PC, app: "warehouse" | "accounting" = "warehouse") =>
  activateApp(db.owner, { app, email, password, device, deviceName: "PC" });
const only = async (email: string) => (await listAppLicenses(db.owner)).find((l) => l.email === email)!;
const certOf = (g: AppGrant): AppCertificate => { if (!g.ok) throw new Error(g.reason); return g.cert; };

describe("app licences on the server", () => {
  it("the app role cannot see licences at all", async () => {
    await expect(db.app.transaction((tx) => tx.query("SELECT 1 FROM app_licenses"))).rejects.toThrow(/permission denied/);
  });

  it("the term starts at first activation, and the password works on one device only", async () => {
    await create("one@k.test", "PASS-ONE-1234");
    expect(await only("one@k.test")).toMatchObject({ status: "waiting", expiresAt: null, started: false });
    expect(await activate("one@k.test", "wrong-pass")).toEqual({ ok: false, reason: "credentials" });
    expect(await activate("nobody@k.test", "PASS-ONE-1234")).toEqual({ ok: false, reason: "credentials" });
    expect(await activate("one@k.test", "PASS-ONE-1234", PC, "accounting")).toEqual({ ok: false, reason: "credentials" });

    const first = certOf(await activate("ONE@k.test ", "PASS-ONE-1234"));
    expect(Math.round((first.expiresAt - Date.now()) / 60_000)).toBe(3 * 24 * 60);
    expect(await activate("one@k.test", "PASS-ONE-1234", OTHER)).toEqual({ ok: false, reason: "used" });
    // انقطع الإنترنت قبل وصول الرد: الجهاز نفسه يعيد المحاولة ولا يكسب وقتاً
    expect(certOf(await activate("one@k.test", "PASS-ONE-1234")).expiresAt).toBe(first.expiresAt);
  });

  it("trade templates stay hidden until the owner opens them for that one accounting copy", async () => {
    const make = (email: string) => createAppLicense(db.owner, { app: "accounting", name: "ز", storeName: "م", email, password: "PASS-TPL-1234", days: null, whatsapp: null, actor: "o" });
    await make("tpl@k.test");
    await make("other@k.test");
    const cert = certOf(await activate("tpl@k.test", "PASS-TPL-1234", PC, "accounting"));
    const other = certOf(await activate("other@k.test", "PASS-TPL-1234", OTHER, "accounting"));
    expect([cert.templates, (await only("tpl@k.test")).templates]).toEqual([undefined, false]);
    await runAppLicenseOp(db.owner, cert.license, "templates_on");
    expect(certOf(await refreshApp(db.owner, cert)).templates).toBe(true);
    expect(certOf(await refreshApp(db.owner, other)).templates).toBeUndefined();
    await runAppLicenseOp(db.owner, cert.license, "templates_off");
    expect(certOf(await refreshApp(db.owner, { ...cert, templates: true })).templates).toBeUndefined();
    // تجربة بدأها الزبون وحده: مخفية، وتُفتح وتُغلق مثل غيرها، ولا يفتحها تعديل الشهادة على الجهاز
    const t = certOf(await startAppTrial(db.owner, { app: "accounting", device: "c".repeat(64), deviceName: "P", name: "ل", storeName: "م", whatsapp: "963955555501", version: "9.0.0", platform: "windows", hardware: "d".repeat(64) }));
    expect(t.templates).toBeUndefined();
    await runAppLicenseOp(db.owner, t.license, "templates_on");
    expect(certOf(await refreshApp(db.owner, t)).templates).toBe(true);
    await approveTrial(db.owner, t.license, { email: "later@k.test", password: "PASS-TPL-1234", days: 35 });
    await runAppLicenseOp(db.owner, t.license, "templates_off");
    expect(certOf(await refreshApp(db.owner, { ...t, templates: true })).templates).toBeUndefined();
    // تطبيق المستودع لا قوالب فيه
    await create("wh-tpl@k.test", "PASS-TPL-1234");
    await expect(runAppLicenseOp(db.owner, (await only("wh-tpl@k.test")).id, "templates_on")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("two devices racing for one password: exactly one wins", async () => {
    await create("race@k.test", "PASS-RACE-1234");
    const r = await Promise.all([activate("race@k.test", "PASS-RACE-1234", PC), activate("race@k.test", "PASS-RACE-1234", OTHER)]);
    expect(r.filter((g) => g.ok)).toHaveLength(1);
  });

  it("renew, suspend, resume, new password and delete reach the device", async () => {
    await create("ops@k.test", "PASS-OPS-1234");
    const { id } = await only("ops@k.test");
    const cert = certOf(await activate("ops@k.test", "PASS-OPS-1234"));

    await renewAppLicense(db.owner, id, 35);
    const renewed = certOf(await refreshApp(db.owner, cert));
    expect(renewed).toMatchObject({ plan: "pro", expiresAt: cert.expiresAt + 35 * DAY_MS });

    await runAppLicenseOp(db.owner, id, "suspend");
    expect(await refreshApp(db.owner, cert)).toEqual({ ok: false, reason: "suspended" });
    expect(await activate("ops@k.test", "PASS-OPS-1234")).toEqual({ ok: false, reason: "suspended" });
    await runAppLicenseOp(db.owner, id, "resume");
    expect((await refreshApp(db.owner, cert)).ok).toBe(true);

    await resetAppPassword(db.owner, id, "PASS-NEW-1234");
    expect(await refreshApp(db.owner, cert)).toEqual({ ok: false, reason: "moved" });
    expect(await activate("ops@k.test", "PASS-OPS-1234")).toEqual({ ok: false, reason: "credentials" });
    expect(certOf(await activate("ops@k.test", "PASS-NEW-1234", OTHER)).expiresAt).toBe(renewed.expiresAt);

    await runAppLicenseOp(db.owner, id, "delete");
    expect(await refreshApp(db.owner, cert)).toEqual({ ok: false, reason: "deleted" });
  });
});

describe("the self-started trial", () => {
  const T = "c".repeat(64);
  it("gives seven days once per device, however often the app is reinstalled", async () => {
    const first = certOf(await trial(T));
    expect(first).toMatchObject({ email: "", plan: "trial", store: "محل ليث" });
    expect(Math.round((first.expiresAt - Date.now()) / 60_000)).toBe(7 * 24 * 60);
    await db.owner.transaction((tx) => tx.query("UPDATE app_licenses SET expires_at = now() - interval '1 day' WHERE trial_device = $1", [T]));
    expect(certOf(await trial(T)).expiresAt).toBeLessThan(Date.now());
  });

  it("opens only with the login the owner makes, for the term the owner decides", async () => {
    const cert = certOf(await trial(T));
    const { id } = (await listAppLicenses(db.owner)).find((l) => l.email === null)!;
    await expect(renewAppLicense(db.owner, id, null)).rejects.toThrow(/بالأيام فقط/);
    await approveTrial(db.owner, id, { email: "Laith@k.test", password: "PASS-LAITH-12", days: null });
    // الاتصال وحده لا يفتح النسخة: يبقى موعد التجربة حتى يُدخل البريد وكلمة المرور
    expect(certOf(await refreshApp(db.owner, cert)).expiresAt).toBe(cert.expiresAt);
    expect(await activate("laith@k.test", "PASS-LAITH-12", OTHER)).toEqual({ ok: false, reason: "used" });
    expect(certOf(await activate("laith@k.test", "PASS-LAITH-12", T))).toMatchObject({ plan: "pro", expiresAt: FOREVER });
    expect(await trial(T)).toEqual({ ok: false, reason: "has_login" });

    // من دائمة إلى مدة محددة: تبدأ من اليوم
    await renewAppLicense(db.owner, id, 10);
    const limited = certOf(await refreshApp(db.owner, certOf(await activate("laith@k.test", "PASS-LAITH-12", T))));
    expect(Math.round((limited.expiresAt - Date.now()) / DAY_MS)).toBe(10);
    await expect(renewAppLicense(db.owner, id, 0)).rejects.toThrow(/المدة/);
  });
});

describe("the decision on the device", () => {
  const now = 1_800_000_000_000;
  const cert: AppCertificate = { kind: "app", license: "x", app: "warehouse", device: PC, email: "a@k.test", name: "أحمد", store: "النور", plan: "trial", issuedAt: now, expiresAt: now + 3 * DAY_MS };
  const record = (over: Partial<AppLicenseRecord> = {}, c = cert): AppLicenseRecord => ({
    token: signSegment(encodeAppCertificate(c), SECRET), lastSeen: now, revoked: null, support: null, server: null, ...over,
  });
  const publicKey = deriveSigningKey(SECRET).publicKey;
  const check = async (r: AppLicenseRecord | null, at = now + 1000, expect_ = { app: "warehouse", device: PC }, key = publicKey) => {
    const v = await evaluateAppLicense(r, { ...expect_, publicKey: key }, at);
    return v.ok ? "ok" : v.reason;
  };

  it("runs offline until its date, and refuses everything else", async () => {
    expect(await check(record())).toBe("ok");
    expect(await check(null)).toBe("missing");
    expect(await check(record(), cert.expiresAt)).toBe("expired");
    expect(await check(record({ lastSeen: now + DAY_MS }), now + DAY_MS - APP_CLOCK_SKEW_MS - 1)).toBe("clock");
    expect(await check(record(), now + 1000, { app: "warehouse", device: OTHER })).toBe("device");
    expect(await check(record(), now + 1000, { app: "accounting", device: PC })).toBe("invalid");
    expect(await check(record({ revoked: "أوقفت" }))).toBe("revoked");
    expect(await check(record({ lastSeen: now }, { ...cert, plan: "pro", expiresAt: FOREVER }), now + 3650 * DAY_MS)).toBe("ok");
    // خادم تفعيل مزيّف يوقّع بمفتاحه: التطبيق لا يقبل إلا مفتاح كايروس
    expect(await check(record(), now + 1000, { app: "warehouse", device: PC }, deriveSigningKey("another-server-secret-000000").publicKey)).toBe("invalid");
  });

  it("an edited certificate is refused, and the two certificate kinds never stand in for each other", async () => {
    const good = record();
    const edited = `${encodeAppCertificate({ ...cert, expiresAt: now + 999 * DAY_MS })}.${good.token.split(".")[1]}`;
    expect(await check({ ...good, token: edited })).toBe("invalid");
    expect(await verifyLicenseToken(good.token, publicKey)).toBeNull();
    expect(await verifyAppCertificate(signSegment(Buffer.from(JSON.stringify({ v: 1, tenantId: "t", userId: "u" })).toString("base64url"), SECRET), publicKey)).toBeNull();
  });
});

describe("website accounts come from the control room only", () => {
  const input = { name: "سامر", email: "Samer@k.test", password: "SITE-PASS-1234", storeName: "متجر سامر", section: "accounting" as const, whatsapp: "963900000000", actor: "owner@k.test" };

  it("creates a login that works, with its store and a three-day trial", async () => {
    const r = await createSiteAccount(db.owner, input);
    expect(r).toMatchObject({ created: true, customerNo: expect.any(Number) });
    expect(Math.round((r.trialEndsAt!.getTime() - Date.now()) / 60_000)).toBe(3 * 24 * 60);
    const options = { ...baseAuthOptions, secret: SECRET, baseURL: "http://localhost:3000", database: pgliteAuthDatabase(db.hub) };
    const auth = betterAuth({ ...options, emailAndPassword: { ...baseAuthOptions.emailAndPassword, disableSignUp: true } });
    const session = await auth.api.signInEmail({ body: { email: "samer@k.test", password: input.password } });
    const stores = await listUserStores(db.app, session.user.id);
    expect(stores.map((s) => [s.tenant.name, s.role])).toEqual([["متجر سامر", "owner"]]);
    await expect(auth.api.signUpEmail({ body: { name: "غريب", email: "x@k.test", password: "12345678" } })).rejects.toThrow();
  });

  it("an existing email gets the store and keeps its password; an employee gets no store", async () => {
    expect(await createSiteAccount(db.owner, { ...input, storeName: "فرع ثانٍ", password: "ANOTHER-1234" })).toMatchObject({ created: false });
    expect(await createSiteAccount(db.owner, { ...input, email: "staff@k.test", storeName: null })).toEqual({ created: true, customerNo: null, tenantId: null, trialEndsAt: null });
    await expect(createSiteAccount(db.owner, { ...input, email: "staff@k.test", storeName: null })).rejects.toThrow(/مسبقاً/);
  });
});

it("phone numbers are normalised however people write them", () => {
  for (const raw of ["0911111111", "+963 911 111 111", "00963911111111", "0963-911111111"]) expect(whatsappNumber(raw)).toBe("963911111111");
  expect(whatsappNumber("+49 170 1234567")).toBe("491701234567");
  expect([whatsappNumber("123"), whatsappNumber("")]).toEqual([null, null]);
});

it("phones get the shop's Wi-Fi address, never a virtual adapter", () => {
  const at = (address: string) => [{ address, family: "IPv4", internal: false }] as unknown as NetworkInterfaceInfo[];
  const urls = lanUrls({ wintun: at("10.255.0.1"), "VMware Network Adapter VMnet1": at("192.168.226.1"), "vEthernet (Default Switch)": at("172.19.112.1"), Ethernet: at("192.168.1.9"), "شبكة Wi-Fi": at("10.170.19.233") });
  expect(urls.map((u) => new URL(u).hostname)).toEqual(["10.170.19.233", "192.168.1.9"]);
});

it("suggested passwords are readable and unique", () => {
  const all = Array.from({ length: 200 }, suggestPassword);
  expect(new Set(all).size).toBe(200);
  for (const p of all) expect(p).toMatch(/^[A-HJKMNP-Z2-9]{4}(-[A-HJKMNP-Z2-9]{4}){2}$/);
});

it("activation exists in the desktop app only; the control room on the sites only", () => {
  expect(["/activate", "/admin", "/signup", "/stock"].map((p) => isOtherShell(p, false))).toEqual([true, false, false, false]);
  expect(["/activate", "/admin/apps", "/signup", "/stock"].map((p) => isOtherShell(p, true))).toEqual([false, true, true, false]);
});
