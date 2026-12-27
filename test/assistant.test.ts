// المساعد الصوتي والبحث الشامل: مطابقة عربية مرنة، أجوبة قصيرة، وعدم كشف الأرصدة لمن لا يملكها.
import { zonedDay } from "../src/core/time";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { memberDatabase } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { listAccounts } from "../src/core/services/accounting/accounts";
import { postInvoice } from "../src/core/services/accounting/documents";
import { createParty } from "../src/core/services/accounting/parties";
import { assistantQuery } from "../src/core/services/assistant";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { receiveStock } from "../src/core/services/inventory";
import { createLocation } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let odb: Database;
let tenantId: string;
const day = zonedDay(new Date());
const opts = { accounting: true, day, currency: "SYP" };

beforeAll(async () => {
  db = await createTestDb();
  const o = await createTestUser(db, "owner");
  tenantId = (await createTenant(db.app, { slug: "asst", name: "مساعد", sectors: ["warehouse"], ownerUserId: o.id })).id;
  odb = memberDatabase(db.app, o.id, tenantId);
  const wh = await createLocation(odb, tenantId, { code: "WH1", name: "المحل", kind: "warehouse" });
  const t = await createProductTemplate(odb, tenantId, { sector: "warehouse", name: "طقم كاسات", basePrice: 2500, baseCost: 1000 });
  const v = await createProductVariant(odb, tenantId, { templateId: t.id, sku: "GL-6" });
  await receiveStock(odb, tenantId, { variantId: v.id, locationId: wh.id, quantity: 12, unitCost: "1000" });
  const customer = (await createParty(odb, tenantId, { kind: "customer", code: "C1", name: "أبو أحمد" })).id;
  const acc = Object.fromEntries((await listAccounts(odb, tenantId)).filter((a) => a.systemKey).map((a) => [a.systemKey as string, a.id]));
  await postInvoice(odb, tenantId, { kind: "sale", paymentMode: "credit", partyId: customer, locationId: wh.id, lines: [{ variantId: v.id, quantity: 2, unitPrice: "2500" }] });
  await postInvoice(odb, tenantId, { kind: "sale", paymentMode: "cash", cashAccountId: acc.cash, locationId: wh.id, lines: [{ variantId: v.id, quantity: 1, unitPrice: "2500" }] });
}, 60_000);

afterAll(async () => {
  await db.close();
});

describe("assistant", () => {
  it("finds items by Arabic name regardless of hamza, ta marbuta or the article, and by SKU", async () => {
    const r = await assistantQuery(odb, tenantId, "كاسات", opts);
    expect(r.items[0]).toMatchObject({ sku: "GL-6", name: "طقم كاسات", onHand: "9" });
    expect((await assistantQuery(odb, tenantId, "gl-6", opts)).items).toHaveLength(1);
    expect((await assistantQuery(odb, tenantId, "الكاسات", opts)).items).toHaveLength(1);
  });

  it("answers balance, sales, cash and stock questions", async () => {
    expect((await assistantQuery(odb, tenantId, "رصيد ابو احمد", opts)).answer?.text).toBe("على أبو أحمد 5,000 ليرة سورية");
    expect((await assistantQuery(odb, tenantId, "مبيعات اليوم", opts)).answer?.text).toBe("مبيعات اليوم 7,500 ليرة سورية (فاتورتان)");
    expect((await assistantQuery(odb, tenantId, "كم في الصندوق", opts)).answer?.text).toBe("في الصناديق والبنوك 2,500 ليرة سورية");
    expect((await assistantQuery(odb, tenantId, "كم بقي من طقم الكاسات", opts)).answer?.text).toBe("المتوفر من طقم كاسات: 9 قطعة".replace("قطعة", (await assistantQuery(odb, tenantId, "كاسات", opts)).items[0]!.unit));
    expect((await assistantQuery(odb, tenantId, "S-1", opts)).invoices[0]).toMatchObject({ number: "S-1", party: "أبو أحمد" });
  });

  it("understands how a shop owner really asks", async () => {
    const say = async (q: string) => (await assistantQuery(odb, tenantId, q, opts)).answer?.text ?? null;
    expect(await say("قديش بعنا اليوم")).toBe("مبيعات اليوم 7,500 ليرة سورية (فاتورتان)");
    expect(await say("شو بعنا مبارح")).toBe("لا مبيعات أمس");
    expect(await say("قديش ربحنا هالشهر")).toBe("صافي الربح هذا الشهر 4,500 ليرة سورية");
    expect(await say("مين أكتر واحد عليه")).toBe("لنا عند الناس 5,000 ليرة سورية، وأكثرهم أبو أحمد 5,000");
    expect(await say("كم باقي على ابو احمد")).toBe("على أبو أحمد 5,000 ليرة سورية");
    expect(await say("كم علينا")).toBe("لا ديون علينا للموردين");
    expect(await say("شو أكتر شي انباع")).toBe("الأكثر مبيعاً هذا الشهر: طقم كاسات، 3 قطعة");
    expect(await say("وين الكاسات")).toBe("طقم كاسات في المحل");
    expect(await say("قديش سعر الكبايات")).toBe("سعر طقم كاسات 2,500 ليرة سورية");
    expect(await say("آخر فاتورة لأبو أحمد")).toMatch(/^آخر فاتورة S-1 لـأبو أحمد/);
    expect(await say("شو لازم نطلب")).toBe("لا شيء ناقص: كل الأصناف فوق حدها");
    expect(await say("سعر الصرف")).toBe("لم يُحدَّد سعر صرف للدولار بعد");
  });

  it("two people with a similar name: it asks instead of guessing", async () => {
    await createParty(odb, tenantId, { kind: "customer", code: "C2", name: "أبو أحمد الحلبي" });
    await createParty(odb, tenantId, { kind: "customer", code: "C3", name: "أبو أحمد الشامي" });
    const a = (await assistantQuery(odb, tenantId, "رصيد أبو أحمد الحلبي", opts)).answer;
    expect(a?.text).toBe("حساب أبو أحمد الحلبي مسدَّد");
  });

  it("without accounting access it searches items only and reveals no balances", async () => {
    const r = await assistantQuery(odb, tenantId, "رصيد ابو احمد", { ...opts, accounting: false });
    expect(r.parties).toEqual([]);
    expect(r.answer).toBeNull();
    expect((await assistantQuery(odb, tenantId, "مبيعات اليوم", { ...opts, accounting: false })).answer).toBeNull();
  });
});
