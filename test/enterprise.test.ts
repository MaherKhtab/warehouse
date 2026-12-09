// العمليات المؤسسية: كل ميزة على PostgreSQL حقيقي تحت RLS ودور التطبيق، والدفتر متوازن في النهاية.
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { layoutTower, RING, STATION_ORDER, type StationKey } from "../src/core/dashboard/tower-layout";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { assignTemplateToClient, createClient, issueStatement, listStatements, previewCharges, setBillingRates } from "../src/core/services/billing3pl";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import { createReservation } from "../src/core/services/controls";
import { adminSetFeature, getEnabledFeatures } from "../src/core/services/features";
import { createReceivingOrder, getReceivingOrder } from "../src/core/services/inbound";
import {
  apiDatabase,
  authenticateApiKey,
  createApiKey,
  createWebhook,
  dispatchWebhooks,
  importAsn,
  listApiKeys,
  listWebhooks,
  parseAsn,
  parseX12Asn,
  revokeApiKey,
  signWebhook,
  type FetchLike,
} from "../src/core/services/integrations";
import { getStockOnHand, receiveStock, recordMovement, transferStock, verifyLedger } from "../src/core/services/inventory";
import { createLocation } from "../src/core/services/locations";
import { addUom, breakdown, createLpn, listLpns, listUoms, moveLpn, toBaseQuantity } from "../src/core/services/lpn";
import { confirmPickLine, listPickLists } from "../src/core/services/operations";
import {
  buildSscc,
  chargeableWeight,
  createCarrier,
  createOutboundShipment,
  createWave,
  dispatchShipment,
  isValidSscc,
  listOutboundShipments,
  listPackingQueue,
  listWaveCandidates,
  listWaves,
  openPackage,
  packItem,
  quoteOrder,
  sealPackage,
} from "../src/core/services/outbound";
import {
  completeTask,
  createTask,
  generateReplenishmentTasks,
  getLaborReport,
  getSlottingPlan,
  listOpenTasks,
  listReplenishmentRules,
  nextTaskFor,
  pathAffinity,
  scheduleSlottingMove,
  setReplenishmentRule,
  startTask,
} from "../src/core/services/tasks";
import { createTenant } from "../src/core/services/tenants";
import { getTowerData } from "../src/core/services/tower";
import { advanceAppointment, createDockDoor, crossDock, listAppointments, listCrossDockOpportunities, scheduleAppointment } from "../src/core/services/yard";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let tenantId: string;
let mdb: Database;
let userId: string;
let worker2: { id: string; mdb: Database };
let other: { tenantId: string; mdb: Database };
const L: Record<string, string> = {};
let tape: string; // صنف سريع الحركة
let cup: string; // صنف ثانٍ
let tapeTemplate: string;

const isCode = (code: DomainError["code"]) => (e: unknown) => e instanceof DomainError && e.code === code;
const qtyAt = async (variantId: string, locationId: string) =>
  (await getStockOnHand(mdb, tenantId, { variantId, locationId })).reduce((n, r) => n + Number(r.quantity), 0);

async function store(label: string) {
  const user = await createTestUser(db, label);
  const id = (await createTenant(db.app, { slug: `ent-${label}`, name: label, sectors: ["warehouse"], ownerUserId: user.id })).id;
  return { tenantId: id, userId: user.id, mdb: memberDatabase(db.app, user.id, id) };
}

beforeAll(async () => {
  db = await createTestDb();
  const s = await store("main");
  ({ tenantId, mdb, userId } = s);
  other = await store("other");
  // عامل ثانٍ في المتجر نفسه
  const u2 = await createTestUser(db, "worker2");
  await db.owner.transaction((tx) => tx.query(`INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, 'staff')`, [tenantId, u2.id]));
  worker2 = { id: u2.id, mdb: memberDatabase(db.app, u2.id, tenantId) };

  const loc = async (code: string, kind: "warehouse" | "zone" | "shelf" | "bin", parent?: string) =>
    (L[code] = (await createLocation(mdb, tenantId, { code, name: code, kind, parentId: parent ? L[parent] : undefined })).id);
  await loc("WH", "warehouse");
  await loc("DOCK", "zone", "WH");
  await loc("STG", "zone", "WH"); // منطقة التجهيز للشحن
  await loc("A", "zone", "WH");
  await loc("A01", "shelf", "A");
  await loc("A02", "shelf", "A");
  await loc("A03", "shelf", "A");
  await loc("Z", "zone", "WH");
  await loc("Z01", "shelf", "Z");
  await loc("Z02", "shelf", "Z");
  await loc("Z03", "shelf", "Z");
  const t1 = await createProductTemplate(mdb, tenantId, { sector: "warehouse", name: "شريط", category: "تغليف", basePrice: 5, baseCost: 2 });
  tapeTemplate = t1.id;
  tape = (await createProductVariant(mdb, tenantId, { templateId: t1.id, sku: "TAPE", barcode: "6291041500213" })).id;
  const t2 = await createProductTemplate(mdb, tenantId, { sector: "warehouse", name: "كوب", category: "أدوات", basePrice: 3, baseCost: 1 });
  cup = (await createProductVariant(mdb, tenantId, { templateId: t2.id, sku: "CUP" })).id;
});
afterAll(async () => {
  await db.close();
});

