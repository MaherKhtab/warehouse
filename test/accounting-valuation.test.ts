// محرك التقييم (0019): كل حركة مخزون تُقيَّم بالمتوسط المرجّح ويُرحَّل قيدها تلقائياً في المعاملة نفسها.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { listAccounts } from "../src/core/services/accounting/accounts";
import { getEntry, listEntries } from "../src/core/services/accounting/journal";
import { closePeriod } from "../src/core/services/accounting/periods";
import { trialBalance, verifyAccounting } from "../src/core/services/accounting/reports";
import { getItemCost, getMovementValuation, reconcileInventory } from "../src/core/services/accounting/valuation";
import { assignTemplateToClient, createClient } from "../src/core/services/billing3pl";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { issueStock, receiveStock, recordCount, recordMovement, returnFromCustomer, reverseMovement, transferStock } from "../src/core/services/inventory";
import { assembleKit, disassembleKit, setKitComponent } from "../src/core/services/kits";
import { createLocation, listLocations } from "../src/core/services/locations";
import { receiveTransfer, shipTransfer } from "../src/core/services/operations";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, setPlan, type TestDb } from "./helpers/db";

let db: TestDb;
let mdb: Database;
let tenantId: string;
let acc: Record<string, string>;
let wh1: string;
let shelfA: string;
let shelfB: string;
let wh2: string;
let scrap: string;
let supplier: string;
let item: string; // تكلفة الكتالوج 100

async function newVariant(sku: string, cost?: number, isKit = false): Promise<string> {
  const t = await createProductTemplate(mdb, tenantId, { sector: "warehouse", name: sku, baseCost: cost ?? 0, isKit });
  return (await createProductVariant(mdb, tenantId, { templateId: t.id, sku })).id;
}

/** أسطر قيد الحركة: [مفتاح الحساب، مدين، دائن، الفرع]. */
async function entryOf(movementId: string) {
  const v = await getMovementValuation(mdb, tenantId, movementId);
  if (!v?.entryId) return null;
  const e = (await getEntry(mdb, tenantId, v.entryId))!;
  const keyOf = Object.fromEntries(Object.entries(acc).map(([k, id]) => [id, k]));
  return { entry: e, lines: e.lines.map((l) => [keyOf[l.accountId], l.debit, l.credit, l.locationId]) };
}

async function expectReconciled() {
  const r = await reconcileInventory(mdb, tenantId);
  expect(r.itemsValue).toBe(r.ledgerValue);
  expect(r.ok).toBe(true);
  expect((await verifyAccounting(mdb, tenantId)).ok).toBe(true);
  expect((await trialBalance(mdb, tenantId)).balanced).toBe(true);
}

beforeAll(async () => {
  db = await createTestDb();
  const owner = await createTestUser(db, "owner");
  tenantId = (await createTenant(db.app, { slug: "valuation", name: "تقييم", sectors: ["warehouse"], ownerUserId: owner.id })).id;
  await setPlan(db, tenantId, "pro");
  mdb = memberDatabase(db.app, owner.id, tenantId);
  wh1 = (await createLocation(mdb, tenantId, { code: "WH1", name: "الفرع الأول", kind: "warehouse" })).id;
  shelfA = (await createLocation(mdb, tenantId, { code: "A", name: "A", kind: "shelf", parentId: wh1 })).id;
  shelfB = (await createLocation(mdb, tenantId, { code: "B", name: "B", kind: "shelf", parentId: wh1 })).id;
  wh2 = (await createLocation(mdb, tenantId, { code: "WH2", name: "الفرع الثاني", kind: "warehouse" })).id;
  const locations = await listLocations(mdb, tenantId);
  scrap = locations.find((l) => l.code === "SCRAP")!.id;
  supplier = locations.find((l) => l.kind === "supplier")!.id;
  const accounts = await listAccounts(mdb, tenantId);
  acc = Object.fromEntries(accounts.filter((a) => a.systemKey).map((a) => [a.systemKey as string, a.id]));
  item = await newVariant("ITEM", 100);
});
afterAll(async () => {
  await db.close();
});

describe("every store gets a scrap location", () => {
  it("«الإتلاف» is a virtual adjustment location; counts still use ADJUST", async () => {
    const locations = await listLocations(mdb, tenantId);
    const s = locations.find((l) => l.id === scrap)!;
    expect(s).toMatchObject({ kind: "adjustment", isVirtual: true, name: "الإتلاف" });
    expect(locations.filter((l) => l.kind === "adjustment").map((l) => l.code).sort()).toEqual(["ADJUST", "SCRAP"]);
  });
});

