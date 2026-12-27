// تجميع وتفكيك الأطقم: عملية مركّبة ذرية عبر دفتر القيد المزدوج.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import {
  getStockOnHand,
  listMovements,
  receiveStock,
  reverseMovement,
  verifyLedger,
} from "../src/core/services/inventory";
import {
  assembleKit,
  disassembleKit,
  listKitCandidates,
  listKitComponents,
  removeKitComponent,
  setKitComponent,
} from "../src/core/services/kits";
import { createLocation } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, setPlan, type TestDb } from "./helpers/db";

let db: TestDb;
let mdb: Database;
let tenantId: string;
let shelfA: string;
let shelfB: string;
let kit: string; // طقم مفكات
let screwdriver: string;
let bitSet: string;
let cable: string; // عشري (متر)

const isCode = (code: DomainError["code"]) => (e: unknown) => e instanceof DomainError && e.code === code;

async function qty(variantId: string, locationId: string): Promise<string> {
  return (await getStockOnHand(mdb, tenantId, { variantId, locationId }))[0]?.quantity ?? "0";
}

beforeAll(async () => {
  db = await createTestDb();
  const owner = await createTestUser(db, "owner");
  tenantId = (await createTenant(db.app, { slug: "kits", name: "أطقم", sectors: ["tools"], ownerUserId: owner.id })).id;
  await setPlan(db, tenantId, "pro"); // التجميع ميزة Pro
  mdb = memberDatabase(db.app, owner.id, tenantId);
  const wh = await createLocation(mdb, tenantId, { code: "WH1", name: "رئيسي", kind: "warehouse" });
  shelfA = (await createLocation(mdb, tenantId, { code: "A", name: "A", kind: "shelf", parentId: wh.id })).id;
  shelfB = (await createLocation(mdb, tenantId, { code: "B", name: "B", kind: "shelf", parentId: wh.id })).id;

  const kitT = await createProductTemplate(mdb, tenantId, { sector: "tools", name: "طقم مفكات", unit: "set", isKit: true });
  kit = (await createProductVariant(mdb, tenantId, { templateId: kitT.id, sku: "KIT-SD" })).id;
  const sdT = await createProductTemplate(mdb, tenantId, { sector: "tools", name: "مفك" });
  screwdriver = (await createProductVariant(mdb, tenantId, { templateId: sdT.id, sku: "SD-1" })).id;
  const bitT = await createProductTemplate(mdb, tenantId, { sector: "tools", name: "رؤوس" });
  bitSet = (await createProductVariant(mdb, tenantId, { templateId: bitT.id, sku: "BIT-1" })).id;
  const cableT = await createProductTemplate(mdb, tenantId, { sector: "tools", name: "كابل", unit: "meter" });
  cable = (await createProductVariant(mdb, tenantId, { templateId: cableT.id, sku: "CBL-1" })).id;

  // الطقم = 2 مفك + 1 رؤوس + 1.5 متر كابل
  await setKitComponent(mdb, tenantId, kit, screwdriver, 2);
  await setKitComponent(mdb, tenantId, kit, bitSet, 1);
  await setKitComponent(mdb, tenantId, kit, cable, "1.5");
});
afterAll(async () => {
  await db.close();
});