describe("feature flags for the enterprise suite", () => {
  it("all 13 new features are on by default; a locked one is refused by the database", async () => {
    const enabled = await getEnabledFeatures(mdb, tenantId);
    for (const f of ["waves", "packing", "shipping", "lpn", "uom", "replenishment", "slotting", "dock", "cross_dock", "labor", "api", "billing", "control_tower"] as const) {
      expect(enabled.has(f)).toBe(true);
    }
    await adminSetFeature(db.owner, tenantId, "lpn", false);
    await expect(createLpn(mdb, tenantId, { parentLocationId: L.DOCK as string, type: "pallet" })).rejects.toSatisfy(isCode("FEATURE_DISABLED"));
    // المواقع العادية لا تتأثر بقفل LPN
    await createLocation(mdb, tenantId, { code: "A04", name: "A04", kind: "shelf", parentId: L.A });
    await adminSetFeature(db.owner, tenantId, "lpn", true);
    await adminSetFeature(db.owner, tenantId, "api", false);
    await expect(createApiKey(mdb, tenantId, { name: "x", canWrite: false })).rejects.toSatisfy(isCode("FEATURE_DISABLED"));
    await adminSetFeature(db.owner, tenantId, "api", true);
  });
});

describe("LPN pallets and units of measure", () => {
  it("receives into a pallet, moves the whole pallet with one update, and the ledger stays balanced", async () => {
    const pallet = await createLpn(mdb, tenantId, { parentLocationId: L.DOCK as string, type: "pallet" });
    expect(isValidSscc(pallet.code)).toBe(true);
    expect(pallet.code[0]).toBe("1"); // رقم امتداد الطبليات
    await receiveStock(mdb, tenantId, { variantId: tape, locationId: pallet.id, quantity: 120 });
    const moved = await moveLpn(mdb, tenantId, pallet.id, L.Z03 as string);
    expect(moved.path).toBe(`WH/Z/Z03/${pallet.code}`);
    expect(await qtyAt(tape, pallet.id)).toBe(120);
    const lpn = (await listLpns(mdb, tenantId)).find((l) => l.id === pallet.id);
    expect(lpn).toMatchObject({ parentPath: "WH/Z/Z03", units: 120 });
    // لا طبلية داخل طبلية، ولا تغيير أب لموقع عادي
    await expect(moveLpn(mdb, tenantId, pallet.id, pallet.id)).rejects.toThrow();
    const carton = await createLpn(mdb, tenantId, { parentLocationId: L.DOCK as string, type: "carton" });
    await expect(moveLpn(mdb, tenantId, carton.id, pallet.id)).rejects.toSatisfy(isCode("LOCATION_RULE"));
    await expect(
      withTenant(mdb, tenantId, (tx) => tx.query("UPDATE stock_locations SET parent_id = $2 WHERE id = $1", [L.A01, L.Z])),
    ).rejects.toSatisfy(isCode("LOCATION_RULE"));
    expect(await verifyLedger(mdb, tenantId)).toEqual([]);
  });

  it("converts cases to base units and shows a readable breakdown", async () => {
    await addUom(mdb, tenantId, { variantId: tape, uom: "case", label: "كرتون", factor: 24, barcode: "16291041500210" });
    await addUom(mdb, tenantId, { variantId: tape, uom: "inner", label: "علبة", factor: 6 });
    await expect(addUom(mdb, tenantId, { variantId: tape, uom: "each", label: "حبة", factor: 1 })).rejects.toSatisfy(isCode("VALIDATION"));
    const uoms = (await listUoms(mdb, tenantId)).filter((u) => u.variantId === tape);
    expect(uoms.map((u) => u.uom)).toEqual(["inner", "case"]);
    expect(toBaseQuantity(3, 24)).toBe(72);
    expect(breakdown(79, uoms)).toBe("3 كرتون + 1 علبة + 1 حبة");
  });
});