describe("weighted average cost and automatic entries", () => {
  it("a receipt at a given cost: inventory (branch) ← goods received not invoiced", async () => {
    const r = await receiveStock(mdb, tenantId, { variantId: item, locationId: shelfA, quantity: 10, unitCost: "120", reference: "GRN-1" });
    const e = await entryOf(r.movement.id);
    expect(e!.entry).toMatchObject({ source: "stock_movement", sourceId: r.movement.id, reference: "GRN-1", total: "1200.0000" });
    expect(e!.entry.memo).toBe("استلام · ITEM × 10");
    expect(e!.lines).toEqual([
      ["inventory", "1200.0000", "0.0000", wh1],
      ["grni", "0.0000", "1200.0000", null],
    ]);
    expect(await getItemCost(mdb, tenantId, item)).toMatchObject({ quantity: "10.0000", value: "1200.0000", averageCost: "120.0000" });
    await expectReconciled();
  });

  it("a second receipt moves the average; a receipt without cost uses the catalog cost", async () => {
    await receiveStock(mdb, tenantId, { variantId: item, locationId: shelfA, quantity: 10, unitCost: "150" });
    expect(await getItemCost(mdb, tenantId, item)).toMatchObject({ value: "2700.0000", averageCost: "135.0000" });
    const r = await receiveStock(mdb, tenantId, { variantId: item, locationId: shelfA, quantity: 5 });
    expect(await getMovementValuation(mdb, tenantId, r.movement.id)).toMatchObject({ amount: "500.0000", unitCost: "100.0000", costSource: "catalog" });
    expect(await getItemCost(mdb, tenantId, item)).toMatchObject({ quantity: "25.0000", value: "3200.0000", averageCost: "128.0000" });
  });

  it("a sale costs out at the average: cost of goods sold ← inventory", async () => {
    const r = await issueStock(mdb, tenantId, { variantId: item, locationId: shelfA, quantity: 5, reference: "INV-1" });
    expect((await entryOf(r.movement.id))!.lines).toEqual([
      ["cogs", "640.0000", "0.0000", null],
      ["inventory", "0.0000", "640.0000", wh1],
    ]);
    expect(await getItemCost(mdb, tenantId, item)).toMatchObject({ quantity: "20.0000", value: "2560.0000", averageCost: "128.0000" });
  });

  it("a customer return comes back at the average: inventory ← cost of goods sold", async () => {
    const r = await returnFromCustomer(mdb, tenantId, { variantId: item, locationId: shelfA, quantity: 2 });
    expect((await entryOf(r.movement.id))!.lines).toEqual([
      ["inventory", "256.0000", "0.0000", wh1],
      ["cogs", "0.0000", "256.0000", null],
    ]);
  });

  it("a return to the supplier: goods received not invoiced ← inventory", async () => {
    const r = await recordMovement(mdb, tenantId, { type: "return_out", variantId: item, fromLocationId: shelfA, toLocationId: supplier, quantity: 2 });
    expect((await entryOf(r.movement.id))!.lines).toEqual([
      ["grni", "256.0000", "0.0000", null],
      ["inventory", "0.0000", "256.0000", wh1],
    ]);
    expect(await getItemCost(mdb, tenantId, item)).toMatchObject({ quantity: "20.0000", value: "2560.0000" });
    await expectReconciled();
  });

  it("count gains and losses post to inventory gain / loss", async () => {
    const gain = await recordCount(mdb, tenantId, { variantId: item, locationId: shelfA, counted: 21 });
    expect((await entryOf(gain!.id))!.lines).toEqual([
      ["inventory", "128.0000", "0.0000", wh1],
      ["inventory_gain", "0.0000", "128.0000", null],
    ]);
    const loss = await recordCount(mdb, tenantId, { variantId: item, locationId: shelfA, counted: 19 });
    expect((await entryOf(loss!.id))!.lines).toEqual([
      ["inventory_loss", "256.0000", "0.0000", null],
      ["inventory", "0.0000", "256.0000", wh1],
    ]);
  });

  it("scrapping posts to scrap losses", async () => {
    const r = await recordMovement(mdb, tenantId, { type: "adjustment", variantId: item, fromLocationId: shelfA, toLocationId: scrap, quantity: 1 });
    const e = await entryOf(r.movement.id);
    expect(e!.entry.memo).toBe("إتلاف · ITEM × 1");
    expect(e!.lines).toEqual([
      ["scrap_loss", "128.0000", "0.0000", null],
      ["inventory", "0.0000", "128.0000", wh1],
    ]);
    expect(await getItemCost(mdb, tenantId, item)).toMatchObject({ quantity: "18.0000", value: "2304.0000" });
    await expectReconciled();
  });

  it("moving stock inside one branch posts nothing and keeps the cost", async () => {
    const r = await transferStock(mdb, tenantId, { variantId: item, fromLocationId: shelfA, toLocationId: shelfB, quantity: 3 });
    expect(await getMovementValuation(mdb, tenantId, r.movement.id)).toMatchObject({ amount: "384.0000", quantityDelta: "0.0000", entryId: null });
    expect(await getItemCost(mdb, tenantId, item)).toMatchObject({ quantity: "18.0000", value: "2304.0000" });
  });

  it("a branch transfer goes through goods in transit, branch by branch", async () => {
    const { id } = await shipTransfer(mdb, tenantId, { reference: "TR-1", toLocationId: wh2, lines: [{ variantId: item, fromLocationId: shelfB, quantity: 3 }] });
    const shipped = await listEntries(mdb, tenantId, { source: "stock_movement" });
    const out = (await getEntry(mdb, tenantId, shipped[0]!.id))!;
    expect(out.lines.map((l) => [l.accountId, l.debit, l.credit, l.locationId])).toEqual([
      [acc.inventory_transit, "384.0000", "0.0000", null],
      [acc.inventory, "0.0000", "384.0000", wh1],
    ]);
    await receiveTransfer(mdb, tenantId, id);
    const received = (await getEntry(mdb, tenantId, (await listEntries(mdb, tenantId, { source: "stock_movement" }))[0]!.id))!;
    expect(received.lines.map((l) => [l.accountId, l.debit, l.credit, l.locationId])).toEqual([
      [acc.inventory, "384.0000", "0.0000", wh2],
      [acc.inventory_transit, "0.0000", "384.0000", null],
    ]);
    // قيمة كل فرع على حدة من بُعد الفرع في الأسطر
    const byBranch = await withTenant(mdb, tenantId, async (tx) =>
      (await tx.query<{ location_id: string; v: string }>(
        `SELECT location_id, sum(debit - credit)::text AS v FROM acc_journal_lines WHERE account_id = $1 GROUP BY location_id`,
        [acc.inventory],
      )).rows);
    expect(Object.fromEntries(byBranch.map((r) => [r.location_id, r.v]))).toEqual({ [wh1]: "1920.0000", [wh2]: "384.0000" });
    await expectReconciled();
  });

  it("reversing a movement mirrors its value and its entry exactly", async () => {
    const r = await receiveStock(mdb, tenantId, { variantId: item, locationId: shelfA, quantity: 2, unitCost: "999" });
    const before = await getItemCost(mdb, tenantId, item);
    const rev = await reverseMovement(mdb, tenantId, r.movement.id, { reason: "خطأ" });
    expect((await entryOf(rev.movement.id))!.lines).toEqual([
      ["inventory", "0.0000", "1998.0000", wh1],
      ["grni", "1998.0000", "0.0000", null],
    ]);
    expect(await getMovementValuation(mdb, tenantId, rev.movement.id)).toMatchObject({ costSource: "reversal", amount: "1998.0000" });
    const after = await getItemCost(mdb, tenantId, item);
    expect(after).toMatchObject({ quantity: "18.0000", value: "2304.0000" });
    expect(before?.value).toBe("4302.0000");
    await expectReconciled();
  });
});

