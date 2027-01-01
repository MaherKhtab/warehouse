// «مركز الهادي»: نسخة لزبون واحد: اسمه ثابت، بلا تجربة ولا نسخة ثانية، وأقسامه الأربعة، ونسخته الاحتياطية المشفّرة.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ALHADI_NAME } from "../src/core/alhadi";
import { buildImportRows } from "../src/core/catalog-import";
import { memberDatabase } from "../src/core/db/tenant-context";
import { EDITIONS, SITE_IDS } from "../src/core/editions";
import { PART_FIELDS, PART_SECTIONS, PART_SETTINGS } from "../src/core/parts-sections";
import { getPreset } from "../src/core/presets";
import { listAccounts } from "../src/core/services/accounting/accounts";
import { postCashTransfer, listCashAccounts } from "../src/core/services/accounting/treasury";
import { incomeStatement } from "../src/core/services/accounting/statements";
import { insertStoreTx } from "../src/core/services/accounts";
import { setupAlhadi } from "../src/core/services/alhadi-setup";
import { activateApp, createAppLicense, listAppLicenses, renewAppLicense, resetAppPassword, startAppTrial } from "../src/core/services/app-licenses";
import { createProduct, listTemplates, updateProductTemplate } from "../src/core/services/catalog";
import { getCustomValues, getTenantCustomization, sanitizeSnapshot } from "../src/core/services/customization";
import { countSoldWithoutCost } from "../src/core/services/oversale";
import { getPaper, savePaper } from "../src/core/services/paper";
import { postInvoice } from "../src/core/services/accounting/documents";
import { listLowStock } from "../src/core/services/inventory";
import { setUsdRate } from "../src/core/services/usd-pricing";
import { backupTicket, isSealed, openBackup, sealBackup, ticketPassword } from "../src/server/backup-seal";
import { executeQueuedMovement, parseQueuedMovement } from "../src/server/outbox-sync";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

const NAME = "مركز الهادي";
let db: TestDb;
beforeAll(async () => { db = await createTestDb(); });
afterAll(() => db.close());

describe("one customer, managed as a monthly subscription", () => {
  const PHONE = "a".repeat(64);
  const make = (email: string) => createAppLicense(db.owner, { app: "alhadi", name: "صاحب المركز", storeName: "اسم آخر", email, password: "HADI-PASS-1234", days: 35, whatsapp: null, actor: "o" });
  const activate = (device: string, password = "HADI-PASS-1234") => activateApp(db.owner, { app: "alhadi", email: "hadi@k.test", password, device, deviceName: "Phone" });

  it("is not a site and has no trial", async () => {
    expect(SITE_IDS).not.toContain("alhadi");
    expect(EDITIONS.alhadi.name).toBe(NAME);
    expect(await startAppTrial(db.owner, { app: "alhadi", device: PHONE, deviceName: "P", name: "غريب", storeName: "محل", whatsapp: "963911111111", version: "1.0.0" })).toEqual({ ok: false, reason: "no_trial" });
  });

  it("exists once, under its fixed name, and is renewed month by month", async () => {
    await make("hadi@k.test");
    await expect(make("second@k.test")).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(db.owner.transaction((tx) => tx.query("INSERT INTO app_licenses (app, email, password_hash, customer_name, store_name) VALUES ('alhadi', 'x@k.test', 'h', 'a', 'b')"))).rejects.toThrow(/app_licenses_alhadi_one/);
    const g = await activate(PHONE);
    expect(g.ok && g.cert).toMatchObject({ app: "alhadi", store: NAME, plan: "pro" });
    const one = async () => (await listAppLicenses(db.owner)).find((l) => l.app === "alhadi")!;
    const before = await one();
    await renewAppLicense(db.owner, before.id, 35, "o");
    expect(Math.round(((await one()).expiresAt!.getTime() - before.expiresAt!.getTime()) / 86_400_000)).toBe(35);
    // هاتف جديد: كلمة مرور جديدة على السطر نفسه
    expect(await activate("b".repeat(64))).toEqual({ ok: false, reason: "used" });
    await resetAppPassword(db.owner, before.id, "HADI-NEW-1234", "o");
    expect((await activate("b".repeat(64), "HADI-NEW-1234")).ok).toBe(true);
  });
});

