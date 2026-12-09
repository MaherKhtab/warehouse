// مسار المزامنة على الخادم (PostgreSQL حقيقي): idempotency_key يمنع التكرار، وتصنيف الأخطاء،
// ولا تُسجَّل حركة لمستخدم أو متجر غير المطابقين للجلسة.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { memberDatabase } from "../src/core/db/tenant-context";
import { getStockOnHand, listMovements } from "../src/core/services/inventory";
import { addMemberByEmail, removeMember } from "../src/core/services/memberships";
import { createTenant } from "../src/core/services/tenants";
import { createLocation } from "../src/core/services/locations";
import { createProductTemplate, createProductVariant } from "../src/core/services/catalog";
import type { MovementPayload } from "../src/lib/offline/types";
import { executeQueuedMovement, parseQueuedMovement, type SyncContext } from "../src/server/outbox-sync";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
let owner: Awaited<ReturnType<typeof createTestUser>>;
let tenantId: string;
let otherTenantId: string;
let ctx: SyncContext;
let variantId: string;
let shelfA: string;
let shelfB: string;
let n = 0;

const key = () => `test-key-${(n += 1)}-${Date.now()}`;
const input = (payload: MovementPayload, k = key(), over: Partial<{ userId: string; tenantId: string }> = {}) => ({
  idempotencyKey: k,
  userId: over.userId ?? owner.id,
  tenantId: over.tenantId ?? tenantId,
  payload,
});

beforeAll(async () => {
  db = await createTestDb();
  owner = await createTestUser(db, "owner");
  tenantId = (await createTenant(db.app, { slug: "sync-a", name: "أ", sectors: ["tools"], ownerUserId: owner.id })).id;
  otherTenantId = (await createTenant(db.app, { slug: "sync-b", name: "ب", sectors: ["tools"], ownerUserId: owner.id })).id;
  const mdb = memberDatabase(db.app, owner.id, tenantId);
  ctx = { db: mdb, tenantId, userId: owner.id, role: "owner" };
  const wh = await createLocation(mdb, tenantId, { code: "WH1", name: "رئيسي", kind: "warehouse" });
  shelfA = (await createLocation(mdb, tenantId, { code: "A", name: "A", kind: "shelf", parentId: wh.id })).id;
  shelfB = (await createLocation(mdb, tenantId, { code: "B", name: "B", kind: "shelf", parentId: wh.id })).id;
  const t = await createProductTemplate(mdb, tenantId, { sector: "tools", name: "مفك" });
  variantId = (await createProductVariant(mdb, tenantId, { templateId: t.id, sku: "SCR" })).id;
});
afterAll(async () => {
  await db.close();
});

async function onHand(locationId: string): Promise<string | undefined> {
  return (await getStockOnHand(ctx.db, tenantId, { variantId, locationId }))[0]?.quantity;
}

