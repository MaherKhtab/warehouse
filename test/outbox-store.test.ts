// الطابور المحلي على IndexedDB (fake-indexeddb): العزل بين المستخدمين والمتاجر، والإلحاق فقط.
import type { MovementPayload } from "../src/lib/offline/types";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import {
  OutboxStorageError,
  createMemoryOutbox,
  openIndexedDbOutbox,
  outboxDatabaseName,
  type OutboxStore,
} from "../src/lib/offline/outbox-store";
import { makeEntry } from "./helpers/outbox";

let factory: IDBFactory;
beforeEach(() => {
  factory = new IDBFactory(); // متصفح جديد لكل اختبار
});

const isStorageCode = (code: OutboxStorageError["code"]) => (e: unknown) =>
  e instanceof OutboxStorageError && e.code === code;

describe.each([
  ["IndexedDB", (u: string, t: string) => openIndexedDbOutbox(u, t, factory)],
  ["memory", async (u: string, t: string) => createMemoryOutbox(u, t)],
] as const)("outbox store (%s)", (_name, open: (u: string, t: string) => Promise<OutboxStore>) => {
  it("appends and lists in creation order with the original key", async () => {
    const store = await open("userA", "storeA");
    const second = makeEntry("userA", "storeA", { createdAt: 20 });
    const first = makeEntry("userA", "storeA", { createdAt: 10 });
    await store.append(second);
    await store.append(first);
    expect((await store.list()).map((e) => e.idempotencyKey)).toEqual([first.idempotencyKey, second.idempotencyKey]);
  });

  it("is append-only: same key cannot be appended twice, and only status fields change", async () => {
    const store = await open("userA", "storeA");
    const entry = makeEntry("userA", "storeA");
    await store.append(entry);
    await expect(store.append({ ...entry, payload: { ...(entry.payload as MovementPayload), quantity: "999" } })).rejects.toSatisfy(
      isStorageCode("DUPLICATE_KEY"),
    );
    const updated = await store.update(entry.idempotencyKey, {
      status: "failed",
      attempts: 2,
      lastError: { code: "X", message: "y" },
      // محاولة تمرير حقول غير مسموحة تُتجاهل نوعياً وفعلياً
      ...({ payload: { kind: "issue", variantId: "hack" } } as object),
    });
    expect(updated.status).toBe("failed");
    expect(updated.payload).toEqual(entry.payload);
    expect(updated.idempotencyKey).toBe(entry.idempotencyKey);
  });

  it("refuses entries that belong to another user or store", async () => {
    const store = await open("userA", "storeA");
    await expect(store.append(makeEntry("userB", "storeA"))).rejects.toSatisfy(isStorageCode("SCOPE"));
    await expect(store.append(makeEntry("userA", "storeB"))).rejects.toSatisfy(isStorageCode("SCOPE"));
  });

  it("prunes only old synced entries, never unsynced ones", async () => {
    const store = await open("userA", "storeA");
    const oldSynced = makeEntry("userA", "storeA", { status: "synced", syncedAt: 100 });
    const newSynced = makeEntry("userA", "storeA", { status: "synced", syncedAt: 5_000 });
    const oldPending = makeEntry("userA", "storeA", { status: "pending", createdAt: 1, updatedAt: 1 });
    const oldFailed = makeEntry("userA", "storeA", { status: "failed", updatedAt: 1 });
    for (const e of [oldSynced, newSynced, oldPending, oldFailed]) await store.append(e);
    expect(await store.pruneSynced(1_000)).toBe(1);
    expect((await store.list()).map((e) => e.idempotencyKey).sort()).toEqual(
      [newSynced, oldPending, oldFailed].map((e) => e.idempotencyKey).sort(),
    );
  });
});

describe("IndexedDB isolation on the same device", () => {
  it("uses a separate database per user and store", async () => {
    expect(outboxDatabaseName("u1", "t1")).not.toBe(outboxDatabaseName("u1", "t2"));
    expect(outboxDatabaseName("u1", "t1")).not.toBe(outboxDatabaseName("u2", "t1"));

    const aliceA = await openIndexedDbOutbox("alice", "storeA", factory);
    const aliceB = await openIndexedDbOutbox("alice", "storeB", factory);
    const bobA = await openIndexedDbOutbox("bob", "storeA", factory);
    await aliceA.append(makeEntry("alice", "storeA"));
    await aliceA.append(makeEntry("alice", "storeA"));
    await bobA.append(makeEntry("bob", "storeA"));

    expect(await aliceA.list()).toHaveLength(2);
    expect(await aliceB.list()).toHaveLength(0);
    expect((await bobA.list()).every((e) => e.userId === "bob")).toBe(true);
  });

  it("persists across reopen (survives page reloads)", async () => {
    const first = await openIndexedDbOutbox("alice", "storeA", factory);
    const entry = makeEntry("alice", "storeA");
    await first.append(entry);
    first.close();
    const reopened = await openIndexedDbOutbox("alice", "storeA", factory);
    expect((await reopened.get(entry.idempotencyKey))?.payload).toEqual(entry.payload);
  });

  it("rejects unsafe scope identifiers and reports unavailable storage", async () => {
    expect(() => outboxDatabaseName("a:b", "t")).toThrow(OutboxStorageError);
    await expect(openIndexedDbOutbox("alice", "storeA", undefined)).rejects.toSatisfy(isStorageCode("UNAVAILABLE"));
  });
});
