// منظومة المستودعات الشاملة: كل ميزة على PostgreSQL حقيقي، تحت RLS، والدفتر متوازن في النهاية.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { getAbcAnalysis, getExpiringStock, getStockAging, listAuditEvents } from "../src/core/services/analytics";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import {
  createItemHold,
  createReservation,
  getAvailability,
  getOccupancy,
  listHolds,
  releaseItemHold,
  releaseReservation,
  setLocationCapacity,
  setLocationHold,
} from "../src/core/services/controls";
import { adminSetFeature, getEnabledFeatures } from "../src/core/services/features";
import {
  closeReceivingOrder,
  createReceivingOrder,
  createRma,
  getReceivingOrder,
  listRmas,
  processRmaLine,
  receiveAgainstOrder,
  suggestPutaway,
} from "../src/core/services/inbound";
import { getStockOnHand, issueStock, receiveStock, transferStock, verifyLedger } from "../src/core/services/inventory";
import { createLocation } from "../src/core/services/locations";
import {
  closeCycleCount,
  confirmPickLine,
  createCycleCount,
  createPickList,
  listCycleCounts,
  listPickLists,
  listShipments,
  receiveTransfer,
  shipTransfer,
  submitCountLine,
} from "../src/core/services/operations";
import { createTenant } from "../src/core/services/tenants";
import { FEATURE_IDS, OPT_IN_FEATURES } from "../src/core/features";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let tenantId: string;
let mdb: Database;
let other: { tenantId: string; mdb: Database };
const L: Record<string, string> = {};
let box: string; // صنف عادي
let glue: string; // صنف بتشغيلات وصلاحية

const isCode = (code: DomainError["code"]) => (e: unknown) => e instanceof DomainError && e.code === code;
const qtyAt = async (variantId: string, path: string, lot?: string) =>
  Number(
    (await getStockOnHand(mdb, tenantId, { variantId })).find((r) => r.locationPath === path && (lot === undefined || r.lotCode === lot))
      ?.quantity ?? 0,
  );

async function store(label: string) {
  const user = await createTestUser(db, label);
  const id = (await createTenant(db.app, { slug: `wms-${label}`, name: label, sectors: ["warehouse"], ownerUserId: user.id })).id;
  return { tenantId: id, mdb: memberDatabase(db.app, user.id, id) };
}

beforeAll(async () => {
  db = await createTestDb();
  ({ tenantId, mdb } = await store("main"));
  other = await store("other");
  const loc = async (code: string, kind: "warehouse" | "zone" | "shelf" | "bin", parent?: string) =>
    (L[code] = (await createLocation(mdb, tenantId, { code, name: code, kind, parentId: parent ? L[parent] : undefined })).id);
  await loc("MAIN", "warehouse");
  await loc("RCV", "zone", "MAIN");
  await loc("A1", "shelf", "MAIN");
  await loc("A2", "shelf", "MAIN");
  await loc("QRN", "zone", "MAIN");
  await loc("DMG", "zone", "MAIN");
  await loc("BR", "warehouse");
  await loc("B1", "shelf", "BR");
  const t1 = await createProductTemplate(mdb, tenantId, { sector: "warehouse", name: "كرتون", category: "تغليف", basePrice: 10, baseCost: 6 });
  box = (await createProductVariant(mdb, tenantId, { templateId: t1.id, sku: "BOX" })).id;
  const t2 = await createProductTemplate(mdb, tenantId, { sector: "warehouse", name: "لاصق", category: "كيماويات", unit: "liter", trackLot: true, basePrice: 40, baseCost: 25 });
  glue = (await createProductVariant(mdb, tenantId, { templateId: t2.id, sku: "GLUE" })).id;
});
afterAll(async () => {
  await db.close();
});

