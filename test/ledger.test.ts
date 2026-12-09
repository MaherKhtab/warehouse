// القيد المزدوج: كل حركة تُحدّث طرفين ذرياً، الأرصدة لا تُعدَّل مباشرة، الدفتر غير قابل للتعديل.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { withTenant } from "../src/core/db/tenant-context";
import {
  getStockOnHand,
  issueStock,
  receiveStock,
  recordCount,
  recordMovement,
  reverseMovement,
  transferStock,
  verifyLedger,
} from "../src/core/services/inventory";
import { createTestDb, type TestDb } from "./helpers/db";
import { seedProduct, seedStore, shirtTemplate, toolTemplate } from "./helpers/fixtures";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.close();
});

async function expectDomainError(p: Promise<unknown>, code: DomainError["code"]) {
  await expect(p).rejects.toSatisfy((e: unknown) => e instanceof DomainError && e.code === code);
}

/** مجموع الأرصدة لنسخة عبر كل المواقع (فيزيائية + افتراضية) — يجب أن يكون صفراً. */
async function netBalance(tenantId: string, variantId: string): Promise<number> {
  return withTenant(db.app, tenantId, async (tx) => {
    const { rows } = await tx.query<{ net: string }>(
      "SELECT coalesce(sum(quantity), 0)::text AS net FROM stock_items WHERE variant_id = $1",
      [variantId],
    );
    return Number(rows[0]?.net);
  });
}