describe("kit components", () => {
  it("lists components and candidates (no kits, no tracked items)", async () => {
    expect((await listKitComponents(mdb, tenantId, kit)).map((c) => [c.sku, c.quantity])).toEqual([
      ["BIT-1", "1.0000"],
      ["CBL-1", "1.5000"],
      ["SD-1", "2.0000"],
    ]);
    const candidates = (await listKitCandidates(mdb, tenantId)).map((c) => c.sku);
    expect(candidates).toContain("SD-1");
    expect(candidates).not.toContain("KIT-SD");
  });

  it("enforces kit rules in the database", async () => {
    // الطقم كمكوّن لنفسه أو لغيره (تداخل)
    await expect(setKitComponent(mdb, tenantId, screwdriver, bitSet, 1)).rejects.toSatisfy(isCode("KIT_RULE"));
    const kit2T = await createProductTemplate(mdb, tenantId, { sector: "tools", name: "طقم 2", isKit: true });
    const kit2 = (await createProductVariant(mdb, tenantId, { templateId: kit2T.id, sku: "KIT-2" })).id;
    await expect(setKitComponent(mdb, tenantId, kit2, kit, 1)).rejects.toSatisfy(isCode("KIT_RULE"));
    // كمية عشرية لمكوّن غير عشري
    await expect(setKitComponent(mdb, tenantId, kit2, screwdriver, "0.5")).rejects.toSatisfy(isCode("TRACKING_VIOLATION"));
    // طقم بلا مكونات لا يُجمّع
    await expect(
      assembleKit(mdb, tenantId, { kitVariantId: kit2, quantity: 1, sourceLocationId: shelfA, targetLocationId: shelfA }),
    ).rejects.toSatisfy(isCode("KIT_RULE"));
  });

  it("updates and removes components", async () => {
    const kit3T = await createProductTemplate(mdb, tenantId, { sector: "tools", name: "طقم 3", isKit: true });
    const kit3 = (await createProductVariant(mdb, tenantId, { templateId: kit3T.id, sku: "KIT-3" })).id;
    await setKitComponent(mdb, tenantId, kit3, screwdriver, 1);
    await setKitComponent(mdb, tenantId, kit3, screwdriver, 4); // تحديث لا تكرار
    expect((await listKitComponents(mdb, tenantId, kit3)).map((c) => c.quantity)).toEqual(["4.0000"]);
    await removeKitComponent(mdb, tenantId, kit3, screwdriver);
    expect(await listKitComponents(mdb, tenantId, kit3)).toEqual([]);
  });
});