describe("tenant feature flags", () => {
  it("everything is enabled by default, and the app role cannot change flags", async () => {
    // كل الميزات مفتوحة افتراضياً عدا المقفلة حتى تفتحها الإدارة (المحاسبة)
    expect([...(await getEnabledFeatures(mdb, tenantId))].sort()).toEqual(FEATURE_IDS.filter((f) => !OPT_IN_FEATURES.has(f)).sort());
    await expect(
      withTenant(mdb, tenantId, (tx) => tx.query("INSERT INTO tenant_features (tenant_id, feature, enabled) VALUES ($1, 'picking', false)", [tenantId])),
    ).rejects.toSatisfy(isCode("PERMISSION_DENIED"));
  });

  it("the platform owner can lock a feature: the database itself then refuses its documents", async () => {
    await adminSetFeature(db.owner, tenantId, "reservations", false);
    expect((await getEnabledFeatures(mdb, tenantId)).has("reservations")).toBe(false);
    await expect(createReservation(mdb, tenantId, { variantId: box, quantity: 1, orderRef: "SO-X" })).rejects.toSatisfy(isCode("FEATURE_DISABLED"));
    // متجر آخر لا يتأثر
    expect((await getEnabledFeatures(other.mdb, other.tenantId)).has("reservations")).toBe(true);
    await adminSetFeature(db.owner, tenantId, "reservations", true);
    await expect(adminSetFeature(db.owner, tenantId, "teleport", false)).rejects.toSatisfy(isCode("VALIDATION"));
  });
});

describe("inbound: receiving orders, variance, putaway", () => {
  it("compares expected vs received per line, links movements to the order, and refuses after close", async () => {
    const { id } = await createReceivingOrder(mdb, tenantId, { reference: "PO-1", supplier: "مورد", lines: [{ variantId: box, expectedQty: 100 }, { variantId: glue, expectedQty: 20 }] });
    await receiveAgainstOrder(mdb, tenantId, { orderId: id, variantId: box, locationId: L.RCV as string, quantity: 60, idempotencyKey: "po1-a" });
    await receiveAgainstOrder(mdb, tenantId, { orderId: id, variantId: box, locationId: L.RCV as string, quantity: 60, idempotencyKey: "po1-a" }); // إعادة الإرسال لا تكرر
    await receiveAgainstOrder(mdb, tenantId, { orderId: id, variantId: box, locationId: L.RCV as string, quantity: 30 });
    await receiveAgainstOrder(mdb, tenantId, { orderId: id, variantId: glue, locationId: L.RCV as string, quantity: 10, lotCode: "L-OLD", expiresOn: "2027-01-31" });
    await receiveAgainstOrder(mdb, tenantId, { orderId: id, variantId: glue, locationId: L.RCV as string, quantity: 12, lotCode: "L-NEW", expiresOn: "2027-09-30" });
    const order = await getReceivingOrder(mdb, tenantId, id);
    expect(order?.lines.find((l) => l.sku === "BOX")).toMatchObject({ expected: 100, received: 90, variance: -10 });
    expect(order?.lines.find((l) => l.sku === "GLUE")).toMatchObject({ expected: 20, received: 22, variance: 2 });
    const docs = await withTenant(mdb, tenantId, async (tx) => (await tx.query("SELECT count(*)::int AS n FROM stock_movements WHERE document_type = 'receiving' AND document_id = $1", [id])).rows[0]);
    expect(docs).toEqual({ n: 4 });
    await closeReceivingOrder(mdb, tenantId, id);
    await expect(receiveAgainstOrder(mdb, tenantId, { orderId: id, variantId: box, locationId: L.RCV as string, quantity: 1 })).rejects.toSatisfy(isCode("VALIDATION"));
  });

  it("suggests the shelf already holding the item, then the freest shelf within capacity", async () => {
    await transferStock(mdb, tenantId, { variantId: box, fromLocationId: L.RCV as string, toLocationId: L.A1 as string, quantity: 40 });
    await setLocationCapacity(mdb, tenantId, L.A1 as string, 50);
    await setLocationCapacity(mdb, tenantId, L.A2 as string, 200);
    let s = await suggestPutaway(mdb, tenantId, { variantId: box, quantity: 5 });
    expect(s[0]).toMatchObject({ locationId: L.A1, reason: "same_item", sameItemQty: 40, free: 10 });
    s = await suggestPutaway(mdb, tenantId, { variantId: box, quantity: 30 }); // A1 لا يتسع
    expect(s.map((x) => x.locationId)).not.toContain(L.A1);
    expect(s[0]?.locationId).toBe(L.A2);
    const occ = (await getOccupancy(mdb, tenantId)).find((o) => o.locationId === L.A1);
    expect(occ).toMatchObject({ capacity: 50, used: 40, ratio: 0.8 });
  });
});

