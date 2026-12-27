// بيانات «كايروس للمحاسبة» التجريبية: حياة حسابات كاملة بدفاتر متوازنة ومخزون مطابق.
import { zonedDay } from "../src/core/time";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { memberDatabase } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { listCheques } from "../src/core/services/accounting/cheques";
import { listInvoices } from "../src/core/services/accounting/documents";
import { listInstallmentPlans } from "../src/core/services/accounting/installments";
import { trialBalance, verifyAccounting } from "../src/core/services/accounting/reports";
import { incomeStatement, monthlyPerformance } from "../src/core/services/accounting/statements";
import { listCashAccounts } from "../src/core/services/accounting/treasury";
import { reconcileInventory } from "../src/core/services/accounting/valuation";
import { seedDemoAccounting } from "../src/core/services/demo-seed-accounting";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let odb: Database;
let tenantId: string;
const today = zonedDay(new Date());

beforeAll(async () => {
  db = await createTestDb();
  const o = await createTestUser(db, "owner");
  tenantId = (await createTenant(db.app, { slug: "acc-demo", name: "تجريبي", sectors: ["warehouse"], ownerUserId: o.id })).id;
  odb = memberDatabase(db.app, o.id, tenantId);
  await seedDemoAccounting(odb, tenantId);
}, 120_000);

afterAll(async () => {
  await db.close();
});

describe("accounting demo seed", () => {
  it("creates months of sales, a purchase, an installment plan, a cheque and a dollar box", async () => {
    const invoices = await listInvoices(odb, tenantId, { limit: 100 });
    expect(invoices.filter((i) => i.kind === "sale").length).toBeGreaterThanOrEqual(10);
    expect(invoices.some((i) => i.kind === "purchase")).toBe(true);
    expect(await listInstallmentPlans(odb, tenantId, today)).toHaveLength(1);
    expect((await listCheques(odb, tenantId, { status: "open" })).length).toBe(1);
    expect(Number((await listCashAccounts(odb, tenantId)).find((b) => b.currency === "USD")!.foreignBalance)).toBeGreaterThan(0);
    const perf = await monthlyPerformance(odb, tenantId, 6, today);
    expect(perf.filter((m) => Number(m.sales) > 0).length).toBeGreaterThanOrEqual(5);
    // أول ما يراه الزائر منطقي: مبيعات الشهر فوق تكلفتها، وربح لا خسارة
    const month = await incomeStatement(odb, tenantId, { from: `${today.slice(0, 8)}01` });
    expect(Number(month.netSales)).toBeGreaterThan(Number(month.costOfSales));
    expect(Number(month.netProfit)).toBeGreaterThan(0);
  });

  it("no customer ends up in credit, and sales carry a margin", async () => {
    const { listParties } = await import("../src/core/services/accounting/parties");
    for (const p of await listParties(odb, tenantId, { kind: "customer" })) expect(Number(p.balance), p.name).toBeGreaterThanOrEqual(0);
    // فواتير البيع التجريبية نفسها رابحة: صافيها أكبر من تكلفة ما خرج بها (حركات المستودع التجريبية بلا فواتير خارج الحساب)
    const { withTenant } = await import("../src/core/db/tenant-context");
    const r = await withTenant(odb, tenantId, async (tx) =>
      (await tx.query<{ net: string; cost: string }>(
        `SELECT (SELECT sum(net_total) FROM acc_invoices WHERE kind = 'sale')::text AS net,
                (SELECT sum(v.amount) FROM acc_stock_valuations v JOIN stock_movements m ON m.tenant_id = v.tenant_id AND m.id = v.movement_id
                  WHERE m.document_type = 'invoice' AND m.movement_type = 'issue')::text AS cost`,
      )).rows[0]!);
    expect(Number(r.net)).toBeGreaterThan(Math.abs(Number(r.cost)));
  });

  it("the point of sale defaults to where the goods are, and sees their stock", async () => {
    const { bestSaleLocation, posCatalog } = await import("../src/core/services/accounting/pos");
    const { listLocations } = await import("../src/core/services/locations");
    const sellable = (await listLocations(odb, tenantId)).filter((l) => !l.isVirtual && l.kind !== "container" && !l.onHold);
    const loc = await bestSaleLocation(odb, tenantId, sellable.map((l) => l.id));
    expect(loc).not.toBeNull();
    const items = await posCatalog(odb, tenantId, loc);
    expect(items.filter((i) => Number(i.onHand) > 0).length).toBeGreaterThan(0);
  });

  it("leaves balanced books and inventory that matches the ledger", async () => {
    expect((await verifyAccounting(odb, tenantId)).ok).toBe(true);
    expect((await trialBalance(odb, tenantId)).balanced).toBe(true);
    expect((await reconcileInventory(odb, tenantId)).ok).toBe(true);
  });
});
