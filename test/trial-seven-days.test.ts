// ترحيل 0074: المدة الافتراضية تصير سبعة أيام، ومن اختار مدة غيرها أو له موعد قائم لا يتغير عليه شيء.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { APP_TRIAL_DAYS } from "../src/core/license/app-certificate";
import { createTenant } from "../src/core/services/tenants";
import { adminGetTrialSettings } from "../src/core/services/trial";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

const sql = readFileSync("db/migrations/0074_trial_seven_days.sql", "utf8");
let db: TestDb;
beforeAll(async () => { db = await createTestDb(); }, 60_000);
afterAll(() => db.close());
const days = (n: number) => db.owner.transaction((tx) => tx.query("UPDATE platform_settings SET value = to_jsonb($1::int) WHERE key = 'trial_days'", [n]));
const migrate = () => db.owner.transaction((tx) => tx.query(sql));

it("المواقع والتطبيقات على المدة نفسها، والمتاجر القائمة تحتفظ بموعدها", async () => {
  expect((await adminGetTrialSettings(db.owner)).days).toBe(APP_TRIAL_DAYS);
  await days(3);
  const user = await createTestUser(db, "seven");
  const { id } = await createTenant(db.app, { slug: "seven-a", name: "أ", sectors: ["warehouse"], ownerUserId: user.id });
  const end = async () => String((await db.owner.transaction((tx) => tx.query<{ e: unknown }>("SELECT trial_ends_at::text AS e FROM tenants WHERE id = $1", [id]))).rows[0]!.e);
  const before = await end();
  await migrate();
  expect((await adminGetTrialSettings(db.owner)).days).toBe(7);
  expect(await end()).toBe(before);
});
it("مدة اختارها المالك لا تُمس", async () => {
  await days(14);
  await migrate();
  expect((await adminGetTrialSettings(db.owner)).days).toBe(14);
});