describe("kits keep value: assembly sums components, disassembly allocates the kit", () => {
  it("assembles and disassembles without creating or losing value", async () => {
    const screw = await newVariant("SCREW", 10);
    const handle = await newVariant("HANDLE", 30);
    const kit = await newVariant("KIT", 0, true);
    await setKitComponent(mdb, tenantId, kit, screw, 2);
    await setKitComponent(mdb, tenantId, kit, handle, 1);
    await receiveStock(mdb, tenantId, { variantId: screw, locationId: shelfA, quantity: 10, unitCost: "12" });
    await receiveStock(mdb, tenantId, { variantId: handle, locationId: shelfA, quantity: 5, unitCost: "30" });
    const entriesBefore = (await listEntries(mdb, tenantId, { limit: 500 })).length;

    await assembleKit(mdb, tenantId, { kitVariantId: kit, quantity: 3, sourceLocationId: shelfA, targetLocationId: shelfB });
    expect(await getItemCost(mdb, tenantId, kit)).toMatchObject({ quantity: "3.0000", value: "162.0000", averageCost: "54.0000" }); // 3 × (2×12 + 30)
    expect(await getItemCost(mdb, tenantId, screw)).toMatchObject({ quantity: "4.0000", value: "48.0000" });
    expect((await listEntries(mdb, tenantId, { limit: 500 })).length).toBe(entriesBefore); // الفرع نفسه: لا قيد

    await disassembleKit(mdb, tenantId, { kitVariantId: kit, quantity: 1, sourceLocationId: shelfB, targetLocationId: shelfA });
    // قيمة الطقم 54 توزَّع بأوزان الكتالوج 20 : 30 → 21.60 + 32.40
    expect(await getItemCost(mdb, tenantId, screw)).toMatchObject({ quantity: "6.0000", value: "69.6000" });
    expect(await getItemCost(mdb, tenantId, handle)).toMatchObject({ quantity: "3.0000", value: "92.4000" });
    expect(await getItemCost(mdb, tenantId, kit)).toMatchObject({ quantity: "2.0000", value: "108.0000" });
    await expectReconciled();
  });
});

