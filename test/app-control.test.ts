// غرفة التحكم تدير التطبيقات: ميزة أو رسالة تصل مع أول اتصال، ويُعرف أنها وصلت، وكل شيء في سجل النسخة.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appAttention, appNo, appStatus } from "../src/core/console/apps";
import { parseControl } from "../src/core/license/app-control";
import { activateApp, appLicenseLog, approveTrial, createAppLicense, findAppLicense, listAppLicenses, refreshApp, renewAppLicense, runAppLicenseOp, setAppFeature, setAppNotice, startAppTrial, type AppGrant } from "../src/core/services/app-licenses";
import { tooManyTries } from "../src/server/app-api";
import { createTestDb, type TestDb } from "./helpers/db";

let db: TestDb;
const PC = "a".repeat(64);
const PHONE = "b".repeat(64);
const DAY = 86_400_000;
const ME = "owner@k.test";
const ok = (g: AppGrant) => {
  if (!g.ok) throw new Error(g.reason);
  return g;
};
const trial = (device = PHONE, over: object = {}) => startAppTrial(db.owner, { app: "accounting", device, deviceName: "Redmi", name: "ليث", storeName: "محل ليث", whatsapp: "963911111111", version: "1.0.8", platform: "android", ...over });

beforeAll(async () => {
  db = await createTestDb();
}, 60_000);
afterAll(async () => {
  await db.close();
});

describe("remote control of an installed app", () => {
  it("a trial shows up numbered, with its device, version and first log line", async () => {
    ok(await trial());
    const l = (await listAppLicenses(db.owner))[0]!;
    expect(l).toMatchObject({ no: 1, version: "1.0.8", platform: "android", delivered: true, features: {}, notice: null });
    expect((await appLicenseLog(db.owner, l.id)).map((e) => [e.text, e.actor])).toEqual([["بدأ تجربته على Redmi", null]]);
    ok(await trial());
    expect((await appLicenseLog(db.owner, l.id))[0]!.text).toContain("أعاد تثبيت");
  });

  it("a feature and a notice reach the app on its next contact, which then confirms them", async () => {
    const l = (await findAppLicense(db.owner, 1))!;
    await setAppFeature(db.owner, l.id, "labels", false, ME);
    await setAppNotice(db.owner, l.id, "  صدر إصدار جديد  ", ME);
    expect((await findAppLicense(db.owner, 1))!).toMatchObject({ delivered: false, features: { labels: false }, notice: "صدر إصدار جديد" });
    const cert = ok(await trial()).cert;
    const got = ok(await refreshApp(db.owner, cert, Date.now(), { version: "1.0.9", platform: "android", applied: 0 }));
    expect(got.control).toMatchObject({ rev: 2, features: { labels: false }, notice: { text: "صدر إصدار جديد" } });
    expect(parseControl(JSON.parse(JSON.stringify(got.control)))).toEqual(got.control);
    expect((await findAppLicense(db.owner, 1))!.delivered).toBe(false);
    ok(await refreshApp(db.owner, cert, Date.now(), { applied: got.control.rev }));
    expect((await findAppLicense(db.owner, 1))!).toMatchObject({ delivered: true, version: "1.0.9" });
    // جهاز لا يستطيع أن يدّعي ما لم يُرسل بعد
    ok(await refreshApp(db.owner, cert, Date.now(), { applied: 999 }));
    await setAppNotice(db.owner, l.id, "", ME);
    expect((await findAppLicense(db.owner, 1))!).toMatchObject({ delivered: false, notice: null });
    await expect(setAppFeature(db.owner, l.id, "nope", true, ME)).rejects.toThrow("غير معروفة");
    await expect(setAppNotice(db.owner, l.id, "x".repeat(501), ME)).rejects.toThrow("500");
  });

  it("an old app that sends nothing keeps working, and an old server changes nothing on the app", async () => {
    await createAppLicense(db.owner, { app: "warehouse", name: "أبو أحمد", storeName: "النور", email: "a@k.test", password: "PASS-ONE-1234", days: 35, whatsapp: null, actor: ME });
    const g = ok(await activateApp(db.owner, { app: "warehouse", email: "a@k.test", password: "PASS-ONE-1234", device: PC, deviceName: "PC" }));
    expect(g.control).toEqual({ rev: 0, features: {}, notice: null });
    ok(await refreshApp(db.owner, g.cert));
    expect((await findAppLicense(db.owner, 2 + 2)) ?? (await listAppLicenses(db.owner)).find((l) => l.app === "warehouse")).toMatchObject({ version: null, platform: null });
    for (const raw of [undefined, null, {}, { rev: "1" }, "x"]) expect(parseControl(raw)).toBeNull();
    expect(parseControl({ rev: 1, features: { labels: false, evil: true, voice: "no" }, notice: { text: 5 } })).toEqual({ rev: 1, features: { labels: false }, notice: null });
  });

  it("everything done from the room is logged, and deleting the copy removes its log", async () => {
    const l = (await findAppLicense(db.owner, 1))!;
    await approveTrial(db.owner, l.id, { email: "laith@k.test", password: "PASS-LAITH-12", days: 35 }, ME);
    await renewAppLicense(db.owner, l.id, null, ME);
    await runAppLicenseOp(db.owner, l.id, "suspend", ME);
    await runAppLicenseOp(db.owner, l.id, "resume", ME);
    const log = await appLicenseLog(db.owner, l.id);
    expect(log.slice(0, 4).map((e) => e.text)).toEqual(["أُلغي إيقاف نسخته", "أُوقفت نسخته", "صارت نسخته دائمة", "فُتحت له النسخة ببريد laith@k.test، ومدتها 35 يوماً"]);
    expect(log.slice(0, 4).every((e) => e.actor === ME)).toBe(true);
    await runAppLicenseOp(db.owner, l.id, "delete", ME);
    expect(await findAppLicense(db.owner, 1)).toBeNull();
    expect(await appLicenseLog(db.owner, l.id)).toEqual([]);
  });

  it("the shop role never sees app customers or their log", async () => {
    for (const t of ["app_licenses", "app_license_log"]) await expect(db.app.transaction((tx) => tx.query(`SELECT 1 FROM ${t}`))).rejects.toThrow();
  });
});