describe("double-entry stock ledger", () => {
  it("receipt, transfer and issue update both legs and keep net balance at zero", async () => {
    const s = await seedStore(db.app);
    const { variant } = await seedProduct(db.app, s.tenant.id, shirtTemplate, {
      sku: "SH-1",
      attributes: { size: "M", color: "أبيض" },
    });

    const r = await receiveStock(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfA.id, quantity: 10 });
    expect(r.balances.to.quantity).toBe("10.0000");
    expect(r.balances.from.quantity).toBe("-10.0000"); // موقع المورد الافتراضي

    const t = await transferStock(db.app, s.tenant.id, {
      variantId: variant.id,
      fromLocationId: s.shelfA.id,
      toLocationId: s.shelfB.id,
      quantity: 4,
    });
    expect(t.balances.from.quantity).toBe("6.0000");
    expect(t.balances.to.quantity).toBe("4.0000");

    await issueStock(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfB.id, quantity: 3 });

    const onHand = await getStockOnHand(db.app, s.tenant.id, { variantId: variant.id });
    expect(onHand.map((x) => [x.locationPath, x.quantity])).toEqual([
      ["WH1/A", "6.0000"],
      ["WH1/B", "1.0000"],
    ]);
    expect(await netBalance(s.tenant.id, variant.id)).toBe(0);
    expect(await verifyLedger(db.app, s.tenant.id)).toEqual([]);
  });

  it("rejects issuing more than on hand and rolls back the whole transaction", async () => {
    const s = await seedStore(db.app);
    const { variant } = await seedProduct(db.app, s.tenant.id, toolTemplate, { sku: "SCR-1" });
    await receiveStock(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfA.id, quantity: 2 });

    await expectDomainError(
      issueStock(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfA.id, quantity: 5 }),
      "INSUFFICIENT_STOCK",
    );

    const movements = await withTenant(db.app, s.tenant.id, async (tx) =>
      (await tx.query("SELECT id FROM stock_movements WHERE variant_id = $1", [variant.id])).rows,
    );
    expect(movements).toHaveLength(1); // الحركة الفاشلة لم تُحفظ
    expect((await getStockOnHand(db.app, s.tenant.id, { variantId: variant.id }))[0]?.quantity).toBe("2.0000");
  });

  it("multiple movements in one transaction succeed or fail together", async () => {
    const s = await seedStore(db.app);
    const { variant } = await seedProduct(db.app, s.tenant.id, toolTemplate, { sku: "SCR-2" });
    const { postMovement } = await import("../src/core/services/inventory");
    const { getVirtualLocationId } = await import("../src/core/services/locations");

    await expect(
      withTenant(db.app, s.tenant.id, async (tx) => {
        const supplier = await getVirtualLocationId(tx, "supplier");
        await postMovement(tx, s.tenant.id, {
          type: "receipt",
          variantId: variant.id,
          fromLocationId: supplier,
          toLocationId: s.shelfA.id,
          quantity: 5,
        });
        // الحركة الثانية تفشل (رصيد B صفر) → تُلغى الأولى أيضاً
        await postMovement(tx, s.tenant.id, {
          type: "transfer",
          variantId: variant.id,
          fromLocationId: s.shelfB.id,
          toLocationId: s.shelfA.id,
          quantity: 1,
        });
      }),
    ).rejects.toBeInstanceOf(DomainError);
    expect(await getStockOnHand(db.app, s.tenant.id, { variantId: variant.id })).toEqual([]);
  });

  it("forbids direct balance edits: no privilege for the app role, trigger guard even for the owner", async () => {
    const s = await seedStore(db.app);
    const { variant } = await seedProduct(db.app, s.tenant.id, toolTemplate, { sku: "SCR-3" });
    await receiveStock(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfA.id, quantity: 1 });

    await expectDomainError(
      withTenant(db.app, s.tenant.id, (tx) => tx.query("UPDATE stock_items SET quantity = 999")),
      "PERMISSION_DENIED",
    );
    await expectDomainError(
      withTenant(db.app, s.tenant.id, (tx) =>
        tx.query("INSERT INTO stock_items (tenant_id, variant_id, location_id, quantity) VALUES ($1, $2, $3, 50)", [
          s.tenant.id,
          variant.id,
          s.shelfB.id,
        ]),
      ),
      "PERMISSION_DENIED",
    );
    // حتى المالك (Superuser في الاختبار) يُمنع بواسطة trigger
    await expectDomainError(
      withTenant(db.owner, s.tenant.id, (tx) => tx.query("UPDATE stock_items SET quantity = 999")),
      "DIRECT_BALANCE_WRITE",
    );
  });

  it("keeps the ledger append-only; corrections are reversals (once only)", async () => {
    const s = await seedStore(db.app);
    const { variant } = await seedProduct(db.app, s.tenant.id, toolTemplate, { sku: "SCR-4" });
    const r = await receiveStock(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfA.id, quantity: 7 });

    await expectDomainError(
      withTenant(db.app, s.tenant.id, (tx) => tx.query("UPDATE stock_movements SET quantity = 1")),
      "PERMISSION_DENIED",
    );
    await expectDomainError(
      withTenant(db.owner, s.tenant.id, (tx) => tx.query("DELETE FROM stock_movements")),
      "LEDGER_IMMUTABLE",
    );

    const rev = await reverseMovement(db.app, s.tenant.id, r.movement.id, { reason: "إدخال خاطئ" });
    expect(rev.movement.type).toBe("reversal");
    expect(rev.balances.from.quantity).toBe("0.0000");
    await expectDomainError(
      reverseMovement(db.app, s.tenant.id, r.movement.id, { reason: "مكرر" }),
      "ALREADY_EXISTS",
    );
    expect(await verifyLedger(db.app, s.tenant.id)).toEqual([]);
  });

  it("is idempotent for offline replays with the same idempotency key", async () => {
    const s = await seedStore(db.app);
    const { variant } = await seedProduct(db.app, s.tenant.id, toolTemplate, { sku: "SCR-5" });
    const input = { variantId: variant.id, locationId: s.shelfA.id, quantity: 3, idempotencyKey: "device-1:42" };

    const first = await receiveStock(db.app, s.tenant.id, input);
    const replay = await receiveStock(db.app, s.tenant.id, input);
    expect(first.duplicate).toBe(false);
    expect(replay.duplicate).toBe(true);
    expect(replay.movement.id).toBe(first.movement.id);
    expect(replay.balances.to.quantity).toBe("3.0000");
  });

  it("stock count posts only the difference against the adjustment location", async () => {
    const s = await seedStore(db.app);
    const { variant } = await seedProduct(db.app, s.tenant.id, toolTemplate, { sku: "SCR-6" });
    await receiveStock(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfA.id, quantity: 10 });

    const shortage = await recordCount(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfA.id, counted: 8 });
    expect(shortage?.type).toBe("count");
    expect(shortage?.quantity).toBe("2.0000");
    expect(shortage?.fromLocationId).toBe(s.shelfA.id);

    expect(await recordCount(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfA.id, counted: 8 })).toBeNull();
    await recordCount(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfA.id, counted: 9 });

    expect((await getStockOnHand(db.app, s.tenant.id, { variantId: variant.id }))[0]?.quantity).toBe("9.0000");
    expect(await netBalance(s.tenant.id, variant.id)).toBe(0);
    expect(await verifyLedger(db.app, s.tenant.id)).toEqual([]);
  });

  it("enforces serial tracking: serial required, quantity 1, no duplicate serial in stock", async () => {
    const s = await seedStore(db.app);
    const { variant } = await seedProduct(
      db.app,
      s.tenant.id,
      { sector: "tools", name: "مثقاب كهربائي", trackSerial: true, attributes: { power_source: "electric", voltage: 220, warranty_months: 12 } },
      { sku: "DRL-1" },
    );
    await expectDomainError(
      receiveStock(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfA.id, quantity: 1 }),
      "TRACKING_VIOLATION",
    );
    await expectDomainError(
      receiveStock(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfA.id, quantity: 2, serialNumber: "SN-1" }),
      "TRACKING_VIOLATION",
    );
    await receiveStock(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfA.id, quantity: 1, serialNumber: "SN-1" });
    await expectDomainError(
      receiveStock(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfB.id, quantity: 1, serialNumber: "SN-1" }),
      "DUPLICATE_SERIAL",
    );
  });

  it("allows fractional quantities only for fractional units", async () => {
    const s = await seedStore(db.app);
    const cable = await seedProduct(
      db.app,
      s.tenant.id,
      { sector: "tools", name: "كابل كهربائي", unit: "meter", attributes: {} },
      { sku: "CBL-1", attributes: { size_mm: 2.5 } },
    );
    expect(cable.template.allowFractional).toBe(true);
    const r = await receiveStock(db.app, s.tenant.id, { variantId: cable.variant.id, locationId: s.shelfA.id, quantity: "12.75" });
    expect(r.balances.to.quantity).toBe("12.7500");

    const shirt = await seedProduct(db.app, s.tenant.id, shirtTemplate, { sku: "SH-F", attributes: { size: "L", color: "أسود" } });
    await expectDomainError(
      receiveStock(db.app, s.tenant.id, { variantId: shirt.variant.id, locationId: s.shelfA.id, quantity: 1.5 }),
      "TRACKING_VIOLATION",
    );
  });

  it("tracks lots with expiry for lot-tracked homeware", async () => {
    const s = await seedStore(db.app);
    const { variant } = await seedProduct(
      db.app,
      s.tenant.id,
      { sector: "homeware", name: "معطّر جو", trackLot: true, attributes: { material: "زجاج", shelf_life_days: 365 } },
      { sku: "AIR-1", attributes: { color: "شفاف" } },
    );
    await expectDomainError(
      receiveStock(db.app, s.tenant.id, { variantId: variant.id, locationId: s.shelfA.id, quantity: 5 }),
      "TRACKING_VIOLATION",
    );
    await receiveStock(db.app, s.tenant.id, {
      variantId: variant.id, locationId: s.shelfA.id, quantity: 5, lotCode: "L-2026-01", expiresOn: "2027-06-30",
    });
    await receiveStock(db.app, s.tenant.id, {
      variantId: variant.id, locationId: s.shelfA.id, quantity: 3, lotCode: "L-2026-02", expiresOn: "2027-09-30",
    });
    const onHand = await getStockOnHand(db.app, s.tenant.id, { variantId: variant.id });
    expect(onHand.map((x) => [x.lotCode, x.quantity, x.expiresOn])).toEqual([
      ["L-2026-01", "5.0000", "2027-06-30"],
      ["L-2026-02", "3.0000", "2027-09-30"],
    ]);
  });

  it("rejects invalid quantities before touching the database", async () => {
    const s = await seedStore(db.app);
    const { variant } = await seedProduct(db.app, s.tenant.id, toolTemplate, { sku: "SCR-7" });
    for (const quantity of [0, -1, "abc", "1.12345"]) {
      await expectDomainError(
        recordMovement(db.app, s.tenant.id, {
          type: "transfer", variantId: variant.id, fromLocationId: s.shelfA.id, toLocationId: s.shelfB.id, quantity,
        }),
        "VALIDATION",
      );
    }
  });
});