describe("what the engine leaves alone", () => {
  it("3PL client goods are not the store's inventory", async () => {
    const c = await createClient(mdb, tenantId, { code: "ACME", name: "أكمي" });
    const t = await createProductTemplate(mdb, tenantId, { sector: "warehouse", name: "بضاعة عميل", baseCost: 50 });
    await assignTemplateToClient(mdb, tenantId, t.id, c.id);
    const v = (await createProductVariant(mdb, tenantId, { templateId: t.id, sku: "ACME-1" })).id;
    const r = await receiveStock(mdb, tenantId, { variantId: v, locationId: shelfA, quantity: 4 });
    expect(await getMovementValuation(mdb, tenantId, r.movement.id)).toBeNull();
    expect(await getItemCost(mdb, tenantId, v)).toBeNull();
  });

  it("a movement dated in a closed month still succeeds; its entry moves to the first open day", async () => {
    const now = new Date();
    const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 10));
    const lock = await closePeriod(mdb, tenantId, last.toISOString().slice(0, 7));
    const r = await receiveStock(mdb, tenantId, { variantId: item, locationId: shelfA, quantity: 1, unitCost: "128", occurredAt: last });
    const e = (await entryOf(r.movement.id))!.entry;
    const firstOpen = new Date(Date.parse(`${lock}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    expect(e).toMatchObject({ date: firstOpen, originalDate: last.toISOString().slice(0, 10) });
    await expectReconciled();
  });
});

describe("opening balances for stock that predates accounting", () => {
  it("values untracked stock at catalog cost in one opening entry, once", async () => {
    const legacy = await newVariant("LEGACY", 40);
    // حركة «قديمة» بلا تقييم: نعطّل المشغّل مؤقتاً كأنها سبقت الترحيل
    await withTenant(db.owner, tenantId, async (tx) => {
      await tx.query("ALTER TABLE stock_movements DISABLE TRIGGER stock_movements_valuation");
      await tx.query(
        `INSERT INTO stock_movements (tenant_id, movement_type, variant_id, from_location_id, to_location_id, quantity)
         VALUES ($1, 'receipt', $2, $3, $4, 7)`,
        [tenantId, legacy, supplier, wh2],
      );
      await tx.query("ALTER TABLE stock_movements ENABLE TRIGGER stock_movements_valuation");
    });
    expect((await reconcileInventory(mdb, tenantId)).ok).toBe(true); // لم يُقيَّم بعد: لا قيمة ولا قيد

    const post = () => withTenant(db.owner, tenantId, async (tx) =>
      (await tx.query<{ id: string | null }>("SELECT app.acc_post_opening_balances($1) AS id", [tenantId])).rows[0]!.id);
    const entryId = await post();
    const e = (await getEntry(mdb, tenantId, entryId!))!;
    expect(e).toMatchObject({ source: "opening", total: "280.0000" });
    expect(e.lines.map((l) => [l.accountId, l.debit, l.credit, l.locationId])).toEqual([
      [acc.inventory, "280.0000", "0.0000", wh2],
      [acc.opening_balance, "0.0000", "280.0000", null],
    ]);
    expect(await getItemCost(mdb, tenantId, legacy)).toMatchObject({ quantity: "7.0000", value: "280.0000" });
    expect(await post()).toBeNull(); // مرة واحدة
    await expectReconciled();
  });
});