describe("one trial per phone and per number", () => {
  const H = "d".repeat(64);
  const [ONE, CLONE, THIRD] = ["1", "2", "3"].map((c) => c.repeat(64)) as [string, string, string];
  const base = { whatsapp: "963922222222", hardware: H };
  it("a reset or cloned phone gets the same trial with its original date", async () => {
    const first = ok(await trial(ONE, base)).cert;
    await db.owner.transaction((tx) => tx.query("UPDATE app_licenses SET expires_at = now() - interval '1 hour' WHERE trial_device = $1", [ONE]));
    const again = ok(await trial(CLONE, base)).cert;
    expect(again.expiresAt).toBeLessThan(Date.now());
    expect(await refreshApp(db.owner, first)).toEqual({ ok: false, reason: "moved" });
    expect((await listAppLicenses(db.owner)).filter((l) => l.whatsapp === base.whatsapp)).toHaveLength(1);
  });
  it("another number on that phone, or that number on another phone, is refused and written down", async () => {
    expect(await trial(THIRD, { ...base, whatsapp: "963933333333" })).toEqual({ ok: false, reason: "trial_used" });
    expect(await trial(THIRD, { ...base, hardware: "e".repeat(64) })).toEqual({ ok: false, reason: "trial_used" });
    expect(await trial(THIRD, { ...base, hardware: "" })).toEqual({ ok: false, reason: "trial_used" });
    const l = (await listAppLicenses(db.owner)).find((x) => x.whatsapp === base.whatsapp)!;
    expect((await appLicenseLog(db.owner, l.id)).filter((e) => e.text.includes("ورُفضت"))).toHaveLength(3);
  });
  it("two phones starting together with one number get one trial", async () => {
    const both = await Promise.all(["4", "5"].map((c) => trial(c.repeat(64), { whatsapp: "963944444444" })));
    expect(both.filter((g) => g.ok)).toHaveLength(1);
  });
  it("phones without a hardware id are never mistaken for each other", async () => {
    ok(await trial("6".repeat(64), { whatsapp: "963955555555", hardware: "" }));
    ok(await trial("7".repeat(64), { whatsapp: "963966666666", hardware: "" }));
  });
  it("a subscriber's number opens no trial elsewhere, and an old app starts none", async () => {
    await createAppLicense(db.owner, { app: "accounting", name: "سامر", storeName: "الشام", email: "s@k.test", password: "PASS-SSS-1234", days: 35, whatsapp: "963977777777", actor: ME });
    expect(await trial("8".repeat(64), { whatsapp: "963977777777" })).toEqual({ ok: false, reason: "trial_used" });
    expect(await trial("9".repeat(64), { whatsapp: "963988888888", version: "" })).toEqual({ ok: false, reason: "old_app" });
  });
  it("password guessing on one email stops even from ever-changing addresses", () => {
    const from = (i: number) => new Request("http://k.test", { headers: { "x-forwarded-for": `10.0.0.${i}` } });
    const tries = Array.from({ length: 60 }, (_, i) => tooManyTries(from(i), "guess@k.test"));
    expect(tries.indexOf(true)).toBe(40);
  });
});

describe("who needs you today", () => {
  it("lists ending and ended copies, new trials, and stays quiet otherwise", async () => {
    ok(await trial("c".repeat(64), { whatsapp: "963911111119" }));
    const base = (await listAppLicenses(db.owner)).find((l) => l.status === "trial")!;
    const now = Date.now();
    const at = (over: object) => ({ ...base, ...over });
    const say = (over: object) => appAttention([at(over)], now).map((a) => [a.tone, a.title]);
    expect(say({ createdAt: new Date(now) })).toEqual([["info", "بدأ تجربة جديدة"]]);
    expect(say({ expiresAt: new Date(now + DAY / 2) })).toEqual([["warn", "تجربته تنتهي اليوم أو غداً"]]);
    expect(say({ status: "expired", expiresAt: new Date(now - DAY) })).toEqual([["bad", "انتهت تجربته والتطبيق مقفل عليه"]]);
    expect(say({ status: "expired", expiresAt: new Date(now - 20 * DAY) })).toEqual([]);
    expect(say({ status: "active", email: "x@k.test", expiresAt: new Date(now + 4 * DAY) })).toEqual([["warn", "نسخته تنتهي بعد 4 أيام"]]);
    expect(say({ status: "active", email: "x@k.test", permanent: true })).toEqual([]);
    expect(appAttention([at({ createdAt: new Date(now) })], now)[0]).toMatchObject({ label: appNo(base.no), href: `/admin/apps/${base.no}`, say: null, whatsapp: expect.stringContaining("963911111119") });
    expect(appStatus(at({ permanent: true, status: "active" }), now)).toEqual({ text: "نسخة دائمة", tone: "ok" });
  });
});