describe("the centre's own data", () => {
  let t = "";
  let user = "";
  let cash = "";
  const d = () => memberDatabase(db.app, user, t);
  const sale = (key: string, fresh: object, price = "500", quantity = "1") => {
    const m = parseQueuedMovement({ idempotencyKey: key, userId: user, tenantId: t, payload: { kind: "sale", paymentMode: "cash", cashAccountId: cash, locationId: "", soldOn: "", lines: [{ variantId: "", quantity, unitPrice: price, fresh }] } })!;
    return executeQueuedMovement({ db: d(), tenantId: t, userId: user, role: "owner", accounting: true }, m);
  };
  beforeAll(async () => {
    user = (await createTestUser(db, "hadi")).id;
    t = await db.owner.transaction((tx) => insertStoreTx(tx, { userId: user, name: "مؤقت", section: "alhadi" }));
    expect(await setupAlhadi(db.owner)).toBe(true);
    cash = (await listAccounts(d(), t)).find((a) => a.systemKey === "cash")!.id;
  });

  it("starts with the fixed name, four sections and both cash boxes, once", async () => {
    expect(await setupAlhadi(db.owner)).toBe(false);
    const { rows } = await db.owner.transaction((tx) => tx.query<{ name: string }>("SELECT name FROM tenants WHERE id = $1", [t]));
    expect(rows[0]!.name).toBe(ALHADI_NAME);
    const c = await getTenantCustomization(db.app, t);
    expect(c.customFields.filter((f) => f.active).map((f) => f.key).sort()).toEqual(PART_FIELDS.map((f) => f.key).sort());
    expect(c.customFields.find((f) => f.key === "part_section")!.options.map((o) => o.value)).toEqual([...PART_SECTIONS]);
    expect((await listCashAccounts(d(), t)).map((a) => a.currency).sort()).toEqual(["USD", null].sort());
  });

  it("loses no field and no condition when applied", async () => {
    expect(sanitizeSnapshot({ settings: PART_SETTINGS, customFields: PART_FIELDS, features: {} }, [getPreset("warehouse")]).dropped).toEqual([]);
    const c = await getTenantCustomization(db.app, t);
    expect(c.customFields.filter((f) => f.key !== "part_section" && !f.rules?.when)).toEqual([]);
  });

  it("each section keeps its own fields; a field of another section is dropped", async () => {
    const save = async (name: string, custom: object) => {
      const { template } = await createProduct(d(), t, { sector: "warehouse", name, basePrice: "100", custom: custom as Record<string, unknown>, attributes: { part_number: `PN-${name.length}` } }, {});
      return (await getCustomValues(d(), t, "template", [template.id])).get(template.id);
    };
    expect(await save("حساس حرارة", { part_section: "كهربا", voltage: "12V", amperage: "10A", grade: "أصلية", paint: "مدهونة" })).toEqual({ part_section: "كهربا", voltage: "12V", amperage: "10A", grade: "أصلية" });
    expect(await save("مساعد", { part_section: "ميكانيك", car_make: "ياماها", car_model: "YBR125", engine_cc: "125", year_from: 2010, year_to: 2017, placement: "أمامي يمين", engine_no: "G4FC", condition: "جديدة" })).toMatchObject({ placement: "أمامي يمين", engine_no: "G4FC" });
    expect(await save("غطاء مقود", { part_section: "إكسسوارات وزينة", finish: "جلد أسود", fit: "مخصص لدراجة", fit_car: "YBR125" })).toMatchObject({ fit_car: "YBR125" });
    expect(await save("رفرف خلفي", { part_section: "قطع خارجية", body_kind: "رفرف", placement: "خلفي", paint: "بحاجة دهان" })).toMatchObject({ paint: "بحاجة دهان" });
    expect((await listTemplates(d(), t, { q: "YBR125 2015" })).map((x) => x.name)).toContain("مساعد");
  });

  it("speaks about motorcycles only", () => {
    expect(JSON.stringify([PART_FIELDS, PART_SETTINGS, EDITIONS.alhadi])).not.toMatch(/سيار|صدام|"باب"/);
  });

  it("an update from 1.0.0 moves what was chosen in the car lists, and keeps everything else", async () => {
    const { template } = await createProduct(d(), t, { sector: "warehouse", name: "قطعة قديمة", custom: { part_section: "قطع خارجية", car_make: "هوندا", paint: "مدهونة" } }, {});
    const put = (key: string, value: string) => db.owner.transaction((tx) => tx.query("INSERT INTO custom_field_values (tenant_id, field_id, template_id, value) SELECT $1, id, $2, to_jsonb($4::text) FROM tenant_custom_fields WHERE tenant_id = $1 AND key = $3", [t, template.id, key, value]));
    await put("body_kind", "صدام");
    await put("fit", "عام لكل السيارات");
    await db.owner.transaction((tx) => tx.query("UPDATE tenant_custom_fields SET label = 'ماركة السيارة' WHERE tenant_id = $1 AND key = 'car_make'", [t]));
    await db.owner.transaction((tx) => tx.query("UPDATE platform_settings SET value = jsonb_set(value, '{version}', '1') WHERE key = 'alhadi_setup'"));
    expect(await setupAlhadi(db.owner)).toBe(true);
    expect((await getCustomValues(d(), t, "template", [template.id])).get(template.id)).toEqual({ part_section: "قطع خارجية", car_make: "هوندا", paint: "مدهونة", body_kind: "واقي صدمات", fit: "عام لكل الدراجات" });
    expect((await getTenantCustomization(db.app, t)).customFields.find((f) => f.key === "car_make")!.label).toBe("ماركة الدراجة");
    expect((await listCashAccounts(d(), t)).filter((a) => a.currency === "USD")).toHaveLength(1);
  });

  it("an instant sale saves the part with its section; a bad detail never stops the sale", async () => {
    expect(await sale("hadi-sale-1", { name: "كمبيوتر محرك", partNumber: "39100-2B", custom: { part_section: "كهربا", voltage: "12V", year_from: "abc", nonsense: "x" } })).toMatchObject({ status: "synced" });
    const item = (await listTemplates(d(), t, { q: "39100-2B" }))[0]!;
    expect(item.name).toBe("كمبيوتر محرك");
    expect((await getCustomValues(d(), t, "template", [item.id])).get(item.id)).toEqual({ part_section: "كهربا", voltage: "12V" });
    expect(await sale("hadi-sale-2", { name: "كمبيوتر محرك" })).toMatchObject({ status: "synced" });
    expect((await listTemplates(d(), t, {})).filter((x) => x.name === "كمبيوتر محرك")).toHaveLength(1);
  });

  it("a new dollar rate reprices every linked part, and exchange moves money between the two boxes", async () => {
    await setUsdRate(d(), t, { rate: 100, roundTo: 1 });
    const { variant } = await createProduct(d(), t, { sector: "warehouse", name: "دينمو" }, { priceUsd: 20, reorderPoint: "3" });
    expect(await setUsdRate(d(), t, { rate: 120, roundTo: 1 })).toMatchObject({ changed: 1 });
    const { rows } = await db.owner.transaction((tx) => tx.query<{ p: number }>("SELECT price::float AS p FROM product_variants WHERE id = $1", [variant!.id]));
    expect(rows[0]!.p).toBe(2400);
    expect((await listLowStock(d(), t)).map((r) => r.variantId)).toContain(variant!.id);
    const boxes = await listCashAccounts(d(), t);
    const [syp, usd] = [boxes.find((b) => !b.currency)!, boxes.find((b) => b.currency === "USD")!];
    await postCashTransfer(d(), t, { fromAccountId: syp.accountId, toAccountId: usd.accountId, fromAmount: "600", toAmount: "5" });
    expect(Number((await listCashAccounts(d(), t)).find((b) => b.accountId === usd.accountId)!.foreignBalance)).toBe(5);
    expect(Number((await incomeStatement(d(), t, { from: "2020-01-01" })).netSales)).toBe(1000);
    expect((await listAccounts(d(), t)).length).toBeGreaterThan(5);
  });

  it("counts what was sold without a cost until its purchase is recorded", async () => {
    const before = await countSoldWithoutCost(d(), t);
    expect(before).toBeGreaterThan(0);
    const item = (await listTemplates(d(), t, { q: "39100-2B" }))[0]!;
    const { rows } = await db.owner.transaction((tx) => tx.query<{ id: string; loc: string }>("SELECT v.id, (SELECT id FROM stock_locations WHERE tenant_id = $1 AND NOT is_virtual LIMIT 1) AS loc FROM product_variants v WHERE v.template_id = $2", [t, item.id]));
    await postInvoice(d(), t, { kind: "purchase", paymentMode: "cash", cashAccountId: cash, locationId: rows[0]!.loc, lines: [{ variantId: rows[0]!.id, quantity: "5", unitPrice: "50" }] });
    expect(await countSoldWithoutCost(d(), t)).toBe(before - 1);
  });

  it("a part sold without its number gets one later, and it is found by it", async () => {
    expect(await sale("hadi-sale-nopn", { name: "كبل كلتش" })).toMatchObject({ status: "synced" });
    const item = (await listTemplates(d(), t, { q: "كبل كلتش" }))[0]!;
    const edit = { name: item.name, basePrice: "500", baseCost: "0" };
    await updateProductTemplate(d(), t, item.id, { ...edit, partNumber: " 22870-KGA " });
    expect((await listTemplates(d(), t, { q: "22870-KGA" })).map((x) => x.id)).toEqual([item.id]);
    expect((await updateProductTemplate(d(), t, item.id, edit)).attributes).toMatchObject({ part_number: "22870-KGA" });
    expect((await updateProductTemplate(d(), t, item.id, { ...edit, partNumber: "" })).attributes).not.toHaveProperty("part_number");
  });

  it("keeps the phone and address printed on paper, for the owner only, next to the other settings", async () => {
    expect(await getPaper(d(), t)).toEqual({ phone: "", address: "", note: "" });
    await savePaper(d(), t, { phone: " 0944 000 000 ", address: "حمص", note: "" });
    expect(await getPaper(d(), t)).toEqual({ phone: "0944 000 000", address: "حمص", note: "" });
    const { rows } = await db.owner.transaction((tx) => tx.query<{ s: string }>("SELECT settings->>'section' AS s FROM tenants WHERE id = $1", [t]));
    expect(rows[0]!.s).toBe("alhadi");
    await expect(savePaper(d(), t, { phone: "1".repeat(61), address: "", note: "" })).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("reads the section fields from an Excel sheet", async () => {
    const c = await getTenantCustomization(db.app, t);
    const r = buildImportRows([["الاسم", "السعر", "قسم القطعة", "نوع القطعة", "حالة الدهان"], ["رفرف أمامي", "900", "قطع خارجية", "رفرف", "دهان وكالة"], ["بلا قسم", "10", "", "", ""]], c);
    expect(r.issues).toEqual([]);
    expect(r.rows[0]!.custom.template).toEqual({ part_section: "قطع خارجية", body_kind: "رفرف", paint: "دهان وكالة" });
  });
});

describe("the encrypted backup", () => {
  it("opens only with its password, and not after any change", async () => {
    const plain = Buffer.from("بيانات المركز".repeat(500));
    const file = await sealBackup(plain, "كلمة-123");
    expect(isSealed(file)).toBe(true);
    expect(file.subarray(0, 60).toString("utf8")).toContain(ALHADI_NAME);
    expect(file.includes(Buffer.from("بيانات"))).toBe(false);
    expect((await openBackup(file, "كلمة-123"))!.equals(plain)).toBe(true);
    expect(await openBackup(file, "كلمة-124")).toBeNull();
    const broken = Buffer.from(file);
    broken[broken.length - 5]! ^= 1;
    expect(await openBackup(broken, "كلمة-123")).toBeNull();
    expect(await openBackup(Buffer.from([0x1f, 0x8b, 1, 2]), "x")).toBeNull();
  });
  it("a download ticket expires and is not guessable", () => {
    const id = backupTicket("سر", 1000);
    expect([ticketPassword(id, 2000), ticketPassword(id, 1000 + 16 * 60_000), ticketPassword("other", 2000)]).toEqual(["سر", null, null]);
  });
});

describe("running as the Al-Hadi edition", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  it("uses the simple shop interface and its own brand files", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_EDITION", "alhadi");
    vi.resetModules();
    const { ALHADI, PLAIN, EDITION } = await import("../src/core/edition");
    const { isForeignBrandAsset } = await import("../src/proxy");
    const { isFeatureOn } = await import("../src/core/services/features");
    expect([ALHADI, PLAIN, EDITION.fullName, isFeatureOn("accounting", new Map())]).toEqual([true, true, NAME, true]);
    expect(["/brand/alhadi/icon.svg", "/brand/accounting/icon.svg", "/icon.svg"].map(isForeignBrandAsset)).toEqual([false, true, true]);
  });
});