describe("quarantine", () => {
  it("a held location cannot ship or move stock out, but can receive; release restores it", async () => {
    await setLocationHold(mdb, tenantId, L.A1 as string, { onHold: true, reason: "فحص جودة" });
    await expect(issueStock(mdb, tenantId, { variantId: box, locationId: L.A1 as string, quantity: 1 })).rejects.toSatisfy(isCode("ON_HOLD"));
    await expect(transferStock(mdb, tenantId, { variantId: box, fromLocationId: L.A1 as string, toLocationId: L.A2 as string, quantity: 1 })).rejects.toSatisfy(isCode("ON_HOLD"));
    await receiveStock(mdb, tenantId, { variantId: box, locationId: L.A1 as string, quantity: 2 });
    expect((await listHolds(mdb, tenantId)).locations.map((l) => l.path)).toContain("MAIN/A1");
    await setLocationHold(mdb, tenantId, L.A1 as string, { onHold: false });
    await issueStock(mdb, tenantId, { variantId: box, locationId: L.A1 as string, quantity: 2 });
  });

  it("a lot hold blocks only that lot, anywhere, until released", async () => {
    const hold = await createItemHold(mdb, tenantId, { variantId: glue, lotCode: "L-OLD", reason: "شكوى جودة" });
    await expect(issueStock(mdb, tenantId, { variantId: glue, locationId: L.RCV as string, quantity: 1, lotCode: "L-OLD" })).rejects.toSatisfy(isCode("ON_HOLD"));
    await issueStock(mdb, tenantId, { variantId: glue, locationId: L.RCV as string, quantity: 1, lotCode: "L-NEW" });
    const held = (await getAvailability(mdb, tenantId)).find((a) => a.sku === "GLUE");
    expect(held).toMatchObject({ onHand: 21, held: 10, atp: 11 });
    await releaseItemHold(mdb, tenantId, hold.id);
    await expect(releaseItemHold(mdb, tenantId, hold.id)).rejects.toSatisfy(isCode("NOT_FOUND"));
  });
});

describe("reservations and available-to-promise", () => {
  it("reserves only what is available, protects it from other orders, and lets its own order ship", async () => {
    // BOX: RCV 50 + A1 40 = 90
    await expect(createReservation(mdb, tenantId, { variantId: box, quantity: 91, orderRef: "SO-1" })).rejects.toSatisfy(isCode("RESERVED"));
    const r = await createReservation(mdb, tenantId, { variantId: box, quantity: 80, orderRef: "SO-1", customer: "عميل" });
    expect((await getAvailability(mdb, tenantId)).find((a) => a.sku === "BOX")).toMatchObject({ onHand: 90, reserved: 80, atp: 10 });
    await expect(issueStock(mdb, tenantId, { variantId: box, locationId: L.RCV as string, quantity: 20, reference: "SO-9" })).rejects.toSatisfy(isCode("RESERVED"));
    await issueStock(mdb, tenantId, { variantId: box, locationId: L.RCV as string, quantity: 10, reference: "SO-9" }); // ضمن المتاح
    await issueStock(mdb, tenantId, { variantId: box, locationId: L.RCV as string, quantity: 30, reference: "SO-1" }); // طلبه المحجوز
    // نقص الرصيد الفعلي ما زال يُبلّغ كنقص، لا كحجز
    await expect(issueStock(mdb, tenantId, { variantId: box, locationId: L.RCV as string, quantity: 500 })).rejects.toSatisfy(isCode("INSUFFICIENT_STOCK"));
    await releaseReservation(mdb, tenantId, r.id);
  });
});

