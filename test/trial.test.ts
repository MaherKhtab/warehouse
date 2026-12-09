// الفترة التجريبية (10 أيام) مفروضة في قاعدة البيانات: بعد انتهائها «قراءة فقط»، ومالك المنصة يتحكم بها.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { getStockOnHand, receiveStock } from "../src/core/services/inventory";
import { createLocation } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { adminGetTrialSettings, adminSetTrialSettings, adminTrialAction, daysLeft, getTrialState } from "../src/core/services/trial";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let tenantId: string;
let mdb: Database;
let shelf: string;
let item: string;
const isCode = (code: DomainError["code"]) => (e: unknown) => e instanceof DomainError && e.code === code;
const expire = () => db.owner.transaction((tx) => tx.query("UPDATE tenants SET trial_ends_at = now() - interval '1 minute' WHERE id = $1", [tenantId]));

beforeAll(async () => {
  db = await createTestDb();
  const user = await createTestUser(db, "trial");
  tenantId = (await createTenant(db.app, { slug: "trial-store", name: "تجربة", sectors: ["warehouse"], ownerUserId: user.id })).id;
  mdb = memberDatabase(db.app, user.id, tenantId);
  shelf = (await createLocation(mdb, tenantId, { code: "S1", name: "رف", kind: "warehouse" })).id;
  const t = await createProductTemplate(mdb, tenantId, { sector: "warehouse", name: "صنف", category: "عام" });
  item = (await createProductVariant(mdb, tenantId, { templateId: t.id, sku: "ITEM" })).id;
  await receiveStock(mdb, tenantId, { variantId: item, locationId: shelf, quantity: 5 });
});
afterAll(async () => {
  await db.close();
});

describe("10-day trial window", () => {
  it("a new store gets exactly 10 days by default", async () => {
    const st = await getTrialState(mdb, tenantId);
    expect(st).toMatchObject({ plan: "trial", enforced: true, expired: false, daysLeft: 10 });
    expect(await adminGetTrialSettings(db.owner)).toEqual({ days: 10, enforced: true });
    expect(daysLeft(new Date(Date.now() + 36 * 3600_000))).toBe(2);
  });

  it("after expiry the store is read-only: reads work, every write is refused by the database", async () => {
    await expire();
    expect((await getTrialState(mdb, tenantId))?.expired).toBe(true);
    expect(await getStockOnHand(mdb, tenantId)).toHaveLength(1);
    await expect(receiveStock(mdb, tenantId, { variantId: item, locationId: shelf, quantity: 1 })).rejects.toSatisfy(isCode("TRIAL_EXPIRED"));
    await expect(createLocation(mdb, tenantId, { code: "S2", name: "رف", kind: "warehouse" })).rejects.toSatisfy(isCode("TRIAL_EXPIRED"));
    await expect(createProductTemplate(mdb, tenantId, { sector: "warehouse", name: "جديد", category: "عام" })).rejects.toSatisfy(isCode("TRIAL_EXPIRED"));
  });

  it("the platform owner extends, makes permanent, or returns a store to trial", async () => {
    await adminTrialAction(db.owner, tenantId, "extend");
    expect(await getTrialState(mdb, tenantId)).toMatchObject({ expired: false, daysLeft: 10 });
    await receiveStock(mdb, tenantId, { variantId: item, locationId: shelf, quantity: 1 });

    await adminTrialAction(db.owner, tenantId, "end_now");
    await expect(receiveStock(mdb, tenantId, { variantId: item, locationId: shelf, quantity: 1 })).rejects.toSatisfy(isCode("TRIAL_EXPIRED"));

    await adminTrialAction(db.owner, tenantId, "make_permanent");
    expect(await getTrialState(mdb, tenantId)).toMatchObject({ plan: "pro", expired: false, daysLeft: null });
    await receiveStock(mdb, tenantId, { variantId: item, locationId: shelf, quantity: 1 });

    await adminTrialAction(db.owner, tenantId, "back_to_trial");
    expect(await getTrialState(mdb, tenantId)).toMatchObject({ plan: "trial", daysLeft: 10 });
  });

  it("the owner can switch the trial limit off for everyone, and change the default length", async () => {
    await expire();
    await adminSetTrialSettings(db.owner, { enforced: false });
    await receiveStock(mdb, tenantId, { variantId: item, locationId: shelf, quantity: 1 });
    await adminSetTrialSettings(db.owner, { enforced: true, days: 14 });
    await expect(receiveStock(mdb, tenantId, { variantId: item, locationId: shelf, quantity: 1 })).rejects.toSatisfy(isCode("TRIAL_EXPIRED"));
    const user = await createTestUser(db, "trial2");
    const t2 = (await createTenant(db.app, { slug: "trial-two", name: "ثانٍ", sectors: ["warehouse"], ownerUserId: user.id })).id;
    expect((await getTrialState(memberDatabase(db.app, user.id, t2), t2))?.daysLeft).toBe(14);
    await expect(adminSetTrialSettings(db.owner, { days: 0 })).rejects.toSatisfy(isCode("VALIDATION"));
  });

  it("the app role cannot touch the trial settings or extend itself", async () => {
    await expect(mdb.transaction((tx) => tx.query("UPDATE tenants SET trial_ends_at = now() + interval '1 year'"))).rejects.toThrow();
    await expect(mdb.transaction((tx) => tx.query("UPDATE platform_settings SET value = 'false' WHERE key = 'trial_enforced'"))).rejects.toThrow();
  });
});