describe("assembly and disassembly", () => {
  it("rejects the whole assembly (W0001) when any component is short, recording nothing", async () => {
    await receiveStock(mdb, tenantId, { variantId: screwdriver, locationId: shelfA, quantity: 10 });
    await receiveStock(mdb, tenantId, { variantId: bitSet, locationId: shelfA, quantity: 10 });
    await receiveStock(mdb, tenantId, { variantId: cable, locationId: shelfA, quantity: "4" }); // يكفي لطقمين فقط
    const before = (await listMovements(mdb, tenantId)).length;

    const error = await assembleKit(mdb, tenantId, {
      kitVariantId: kit,
      quantity: 3,
      sourceLocationId: shelfA,
      targetLocationId: shelfB,
    }).catch((e: unknown) => e);
    expect(error).toSatisfy(isCode("INSUFFICIENT_STOCK"));
    expect(String((error as Error).message)).toContain("CBL-1 (need 4.5");

    expect((await listMovements(mdb, tenantId)).length).toBe(before);
    expect(await qty(screwdriver, shelfA)).toBe("10.0000"); // لم يُستهلك شيء
  });

  it("assembles atomically: consumes components and produces kits through the ledger", async () => {
    const result = await assembleKit(mdb, tenantId, {
      kitVariantId: kit,
      quantity: 2,
      sourceLocationId: shelfA,
      targetLocationId: shelfB,
      reference: "WO-1",
    });
    expect(result.legs).toBe(4); // 3 مكونات + الطقم
    expect(await qty(screwdriver, shelfA)).toBe("6.0000");
    expect(await qty(bitSet, shelfA)).toBe("8.0000");
    expect(await qty(cable, shelfA)).toBe("1.0000");
    expect(await qty(kit, shelfB)).toBe("2.0000");

    const legs = (await listMovements(mdb, tenantId)).filter((m) => m.operationId === result.operationId);
    expect(legs.every((m) => m.type === "assembly" && m.reference === "WO-1")).toBe(true);
    expect(await verifyLedger(mdb, tenantId)).toEqual([]);

    // مجموع كل نسخة عبر كل المواقع (بما فيها موقع التجميع الافتراضي) = صفر
    const net = await withTenant(mdb, tenantId, async (tx) =>
      (await tx.query<{ n: string }>("SELECT count(*)::text AS n FROM (SELECT variant_id FROM stock_items GROUP BY variant_id HAVING sum(quantity) <> 0) x")).rows[0]?.n,
    );
    expect(net).toBe("0");
  });

  it("is idempotent with the same key", async () => {
    await receiveStock(mdb, tenantId, { variantId: cable, locationId: shelfA, quantity: "3" }); // الكابل: 1 → 4
    const input = { kitVariantId: kit, quantity: 1, sourceLocationId: shelfA, targetLocationId: shelfB, idempotencyKey: "assy-1" };
    const first = await assembleKit(mdb, tenantId, input);
    const replay = await assembleKit(mdb, tenantId, input);
    expect(replay.operationId).toBe(first.operationId);
    expect(await qty(kit, shelfB)).toBe("3.0000");
    expect(await qty(cable, shelfA)).toBe("2.5000"); // استُهلك 1.5 مرة واحدة فقط
  });

  it("disassembles back to components with the defined ratios", async () => {
    await disassembleKit(mdb, tenantId, { kitVariantId: kit, quantity: 1, sourceLocationId: shelfB, targetLocationId: shelfA });
    expect(await qty(kit, shelfB)).toBe("2.0000");
    expect(await qty(screwdriver, shelfA)).toBe("6.0000"); // 4 + 2
    expect(await qty(cable, shelfA)).toBe("4.0000"); // 2.5 + 1.5
    await expect(
      disassembleKit(mdb, tenantId, { kitVariantId: kit, quantity: 9, sourceLocationId: shelfB, targetLocationId: shelfA }),
    ).rejects.toSatisfy(isCode("INSUFFICIENT_STOCK"));
    expect(await verifyLedger(mdb, tenantId)).toEqual([]);
  });

  it("a single leg of an operation cannot be reversed alone", async () => {
    const leg = (await listMovements(mdb, tenantId)).find((m) => m.operationId !== null);
    if (!leg) throw new Error("no operation leg");
    await expect(reverseMovement(mdb, tenantId, leg.id, { reason: "x" })).rejects.toSatisfy(isCode("OPERATION_LEG"));
  });

  it("the app role cannot forge operations or assembly movements directly", async () => {
    await expect(
      withTenant(mdb, tenantId, (tx) =>
        tx.query(
          `INSERT INTO stock_operations (tenant_id, kind, kit_variant_id, quantity, source_location_id, target_location_id)
           VALUES ($1, 'assembly', $2, 1, $3, $3)`,
          [tenantId, kit, shelfA],
        ),
      ),
    ).rejects.toSatisfy(isCode("PERMISSION_DENIED"));
    await expect(
      withTenant(mdb, tenantId, (tx) =>
        tx.query(
          `INSERT INTO stock_movements (tenant_id, movement_type, variant_id, from_location_id, to_location_id, quantity)
           VALUES ($1, 'assembly', $2, $3, $4, 1)`,
          [tenantId, kit, shelfA, shelfB],
        ),
      ),
    ).rejects.toMatchObject({ code: "VALIDATION", details: { database: expect.stringMatching(/operation_link|check constraint/) } });
  });

  it("operations are isolated per store", async () => {
    const other = await createTestUser(db, "other");
    const otherTenant = (await createTenant(db.app, { slug: "kits-b", name: "ب", sectors: ["tools"], ownerUserId: other.id })).id;
    const otherDb = memberDatabase(db.app, other.id, otherTenant);
    await expect(
      assembleKit(otherDb, otherTenant, { kitVariantId: kit, quantity: 1, sourceLocationId: shelfA, targetLocationId: shelfB }),
    ).rejects.toSatisfy(isCode("KIT_RULE")); // الطقم غير مرئي في متجر آخر
    const ops = await withTenant(otherDb, otherTenant, async (tx) => (await tx.query("SELECT 1 FROM stock_operations")).rows);
    expect(ops).toEqual([]);
  });
});
