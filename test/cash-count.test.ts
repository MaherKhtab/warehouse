// جرد الصندوق: الفرق بين الدرج والدفتر سند واحد، والمطابق بلا قيد، والرصيد المتغيّر أثناء العدّ يُرفض.
import { zonedDay } from "../src/core/time";
import { afterAll, beforeAll, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { listAccounts } from "../src/core/services/accounting/accounts";
import { countCash } from "../src/core/services/accounting/cash-count";
import { postVoucher } from "../src/core/services/accounting/documents";
import { trialBalance, verifyAccounting } from "../src/core/services/accounting/reports";
import { createCashAccount, listCashAccounts, postCashTransfer } from "../src/core/services/accounting/treasury";
import { addMemberByEmail } from "../src/core/services/memberships";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let odb: Database;
let sdb: Database;
let tenantId: string;
let cash: string;
const today = zonedDay(new Date());
const balance = async (id: string) => {
  const b = (await listCashAccounts(odb, tenantId)).find((x) => x.accountId === id)!;
  return b.foreignBalance ?? b.baseBalance;
};
const key = async (k: string) => (await listAccounts(odb, tenantId)).find((a) => a.systemKey === k)!;

beforeAll(async () => {
  db = await createTestDb();
  const [o, s] = await Promise.all([createTestUser(db, "owner"), createTestUser(db, "staff")]);
  tenantId = (await createTenant(db.app, { slug: "count", name: "جرد", sectors: ["warehouse"], ownerUserId: o.id })).id;
  odb = memberDatabase(db.app, o.id, tenantId);
  await addMemberByEmail(odb, tenantId, s.email, "staff");
  sdb = memberDatabase(db.app, s.id, tenantId);
  cash = (await key("cash")).id;
  await postVoucher(odb, tenantId, { kind: "receipt", counterAccountId: (await key("capital")).id, cashAccountId: cash, amount: "1000" });
}, 60_000);
afterAll(async () => {
  await db.close();
});

it("a matching drawer posts nothing", async () => {
  const r = await countCash(odb, tenantId, { cashAccountId: cash, counted: "1000", expected: "1000.0000" });
  expect(r).toMatchObject({ difference: "0.0000", voucher: null });
});

it("a shortage and a surplus each become one voucher and the book equals the drawer", async () => {
  const short = await countCash(odb, tenantId, { cashAccountId: cash, counted: "985.5" });
  expect(short.difference).toBe("-14.5000");
  expect(short.voucher).toMatchObject({ kind: "payment", amount: "14.5000" });
  expect(await balance(cash)).toBe("985.5000");
  expect((await key("general_expense")).balance).toBe("14.5000");

  const over = await countCash(odb, tenantId, { cashAccountId: cash, counted: "990" });
  expect(over.voucher).toMatchObject({ kind: "receipt", amount: "4.5000" });
  expect(await balance(cash)).toBe("990.0000");
});

it("refuses when the book moved while counting, on negative counts, and for staff", async () => {
  await expect(countCash(odb, tenantId, { cashAccountId: cash, counted: "900", expected: "985.5" })).rejects.toThrow("تغيّر رصيد الصندوق");
  await expect(countCash(odb, tenantId, { cashAccountId: cash, counted: "-1" })).rejects.toBeInstanceOf(DomainError);
  await expect(countCash(sdb, tenantId, { cashAccountId: cash, counted: "900" })).rejects.toBeInstanceOf(DomainError);
  expect(await balance(cash)).toBe("990.0000");
});

it("counts a dollar drawer in dollars, and the books stay balanced", async () => {
  const usd = (await createCashAccount(odb, tenantId, { name: "صندوق الدولار", kind: "cash", currency: "USD" })).id;
  await postCashTransfer(odb, tenantId, { fromAccountId: cash, toAccountId: usd, fromAmount: "500", toAmount: "5", date: today });
  const r = await countCash(odb, tenantId, { cashAccountId: usd, counted: "4" });
  expect(r).toMatchObject({ currency: "USD", difference: "-1.0000" });
  expect(await balance(usd)).toBe("4.0000");
  expect((await verifyAccounting(odb, tenantId)).ok).toBe(true);
  expect((await trialBalance(odb, tenantId)).balanced).toBe(true);
});
