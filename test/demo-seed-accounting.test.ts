// بيانات «كايروس للمحاسبة» التجريبية: حياة حسابات كاملة بدفاتر متوازنة ومخزون مطابق.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { memberDatabase } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { listCheques } from "../src/core/services/accounting/cheques";
import { listInvoices } from "../src/core/services/accounting/documents";
import { listInstallmentPlans } from "../src/core/services/accounting/installments";
import { trialBalance, verifyAccounting } from "../src/core/services/accounting/reports";
import { monthlyPerformance } from "../src/core/services/accounting/statements";
import { listCashAccounts } from "../src/core/services/accounting/treasury";
import { reconcileInventory } from "../src/core/services/accounting/valuation";
import { seedDemoAccounting } from "../src/core/services/demo-seed-accounting";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let odb: Database;
let tenantId: string;
const today = new Date().toISOString().slice(0, 10);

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
    expect((await listCashAccounts(odb, tenantId)).find((b) => b.currency === "USD")).toMatchObject({ foreignBalance: "100.0000" });
    const perf = await monthlyPerformance(odb, tenantId, 6, today);
    expect(perf.filter((m) => Number(m.sales) > 0).length).toBeGreaterThanOrEqual(4);
  });

  it("leaves balanced books and inventory that matches the ledger", async () => {
    expect((await verifyAccounting(odb, tenantId)).ok).toBe(true);
    expect((await trialBalance(odb, tenantId)).balanced).toBe(true);
    expect((await reconcileInventory(odb, tenantId)).ok).toBe(true);
  });
});