describe("executeQueuedMovement", () => {
  it("records a receipt, and a replay with the same key does not duplicate it", async () => {
    const k = key();
    const payload: MovementPayload = { kind: "receipt", variantId, locationId: shelfA, quantity: "10", reference: "INV-1" };
    expect(await executeQueuedMovement(ctx, input(payload, k))).toMatchObject({ status: "synced", duplicate: false });
    expect(await executeQueuedMovement(ctx, input(payload, k))).toMatchObject({ status: "synced", duplicate: true });
    expect(await onHand(shelfA)).toBe("10.0000");
    const movements = await listMovements(ctx.db, tenantId, { variantId });
    expect(movements.filter((m) => m.idempotencyKey === k)).toHaveLength(1);
  });

  it("supports transfer, issue and return with the original key", async () => {
    await executeQueuedMovement(ctx, input({ kind: "transfer", variantId, fromLocationId: shelfA, toLocationId: shelfB, quantity: "4" }));
    await executeQueuedMovement(ctx, input({ kind: "issue", variantId, locationId: shelfB, quantity: "3" }));
    await executeQueuedMovement(ctx, input({ kind: "return_in", variantId, locationId: shelfB, quantity: "1" }));
    expect(await onHand(shelfA)).toBe("6.0000");
    expect(await onHand(shelfB)).toBe("2.0000");
  });

  it("count replays are idempotent", async () => {
    const k = key();
    const payload: MovementPayload = { kind: "count", variantId, locationId: shelfA, counted: "5" };
    expect(await executeQueuedMovement(ctx, input(payload, k))).toMatchObject({ status: "synced" });
    expect(await executeQueuedMovement(ctx, input(payload, k))).toMatchObject({ status: "synced" });
    expect(await onHand(shelfA)).toBe("5.0000");
    expect((await listMovements(ctx.db, tenantId, { variantId })).filter((m) => m.idempotencyKey === k)).toHaveLength(1);
  });

  it("classifies known domain errors as permanent with Arabic messages, recording nothing", async () => {
    const before = (await listMovements(ctx.db, tenantId, { variantId })).length;
    const insufficient = await executeQueuedMovement(ctx, input({ kind: "issue", variantId, locationId: shelfB, quantity: "99" }));
    expect(insufficient).toEqual({
      status: "rejected",
      error: { code: "INSUFFICIENT_STOCK", message: "الرصيد غير كافٍ في موقع المصدر" },
    });
    const invalid = await executeQueuedMovement(ctx, input({ kind: "receipt", variantId, locationId: shelfA, quantity: "abc" }));
    expect(invalid).toMatchObject({ status: "rejected", error: { code: "VALIDATION" } });
    const unknownLocation = await executeQueuedMovement(
      ctx,
      input({ kind: "receipt", variantId, locationId: "00000000-0000-4000-8000-000000000000", quantity: "1" }),
    );
    expect(unknownLocation.status).toBe("rejected");
    expect((await listMovements(ctx.db, tenantId, { variantId })).length).toBe(before);
  });

  it("a rejected key can succeed later (failed attempts are rolled back, key stays free)", async () => {
    const k = key();
    const payload: MovementPayload = { kind: "issue", variantId, locationId: shelfB, quantity: "5" };
    expect((await executeQueuedMovement(ctx, input(payload, k))).status).toBe("rejected"); // B = 2
    await executeQueuedMovement(ctx, input({ kind: "receipt", variantId, locationId: shelfB, quantity: "10" }));
    expect(await executeQueuedMovement(ctx, input(payload, k))).toMatchObject({ status: "synced", duplicate: false });
  });

  it("never records for another user, and waits instead of recording into a different active store", async () => {
    const before = (await listMovements(ctx.db, tenantId, { variantId })).length;
    const payload: MovementPayload = { kind: "receipt", variantId, locationId: shelfA, quantity: "1" };
    expect(await executeQueuedMovement(ctx, input(payload, key(), { userId: "someone-else" }))).toMatchObject({
      status: "rejected",
      error: { code: "USER_MISMATCH" },
    });
    expect(await executeQueuedMovement(ctx, input(payload, key(), { tenantId: otherTenantId }))).toMatchObject({
      status: "retry",
      stop: true,
      error: { code: "ACTIVE_STORE_MISMATCH" },
    });
    expect((await listMovements(ctx.db, tenantId, { variantId })).length).toBe(before);
  });

  it("rejects when membership was revoked after the movement was queued", async () => {
    const staff = await createTestUser(db, "staff");
    await addMemberByEmail(ctx.db, tenantId, staff.email, "staff");
    const staffCtx: SyncContext = { db: memberDatabase(db.app, staff.id, tenantId), tenantId, userId: staff.id, role: "staff" };
    const payload: MovementPayload = { kind: "receipt", variantId, locationId: shelfA, quantity: "1" };
    expect((await executeQueuedMovement(staffCtx, input(payload, key(), { userId: staff.id }))).status).toBe("synced");
    await removeMember(ctx.db, tenantId, staff.id);
    expect(await executeQueuedMovement(staffCtx, input(payload, key(), { userId: staff.id }))).toMatchObject({
      status: "rejected",
      error: { code: "NOT_A_MEMBER" },
    });
  });
});

describe("parseQueuedMovement", () => {
  it("rejects malformed or oversized input", () => {
    const base = { idempotencyKey: "valid-key-123", userId: "u", tenantId: "t", payload: { kind: "receipt", variantId: "v" } };
    expect(parseQueuedMovement(base)).not.toBeNull();
    expect(parseQueuedMovement({ ...base, idempotencyKey: "short" })).toBeNull();
    expect(parseQueuedMovement({ ...base, idempotencyKey: "bad key with spaces!" })).toBeNull();
    expect(parseQueuedMovement({ ...base, payload: { kind: "delete_everything", variantId: "v" } })).toBeNull();
    expect(parseQueuedMovement({ ...base, payload: { kind: "receipt", variantId: "v", note: "x".repeat(500) } })).toBeNull();
    expect(parseQueuedMovement({ ...base, payload: { kind: "receipt", variantId: "v", quantity: 5 } })).toBeNull();
    expect(parseQueuedMovement(null)).toBeNull();
  });
});
