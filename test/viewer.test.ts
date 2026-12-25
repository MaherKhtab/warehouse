// مشاهدة مالك المنصة لمتجر زبون: يرى متجراً واحداً، ولا يكتب شيئاً بأي طريق.
import { afterAll, beforeAll, expect, it } from "vitest";
import { viewerDatabase, withTenant } from "../src/core/db/tenant-context";
import { createProductTemplate } from "../src/core/services/catalog";
import { listMembers, viewStore } from "../src/core/services/memberships";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";
import { toolTemplate } from "./helpers/fixtures";

let db: TestDb;
let a: string;
let b: string;
beforeAll(async () => {
  db = await createTestDb();
  const owner = await createTestUser(db, "owner");
  a = (await createTenant(db.app, { slug: "v-a", name: "متجر أ", sectors: ["tools"], ownerUserId: owner.id })).id;
  b = (await createTenant(db.app, { slug: "v-b", name: "متجر ب", sectors: ["tools"], ownerUserId: owner.id })).id;
  await createProductTemplate(db.app, a, toolTemplate);
}, 60_000);
afterAll(() => db.close());

const names = (tenant: string) => withTenant(viewerDatabase(db.app, tenant), tenant, async (tx) => (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM product_templates")).rows[0]!.n);

it("sees that store only, without being a member", async () => {
  expect((await viewStore(viewerDatabase(db.app, a), a))?.name).toBe("متجر أ");
  expect([await names(a), await names(b)]).toEqual([1, 0]);
  expect(await listMembers(viewerDatabase(db.app, a), a)).toHaveLength(1);
  await expect(withTenant(viewerDatabase(db.app, a), b, async () => 1)).rejects.toMatchObject({ code: "TENANT_MISMATCH" });
});

it("cannot write, through services, plain SQL or privileged functions", async () => {
  const view = viewerDatabase(db.app, a);
  await expect(createProductTemplate(view, a, { ...toolTemplate, name: "دخيل" })).rejects.toMatchObject({ code: "READ_ONLY_VIEW" });
  await expect(withTenant(view, a, (tx) => tx.query("UPDATE product_templates SET name = 'x'"))).rejects.toMatchObject({ code: "READ_ONLY_VIEW" });
  await expect(withTenant(view, a, (tx) => tx.query("SELECT app.create_tenant('v-c', 'x', ARRAY['tools'], 'tools')"))).rejects.toMatchObject({ code: "READ_ONLY_VIEW" });
  // لا رجوع إلى الكتابة بعد أول قراءة
  await expect(withTenant(view, a, (tx) => tx.query("SET TRANSACTION READ WRITE"))).rejects.toThrow();
  expect(await names(a)).toBe(1);
});
