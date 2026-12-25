// لقطة «منزلي» في الصفحة العامة = ناتج المتجر التجريبي نفسه (لا أرقام مختلقة).
import { afterAll, beforeAll, expect, it } from "vitest";
import { DEMO_DOCK_HOMEWARE } from "../src/core/dashboard/demo-dock";
import { memberDatabase } from "../src/core/db/tenant-context";
import { getDockData } from "../src/core/services/dashboard";
import { seedDemoHomeware } from "../src/core/services/demo-seed-homeware";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

it("landing snapshot equals a freshly seeded homeware demo", async () => {
  const user = await createTestUser(db, "dock-hw");
  const tenantId = (await createTenant(db.app, { slug: "dock-hw", name: "عرض", sectors: ["homeware"], ownerUserId: user.id })).id;
  const mdb = memberDatabase(db.app, user.id, tenantId);
  await seedDemoHomeware(mdb, tenantId);
  const actual = await getDockData(mdb, tenantId, 30);
  if (process.env.PRINT_DOCK) console.log(JSON.stringify(actual));
  const byKind = (a: { kind: string }, b: { kind: string }) => a.kind.localeCompare(b.kind);
  expect({ ...actual, lanes: [...actual.lanes].sort(byKind) }).toEqual(DEMO_DOCK_HOMEWARE);
});