describe("inter-warehouse transfers (in transit)", () => {
  it("ships into «in transit», then receives at the destination — lot and expiry travel along", async () => {
    const { id } = await shipTransfer(mdb, tenantId, {
      reference: "TR-1",
      toLocationId: L.B1 as string,
      lines: [{ variantId: glue, fromLocationId: L.RCV as string, quantity: 4, lotCode: "L-NEW" }],
    });
    expect(await qtyAt(glue, "MAIN/RCV", "L-NEW")).toBe(7);
    const transit = await withTenant(mdb, tenantId, async (tx) =>
      (await tx.query<{ q: string }>("SELECT s.quantity::text AS q FROM stock_items s JOIN stock_locations l ON l.id = s.location_id WHERE l.kind = 'transit' AND s.variant_id = $1", [glue])).rows[0]?.q,
    );
    expect(Number(transit)).toBe(4);
    expect((await listShipments(mdb, tenantId))[0]).toMatchObject({ status: "in_transit", units: 4 });
    await receiveTransfer(mdb, tenantId, id);
    await expect(receiveTransfer(mdb, tenantId, id)).rejects.toSatisfy(isCode("VALIDATION"));
    const at = (await getStockOnHand(mdb, tenantId, { variantId: glue })).find((r) => r.locationPath === "BR/B1");
    expect(at).toMatchObject({ lotCode: "L-NEW", expiresOn: "2027-09-30", quantity: "4.0000" });
  });
});

describe("guided picking (FEFO / FIFO)", () => {
  it("FEFO takes the nearest expiry first, routes by shelf, and closing fulfils the order's reservation", async () => {
    await createReservation(mdb, tenantId, { variantId: glue, quantity: 12, orderRef: "SO-2" });
    const { id } = await createPickList(mdb, tenantId, { reference: "PK-1", orderRef: "SO-2", policy: "fefo", lines: [{ variantId: glue, quantity: 12 }] });
    const pick = (await listPickLists(mdb, tenantId)).find((p) => p.id === id);
    // L-OLD (ينتهي 2027-01) قبل L-NEW (2027-09)
    expect(pick?.lines.map((l) => [l.lotCode, l.quantity])).toEqual([
      ["L-OLD", 10],
      ["L-NEW", 2],
    ]);
    for (const line of pick?.lines ?? []) await confirmPickLine(mdb, tenantId, line.id);
    const done = (await listPickLists(mdb, tenantId)).find((p) => p.id === id);
    expect(done?.status).toBe("picked");
    const status = await withTenant(mdb, tenantId, async (tx) => (await tx.query<{ status: string }>("SELECT status FROM reservations WHERE order_ref = 'SO-2'")).rows[0]?.status);
    expect(status).toBe("fulfilled");
    expect(await confirmPickLine(mdb, tenantId, pick?.lines[0]?.id as string)).toEqual({ completed: true }); // تأكيد مكرر بلا أثر
  });

  it("refuses to pick quantity that is reserved for another order", async () => {
    await createReservation(mdb, tenantId, { variantId: box, quantity: 45, orderRef: "SO-3" });
    await expect(createPickList(mdb, tenantId, { reference: "PK-2", orderRef: "SO-4", policy: "fifo", lines: [{ variantId: box, quantity: 10 }] })).rejects.toSatisfy(isCode("INSUFFICIENT_STOCK"));
  });
});

describe("cycle counting", () => {
  it("snapshots a shelf, records counts, and closing posts only the differences through the ledger", async () => {
    const { id, lines } = await createCycleCount(mdb, tenantId, { reference: "CC-1", locationId: L.A1 as string });
    expect(lines).toBeGreaterThan(0);
    const cc = (await listCycleCounts(mdb, tenantId)).find((c) => c.id === id);
    const line = cc?.lines.find((l) => l.sku === "BOX");
    expect(line?.expected).toBe(40);
    await submitCountLine(mdb, tenantId, line?.id as string, 37);
    const result = await closeCycleCount(mdb, tenantId, id);
    expect(result).toEqual({ counted: 1, adjusted: 1, netVariance: -3 });
    expect(await qtyAt(box, "MAIN/A1")).toBe(37);
    await expect(submitCountLine(mdb, tenantId, line?.id as string, 1)).rejects.toSatisfy(isCode("VALIDATION"));
  });
});