describe("replenishment, tasks and labor", () => {
  it("creates pick-face top-up tasks from reserve stock once, and completing posts a transfer", async () => {
    // رف التجهيز A01 فيه 2 فقط، والاحتياط في الطبلية (Z03)
    const pallet = (await listLpns(mdb, tenantId)).find((l) => l.units > 0) as { id: string };
    await transferStock(mdb, tenantId, { variantId: tape, fromLocationId: pallet.id, toLocationId: L.A01 as string, quantity: 2 });
    await setReplenishmentRule(mdb, tenantId, { variantId: tape, pickLocationId: L.A01 as string, minQty: 5, maxQty: 20 });
    await expect(setReplenishmentRule(mdb, tenantId, { variantId: tape, pickLocationId: L.A01 as string, minQty: 5, maxQty: 5 })).rejects.toSatisfy(isCode("VALIDATION"));
    expect((await listReplenishmentRules(mdb, tenantId))[0]).toMatchObject({ current: 2, low: true, openTask: false });
    expect(await generateReplenishmentTasks(mdb, tenantId)).toEqual({ created: 1 });
    expect(await generateReplenishmentTasks(mdb, tenantId)).toEqual({ created: 0 }); // لا تكرار
    const task = (await listOpenTasks(mdb, tenantId)).find((t) => t.kind === "replenish");
    expect(task).toMatchObject({ quantity: 18, toPath: "WH/A/A01", priority: 4 });
    await startTask(mdb, tenantId, task?.id as string, userId);
    await expect(startTask(worker2.mdb, tenantId, task?.id as string, worker2.id)).rejects.toSatisfy(isCode("VALIDATION"));
    await completeTask(mdb, tenantId, task?.id as string, userId);
    await completeTask(mdb, tenantId, task?.id as string, userId); // مرة واحدة فقط
    expect(await qtyAt(tape, L.A01 as string)).toBe(20);
    const docs = await withTenant(mdb, tenantId, async (tx) =>
      (await tx.query("SELECT count(*)::int AS n FROM stock_movements WHERE document_type = 'task' AND document_id = $1", [task?.id])).rows[0]);
    expect(docs).toEqual({ n: 1 });
  });

  it("interleaves: priority first, then the task nearest to where the worker last finished", async () => {
    expect(pathAffinity("WH/A/A01", "WH/A/A02")).toBe(2);
    expect(pathAffinity("WH/A/A01", "WH/Z/Z01")).toBe(1);
    await receiveStock(mdb, tenantId, { variantId: cup, locationId: L.Z01 as string, quantity: 30 });
    await receiveStock(mdb, tenantId, { variantId: cup, locationId: L.A02 as string, quantity: 30 });
    const far = await createTask(mdb, tenantId, { kind: "move", variantId: cup, fromLocationId: L.Z01 as string, toLocationId: L.Z02 as string, quantity: 1 });
    const near = await createTask(mdb, tenantId, { kind: "move", variantId: cup, fromLocationId: L.A02 as string, toLocationId: L.A03 as string, quantity: 1 });
    const next = await nextTaskFor(mdb, tenantId, userId); // آخر عمل للمستخدم في WH/A/A01
    expect(next?.id).toBe(near.id);
    const urgent = await createTask(mdb, tenantId, { kind: "count", priority: 1, reference: "CC-URG" });
    expect((await nextTaskFor(mdb, tenantId, userId))?.id).toBe(urgent.id);
    await completeTask(mdb, tenantId, urgent.id, userId);
    await completeTask(mdb, tenantId, near.id, userId);
    await completeTask(worker2.mdb, tenantId, far.id, worker2.id);
    const labor = await getLaborReport(mdb, tenantId);
    expect(labor.find((r) => r.userId === userId)).toMatchObject({ tasks: 3, byKind: { replenish: 1, count: 1, move: 1 } });
    expect(labor.find((r) => r.userId === worker2.id)).toMatchObject({ tasks: 1 });
  });

  it("slotting moves a fast mover from the back to a free front shelf", async () => {
    // CUP في Z01 (الخلف) ويُصرف كثيراً → صنف سريع يستحق رفاً أمامياً فارغاً
    const customer = await withTenant(mdb, tenantId, async (tx) => (await tx.query<{ id: string }>("SELECT id FROM stock_locations WHERE kind = 'customer'")).rows[0]?.id as string);
    for (let i = 0; i < 3; i++) {
      await recordMovement(mdb, tenantId, { type: "issue", variantId: cup, fromLocationId: L.Z01 as string, toLocationId: customer, quantity: 1 });
    }
    // رف أمامي فارغ (A00 يسبق A01 في مسار التجهيز)
    const a00 = await createLocation(mdb, tenantId, { code: "A00", name: "A00", kind: "shelf", parentId: L.A });
    const plan = await getSlottingPlan(mdb, tenantId);
    const move = plan.moves.find((m) => m.sku === "CUP");
    expect(move).toBeDefined();
    expect(move?.fromPath).toMatch(/^WH\/Z\//);
    expect(move?.toLocationId).toBe(a00.id);
    expect(move!.toRank).toBeLessThan(move!.fromRank);
    const task = await scheduleSlottingMove(mdb, tenantId, move!);
    expect((await listOpenTasks(mdb, tenantId)).find((t) => t.id === task.id)).toMatchObject({ kind: "move", priority: 8 });
  });
});

describe("waves, packing and shipping", () => {
  it("batches two orders into one cart route with a tote per order, and closes the wave", async () => {
    await createReservation(mdb, tenantId, { variantId: tape, quantity: 4, orderRef: "SO-1", customer: "متجر الواحة" });
    await createReservation(mdb, tenantId, { variantId: cup, quantity: 2, orderRef: "SO-1" });
    await createReservation(mdb, tenantId, { variantId: cup, quantity: 3, orderRef: "SO-2" });
    expect((await listWaveCandidates(mdb, tenantId)).map((c) => c.orderRef)).toEqual(["SO-1", "SO-2"]);
    const { id, pickLists } = await createWave(mdb, tenantId, { reference: "WV-1", strategy: "batch", policy: "fifo", orderRefs: ["SO-1", "SO-2"] });
    expect(pickLists).toBe(2);
    expect(await listWaveCandidates(mdb, tenantId)).toEqual([]);
    const wave = (await listWaves(mdb, tenantId)).find((w) => w.id === id)!;
    expect(wave.stops.map((s) => s.tote).sort()).toEqual([1, 1, 2]);
    expect(wave.stops.map((s) => s.path)).toEqual([...wave.stops.map((s) => s.path)].sort());
    for (const s of wave.stops) await confirmPickLine(mdb, tenantId, s.lineId, userId);
    const done = (await listWaves(mdb, tenantId)).find((w) => w.id === id)!;
    expect(done.status).toBe("picked");
    expect((await listPickLists(mdb, tenantId)).filter((p) => p.orderRef.startsWith("SO-")).every((p) => p.status === "picked")).toBe(true);
  });

  it("zone waves group the route by zone", async () => {
    await createReservation(mdb, tenantId, { variantId: cup, quantity: 2, orderRef: "SO-3" });
    const { id } = await createWave(mdb, tenantId, { reference: "WV-Z", strategy: "zone", policy: "fifo", orderRefs: ["SO-3"] });
    const w = (await listWaves(mdb, tenantId)).find((x) => x.id === id)!;
    expect(w.stops.every((s, i, a) => i === 0 || (a[i - 1] as typeof s).zone <= s.zone)).toBe(true);
  });

  it("packs only what was picked into SSCC cartons, then seals", async () => {
    const sscc = buildSscc("0614141", 1);
    expect(sscc).toHaveLength(18);
    expect(isValidSscc(sscc)).toBe(true);
    expect(isValidSscc(`${sscc.slice(0, 17)}${(Number(sscc[17]) + 1) % 10}`)).toBe(false);
    const queue = await listPackingQueue(mdb, tenantId);
    expect(queue.find((o) => o.orderRef === "SO-1")?.items.map((i) => [i.sku, i.picked, i.packed])).toEqual([["CUP", 2, 0], ["TAPE", 4, 0]]);
    const box1 = await openPackage(mdb, tenantId, { orderRef: "SO-1", carton: "M" });
    expect(isValidSscc(box1.sscc)).toBe(true);
    await packItem(mdb, tenantId, { packageId: box1.id, variantId: tape, quantity: 4 });
    await expect(packItem(mdb, tenantId, { packageId: box1.id, variantId: tape, quantity: 1 })).rejects.toSatisfy(isCode("PACK_RULE"));
    await packItem(mdb, tenantId, { packageId: box1.id, variantId: cup, quantity: 2 });
    await sealPackage(mdb, tenantId, { packageId: box1.id, weightKg: 1.2, lengthCm: 40, widthCm: 30, heightCm: 30 });
    await expect(packItem(mdb, tenantId, { packageId: box1.id, variantId: cup, quantity: 1 })).rejects.toSatisfy(isCode("PACK_RULE"));
    const empty = await openPackage(mdb, tenantId, { orderRef: "SO-2" });
    await expect(sealPackage(mdb, tenantId, { packageId: empty.id, weightKg: 1 })).rejects.toSatisfy(isCode("VALIDATION"));
  });

  it("rates carriers on chargeable (volumetric) weight, labels and dispatches, firing a signed webhook", async () => {
    expect(chargeableWeight([{ weightKg: 1.2, lengthCm: 40, widthCm: 30, heightCm: 30 }], 5000)).toBe(7.5); // 36000/5000 = 7.2 → 7.5
    await createCarrier(mdb, tenantId, { code: "FAST", name: "السريع", baseRate: 20, perKg: 3, transitDays: 1, trackingUrl: "https://track.example/{tracking}" });
    const cheap = await createCarrier(mdb, tenantId, { code: "ECO", name: "الاقتصادي", baseRate: 10, perKg: 2, transitDays: 4 });
    const quotes = await quoteOrder(mdb, tenantId, "SO-1");
    expect(quotes.map((q) => [q.code, q.price])).toEqual([["ECO", 25], ["FAST", 42.5]]);
    const hook = await createWebhook(mdb, tenantId, { url: "https://erp.example/hooks", events: ["shipment.dispatched"] });
    const ship = await createOutboundShipment(mdb, tenantId, { orderRef: "SO-1", carrierId: cheap.id, shipTo: { name: "متجر الواحة", city: "الرياض" } });
    expect(ship).toMatchObject({ price: 25 });
    expect(ship.trackingNumber).toMatch(/^ECO\d{10}$/);
    await dispatchShipment(mdb, tenantId, ship.id);
    await expect(dispatchShipment(mdb, tenantId, ship.id)).rejects.toSatisfy(isCode("VALIDATION"));
    const out = (await listOutboundShipments(mdb, tenantId, { orderRef: "SO-1" }))[0];
    expect(out).toMatchObject({ status: "dispatched", carrierCode: "ECO" });
    expect(out?.packages).toHaveLength(1);

    const sent: { headers: Record<string, string>; body: string }[] = [];
    const ok: FetchLike = async (_url, init) => (sent.push({ headers: init.headers, body: init.body }), { ok: true, status: 200 });
    expect(await dispatchWebhooks(mdb, tenantId, ok)).toEqual({ delivered: 1, failed: 0 });
    const h = sent[0]!.headers;
    expect(h["x-warehouse-event"]).toBe("shipment.dispatched");
    const expected = `sha256=${createHmac("sha256", hook.secret).update(`${h["x-warehouse-timestamp"]}.${sent[0]!.body}`).digest("hex")}`;
    expect(h["x-warehouse-signature"]).toBe(expected);
    expect(signWebhook(hook.secret, h["x-warehouse-timestamp"] as string, sent[0]!.body)).toBe(expected);
    expect(JSON.parse(sent[0]!.body).data).toMatchObject({ orderRef: "SO-1", trackingNumber: ship.trackingNumber });
  });
});

describe("dock & yard, cross-dock", () => {
  it("books doors without overlaps and walks a truck through its statuses", async () => {
    const d1 = await createDockDoor(mdb, tenantId, { code: "D1", name: "رصيف 1", direction: "inbound" });
    const start = new Date(Date.now() + 3600_000);
    const a = await scheduleAppointment(mdb, tenantId, { reference: "AP-1", doorId: d1.id, direction: "inbound", startsAt: start, durationMinutes: 60, carrier: "النقل السريع" });
    await expect(
      scheduleAppointment(mdb, tenantId, { reference: "AP-2", doorId: d1.id, direction: "inbound", startsAt: new Date(start.getTime() + 30 * 60_000), durationMinutes: 60 }),
    ).rejects.toSatisfy(isCode("DOCK_CONFLICT"));
    await expect(
      scheduleAppointment(mdb, tenantId, { reference: "AP-3", doorId: d1.id, direction: "outbound", startsAt: new Date(start.getTime() + 2 * 3600_000), durationMinutes: 30 }),
    ).rejects.toSatisfy(isCode("VALIDATION"));
    await scheduleAppointment(mdb, tenantId, { reference: "AP-4", doorId: d1.id, direction: "inbound", startsAt: new Date(start.getTime() + 60 * 60_000), durationMinutes: 30 }); // ملاصق بلا تداخل
    await expect(advanceAppointment(mdb, tenantId, a.id, "completed")).rejects.toSatisfy(isCode("VALIDATION"));
    await advanceAppointment(mdb, tenantId, a.id, "arrived");
    await advanceAppointment(mdb, tenantId, a.id, "at_door");
    await advanceAppointment(mdb, tenantId, a.id, "completed");
    const day = await listAppointments(mdb, tenantId, new Date(start.getTime() - 3600_000), new Date(start.getTime() + 4 * 3600_000));
    expect(day.find((x) => x.reference === "AP-1")).toMatchObject({ status: "completed", doorCode: "D1" });
    expect(day.find((x) => x.reference === "AP-1")?.lateMinutes).toBeLessThan(0); // وصل مبكراً
  });

  it("cross-docks inbound goods straight to a waiting order: receipt + issue, reservation consumed", async () => {
    await createReservation(mdb, tenantId, { variantId: cup, quantity: 5, orderRef: "SO-X" });
    const po = await createReceivingOrder(mdb, tenantId, { reference: "PO-X", lines: [{ variantId: cup, expectedQty: 8 }] });
    const opp = (await listCrossDockOpportunities(mdb, tenantId)).find((o) => o.orderRef === "SO-X");
    expect(opp).toMatchObject({ receivingRef: "PO-X", sku: "CUP", quantity: 5 });
    const before = await qtyAt(cup, L.STG as string);
    await crossDock(mdb, tenantId, { receivingOrderId: po.id, variantId: cup, orderRef: "SO-X", quantity: 5, stagingLocationId: L.STG as string });
    expect(await qtyAt(cup, L.STG as string)).toBe(before); // لم يُخزَّن شيء
    expect((await getReceivingOrder(mdb, tenantId, po.id))?.lines[0]).toMatchObject({ received: 5, variance: -3 });
    const res = await withTenant(mdb, tenantId, async (tx) => (await tx.query("SELECT status FROM reservations WHERE order_ref = 'SO-X'")).rows);
    expect(res).toEqual([{ status: "fulfilled" }]);
    await expect(crossDock(mdb, tenantId, { receivingOrderId: po.id, variantId: cup, orderRef: "SO-X", quantity: 1, stagingLocationId: L.STG as string })).rejects.toSatisfy(isCode("VALIDATION"));
  });
});

describe("integrations: API keys, webhooks, ASN", () => {
  it("stores only the key hash, authenticates, attributes actions to the key, and revokes", async () => {
    const { id, key } = await createApiKey(mdb, tenantId, { name: "ERP", canWrite: true });
    const stored = await withTenant(mdb, tenantId, async (tx) => (await tx.query<{ key_hash: string }>("SELECT key_hash FROM api_keys WHERE id = $1", [id])).rows[0]);
    expect(stored?.key_hash).not.toContain(key.split("_")[2]);
    const p = await authenticateApiKey(db.app, key);
    expect(p).toMatchObject({ tenantId, keyId: id, canWrite: true });
    expect(await authenticateApiKey(db.app, `${key.slice(0, -1)}x`)).toBeNull();
    expect(await authenticateApiKey(db.app, "garbage")).toBeNull();
    // الحركة عبر API تُنسب للمفتاح في سجل التدقيق
    const api = apiDatabase(db.app, p!);
    await receiveStock(api, tenantId, { variantId: cup, locationId: L.A03 as string, quantity: 1, idempotencyKey: "api-1" });
    const actor = await withTenant(mdb, tenantId, async (tx) =>
      (await tx.query<{ actor: string }>("SELECT actor FROM audit_events WHERE entity = 'stock_movements' ORDER BY occurred_at DESC LIMIT 1")).rows[0]);
    expect(actor?.actor).toBe(`api_${p!.prefix}`);
    // متجر آخر لا يرى المفاتيح ولا يستطيع استخدام مفتاح غيره لمتجره
    expect(await listApiKeys(other.mdb, other.tenantId)).toEqual([]);
    await expect(receiveStock(api, other.tenantId, { variantId: cup, locationId: L.A03 as string, quantity: 1 })).rejects.toSatisfy(isCode("TENANT_MISMATCH"));
    await revokeApiKey(mdb, tenantId, id);
    expect(await authenticateApiKey(db.app, key)).toBeNull();
    // سجل التدقيق لا يحمل التجزئة
    const audit = await withTenant(mdb, tenantId, async (tx) => (await tx.query<{ summary: Record<string, unknown> }>("SELECT summary FROM audit_events WHERE entity = 'api_keys'")).rows);
    expect(audit.every((a) => !("key_hash" in a.summary))).toBe(true);
  });

  it("retries failed deliveries and gives up after 5 attempts", async () => {
    const before = (await listWebhooks(mdb, tenantId)).length;
    await createWebhook(mdb, tenantId, { url: "https://down.example/hook", events: ["stock.moved"] });
    await receiveStock(mdb, tenantId, { variantId: cup, locationId: L.A03 as string, quantity: 1 });
    const fail: FetchLike = async () => ({ ok: false, status: 503 });
    for (let i = 0; i < 5; i++) await dispatchWebhooks(mdb, tenantId, fail);
    const hooks = await listWebhooks(mdb, tenantId);
    expect(hooks).toHaveLength(before + 1);
    expect(hooks.find((h) => h.url.includes("down"))).toMatchObject({ pending: 0, failed: 1, lastError: "HTTP 503" });
  });

  it("parses X12 856, CSV and JSON ASNs and turns them into receiving orders (case barcodes × factor)", () => {
    const x12 = "ISA*00*          *00*          *ZZ*SUPPLIER       *ZZ*WAREHOUSE      *260101*1200*U*00401*000000001*0*P*>~GS*SH*SUP*WH*20260101*1200*1*X*004010~ST*856*0001~BSN*00*ASN-778*20260101*1200~DTM*017*20260105~N1*SF*مصنع الخليج~HL*1**S~LIN**SK*TAPE~SN1**10*EA~LIN**UP*16291041500210~SN1**2*CA~SE*9*0001~";
    const asn = parseX12Asn(x12);
    expect(asn).toEqual({ reference: "ASN-778", supplier: "مصنع الخليج", expectedOn: "2026-01-05", lines: [{ code: "TAPE", quantity: 10 }, { code: "16291041500210", quantity: 2 }] });
    expect(parseAsn("sku,quantity\nTAPE,5\nCUP,3", { reference: "CSV-1" }).lines).toEqual([{ code: "TAPE", quantity: 5 }, { code: "CUP", quantity: 3 }]);
    expect(parseAsn('{"reference":"J-1","lines":[{"sku":"CUP","quantity":2}]}').reference).toBe("J-1");
    expect(() => parseAsn("BSN*00*~LIN**SK*X~")).toThrow(DomainError);
  });

  it("imports an ASN into a receiving order, merging lines and converting cases", async () => {
    const asn = parseX12Asn("ST*856*1~BSN*00*ASN-900*20260101~LIN**SK*TAPE~SN1**10*EA~LIN**UP*16291041500210~SN1**2*CA~");
    const r = await importAsn(mdb, tenantId, asn);
    expect(r.lines).toBe(1);
    expect((await getReceivingOrder(mdb, tenantId, r.id))?.lines[0]).toMatchObject({ sku: "TAPE", expected: 58 }); // 10 + 2×24
    await expect(importAsn(mdb, tenantId, { reference: "ASN-BAD", lines: [{ code: "NOPE", quantity: 1 }] })).rejects.toSatisfy(isCode("VALIDATION"));
  });
});

describe("3PL billing", () => {
  it("charges storage unit-days, receipts, picks and cartons from the ledger; statements are append-only", async () => {
    const c = await createClient(mdb, tenantId, { code: "acme", name: "أكمي" });
    await assignTemplateToClient(mdb, tenantId, tapeTemplate, c.id);
    await expect(previewCharges(mdb, tenantId, c.id, "2026-01-01", "2026-01-11")).rejects.toSatisfy(isCode("VALIDATION")); // بلا أسعار
    await setBillingRates(mdb, tenantId, c.id, { storageUnitDay: 0.1, perReceiptLine: 2, perPickLine: 1, perPackage: 3 });
    // حركات مؤرخة: 10 وحدات تدخل يوم 1/1 وتخرج 4 يوم 1/6 → أيام-الوحدة لعشرة أيام = 5×10 + 5×6 = 80
    const supplier = await withTenant(mdb, tenantId, async (tx) => (await tx.query<{ id: string }>("SELECT id FROM stock_locations WHERE kind = 'supplier'")).rows[0]?.id as string);
    const customer = await withTenant(mdb, tenantId, async (tx) => (await tx.query<{ id: string }>("SELECT id FROM stock_locations WHERE kind = 'customer'")).rows[0]?.id as string);
    const isolated = await createProductVariant(mdb, tenantId, { templateId: tapeTemplate, sku: "TAPE-3PL" });
    await recordMovement(mdb, tenantId, { type: "receipt", variantId: isolated.id, fromLocationId: supplier, toLocationId: L.A03 as string, quantity: 10, occurredAt: new Date("2026-01-01T08:00:00Z") });
    await recordMovement(mdb, tenantId, { type: "issue", variantId: isolated.id, fromLocationId: L.A03 as string, toLocationId: customer, quantity: 4, occurredAt: new Date("2026-01-06T08:00:00Z") });
    const sheet = await previewCharges(mdb, tenantId, c.id, "2026-01-01", "2026-01-11");
    expect(sheet.lines.find((l) => l.code === "storage")).toMatchObject({ quantity: 80, amount: 8 });
    expect(sheet.lines.find((l) => l.code === "receipts")).toMatchObject({ quantity: 1, amount: 2 });
    expect(sheet.total).toBe(10);
    const st = await issueStatement(mdb, tenantId, c.id, "2026-01-01", "2026-01-11");
    expect(st.total).toBe(10);
    await expect(issueStatement(mdb, tenantId, c.id, "2026-01-01", "2026-01-11")).rejects.toSatisfy(isCode("ALREADY_EXISTS"));
    await expect(withTenant(mdb, tenantId, (tx) => tx.query("UPDATE billing_statements SET total = 0"))).rejects.toSatisfy(isCode("PERMISSION_DENIED"));
    await expect(db.owner.transaction((tx) => tx.query("UPDATE billing_statements SET total = 0"))).rejects.toThrow(/append-only/);
    expect((await listStatements(mdb, tenantId))[0]).toMatchObject({ clientCode: "ACME", total: 10 });
    expect(await listStatements(other.mdb, other.tenantId)).toEqual([]);
  });
});

describe("control tower", () => {
  it("reads real queues and flows, and lays out a ring where no station or parcel overlaps", async () => {
    const { data, figures } = await getTowerData(mdb, tenantId);
    expect(data.stations.map((s) => s.key)).toEqual([...STATION_ORDER]);
    expect(data.stations.find((s) => s.key === "storage")!.value).toBeGreaterThan(0);
    expect(data.flows.ship).toBe(1);
    expect(figures.discrepancies).toBe(0);
    // تحقق هندسي على قيم عشوائية متطرفة: لا تتلامس محطتان، ولا يلامس المركز محطة، والطرود خارج المحطات
    for (let trial = 0; trial < 200; trial++) {
      const values = STATION_ORDER.map(() => Math.floor(10 ** (Math.random() * 6)) * (Math.random() < 0.2 ? 0 : 1));
      const layout = layoutTower({
        days: 7,
        stations: STATION_ORDER.map((key, i) => ({ key, value: values[i] as number })),
        flows: Object.fromEntries(STATION_ORDER.map((k) => [k, Math.floor(Math.random() * 500)])) as Record<StationKey, number>,
      });
      layout.stations.forEach((s, i) => {
        const n = layout.stations[(i + 1) % layout.stations.length]!;
        expect(Math.hypot(s.x - n.x, s.y - n.y)).toBeGreaterThan(s.size / 2 + n.size / 2 + 2);
        expect(Math.hypot(s.x - RING.center, s.y - RING.center) - s.size / 2).toBeGreaterThan(layout.coreRadius + 2);
      });
      for (const arc of layout.arcs) {
        const sweep = arc.endAngle - arc.startAngle;
        expect(sweep).toBeLessThan(0); // عكس عقارب الساعة
        // الطرود المتجاورة لا تتلامس: المسافة القوسية بينها ≥ 1.4 × الحجم
        if (arc.phases.length > 1) expect((Math.abs(sweep) * Math.PI * RING.radius) / 180 / arc.phases.length).toBeGreaterThanOrEqual(RING.parcel * RING.gapFactor * 0.999);
        for (const st of [layout.stations.find((s) => s.key === arc.from)!, layout.stations.find((s) => s.key === arc.to)!]) {
          for (const ang of [arc.startAngle, arc.endAngle]) {
            const a = (ang * Math.PI) / 180;
            const px = RING.center + RING.radius * Math.sin(a);
            const py = RING.center - RING.radius * Math.cos(a);
            expect(Math.hypot(px - st.x, py - st.y)).toBeGreaterThan(st.size / 2 + RING.parcel / 2 - 1e-6);
          }
        }
      }
    }
  });
});

describe("isolation and ledger", () => {
  it("other stores see none of the new documents", async () => {
    await withTenant(other.mdb, other.tenantId, async (tx) => {
      for (const t of ["pick_waves", "packages", "outbound_shipments", "carriers", "dock_appointments", "warehouse_tasks", "variant_uoms", "replenishment_rules", "clients", "billing_statements", "webhook_endpoints", "webhook_deliveries", "api_keys"]) {
        expect((await tx.query(`SELECT 1 FROM ${t}`)).rows).toEqual([]);
      }
    });
  });

  it("the ledger is perfectly balanced after every enterprise operation", async () => {
    expect(await verifyLedger(mdb, tenantId)).toEqual([]);
  });
});
