// قالب المهنة داخل تطبيق المحاسبة: صاحب المحل يختاره، والبيع الفوري وفواتيره يستمران، ويرجع عنه بلا ضياع.
import { afterAll, beforeAll, expect, it } from "vitest";
import { memberDatabase } from "../src/core/db/tenant-context";
import { EDITIONS } from "../src/core/editions";
import { listAccounts } from "../src/core/services/accounting/accounts";
import { createProduct } from "../src/core/services/catalog";
import { getCustomValues, getTenantCustomization } from "../src/core/services/customization";
import { getEnabledFeatures } from "../src/core/services/features";
import { chooseOwnTemplate, currentTemplate } from "../src/core/services/own-template";
import { createTenant } from "../src/core/services/tenants";
import { galleryFor } from "../src/core/template-gallery";
import { executeQueuedMovement } from "../src/server/outbox-sync";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
beforeAll(async () => { db = await createTestDb(); }, 60_000);
afterAll(() => db.close());
const edition = EDITIONS.accounting;

it("every trade of the accounting app can be chosen, sold with, switched and undone without losing data", async () => {
  const user = (await createTestUser(db, "own")).id;
  const t = (await createTenant(db.app, { slug: "own", name: "محل", sectors: [edition.sector], ownerUserId: user })).id;
  const d = memberDatabase(db.app, user, t);
  const cash = (await listAccounts(d, t)).find((a) => a.systemKey === "cash")!.id;
  let n = 0;
  const sell = () => executeQueuedMovement(
    { db: d, tenantId: t, userId: user, role: "owner", accounting: true },
    { idempotencyKey: `own-sale-${++n}`, userId: user, tenantId: t, payload: { kind: "sale", paymentMode: "cash", cashAccountId: cash, locationId: "", soldAt: new Date().toISOString(), lines: [{ quantity: "1", unitPrice: "50", fresh: { name: `صنف ${n}` } }] } } as unknown as Parameters<typeof executeQueuedMovement>[1],
  );
  const now = async () => currentTemplate(await getTenantCustomization(db.app, t), galleryFor("accounting"))?.id ?? null;
  const before = await getEnabledFeatures(db.app, t);
  expect(await now()).toBeNull();
  for (const g of galleryFor("accounting")) {
    await chooseOwnTemplate(db.owner, t, g.id, edition);
    expect(await now()).toBe(g.id);
    expect(await sell()).toMatchObject({ status: "synced" });
  }
  await chooseOwnTemplate(db.owner, t, "auto-parts", edition);
  const { template } = await createProduct(d, t, { sector: edition.sector, name: "فحمات", attributes: { part_number: "04465" }, custom: { car: "هايلوكس", condition: "جديدة" } }, {});
  await chooseOwnTemplate(db.owner, t, null, edition);
  expect(await now()).toBeNull();
  expect((await getEnabledFeatures(db.app, t)).has("accounting")).toBe(before.has("accounting"));
  await createProduct(d, t, { sector: edition.sector, name: "عادي" }, {});
  expect(await sell()).toMatchObject({ status: "synced" });
  await chooseOwnTemplate(db.owner, t, "auto-parts", edition);
  expect((await getCustomValues(d, t, "template", [template.id])).get(template.id)).toMatchObject({ car: "هايلوكس" });
  await expect(chooseOwnTemplate(db.owner, t, "homeware", edition)).rejects.toMatchObject({ code: "NOT_FOUND" });
}, 120_000);