describe("returns (RMA) with sorting", () => {
  it("restocks good items, quarantines doubtful ones, and isolates damaged ones in a held location", async () => {
    await setLocationHold(mdb, tenantId, L.QRN as string, { onHold: true, reason: "حجر المرتجعات" });
    await setLocationHold(mdb, tenantId, L.DMG as string, { onHold: true, reason: "بضاعة تالفة" });
    const { id } = await createRma(mdb, tenantId, {
      reference: "RMA-1",
      customer: "عميل",
      lines: [
        { variantId: box, quantity: 3 },
        { variantId: box, quantity: 2 },
        { variantId: box, quantity: 1 },
      ],
    });
    const rma = (await listRmas(mdb, tenantId)).find((r) => r.id === id);
    const [a, b, c] = rma?.lines ?? [];
    await processRmaLine(mdb, tenantId, { lineId: a?.id as string, disposition: "restock", locationId: L.A2 });
    await processRmaLine(mdb, tenantId, { lineId: b?.id as string, disposition: "quarantine" });
    await processRmaLine(mdb, tenantId, { lineId: c?.id as string, disposition: "scrap" });
    await expect(processRmaLine(mdb, tenantId, { lineId: a?.id as string, disposition: "restock", locationId: L.A2 })).rejects.toSatisfy(isCode("VALIDATION"));
    expect([await qtyAt(box, "MAIN/A2"), await qtyAt(box, "MAIN/QRN"), await qtyAt(box, "MAIN/DMG")]).toEqual([3, 2, 1]);
    expect((await listRmas(mdb, tenantId)).find((r) => r.id === id)?.status).toBe("closed");
    await expect(issueStock(mdb, tenantId, { variantId: box, locationId: L.DMG as string, quantity: 1 })).rejects.toSatisfy(isCode("ON_HOLD"));
  });
});

describe("analytics and audit", () => {
  it("ages stock into buckets, classifies ABC by issued value, lists expiring lots", async () => {
    const aging = await getStockAging(mdb, tenantId, new Date(Date.now() + 100 * 86_400_000)); // بعد 100 يوم
    expect(aging.buckets["90+"].cards).toBeGreaterThan(0);
    expect(aging.buckets["0-30"].cards).toBe(0);
    const abc = await getAbcAnalysis(mdb, tenantId);
    expect(abc[0]).toMatchObject({ klass: "A" });
    expect(abc.reduce((n, r) => n + r.share, 0)).toBeCloseTo(1, 5);
    const expiring = await getExpiringStock(mdb, tenantId, 3650);
    expect(expiring.every((e, i, arr) => i === 0 || arr[i - 1]!.expiresOn <= e.expiresOn)).toBe(true);
  });

  it("records every change with its actor, append-only, isolated per store", async () => {
    const events = await listAuditEvents(mdb, tenantId, { limit: 500 });
    expect(events.some((e) => e.entity === "stock_movements" && e.action === "insert")).toBe(true);
    expect(events.some((e) => e.entity === "tenant_features")).toBe(true);
    expect(events.some((e) => e.entity === "reservations" && e.action === "update")).toBe(true);
    expect(events.find((e) => e.entity === "receiving_orders")?.actor).toBeTruthy();
    await expect(withTenant(mdb, tenantId, (tx) => tx.query("DELETE FROM audit_events"))).rejects.toBeInstanceOf(DomainError);
    expect(await listAuditEvents(other.mdb, other.tenantId)).toEqual(
      (await listAuditEvents(other.mdb, other.tenantId)).filter((e) => e.entity !== "receiving_orders"),
    );
    // المتجر الآخر لا يرى مستندات هذا المتجر
    const leaked = await withTenant(other.mdb, other.tenantId, async (tx) => (await tx.query("SELECT 1 FROM receiving_orders UNION ALL SELECT 1 FROM reservations UNION ALL SELECT 1 FROM shipments")).rows);
    expect(leaked).toEqual([]);
  });

  it("the ledger is still perfectly balanced after every operation", async () => {
    expect(await verifyLedger(mdb, tenantId)).toEqual([]);
  });
});
