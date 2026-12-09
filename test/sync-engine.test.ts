// محرك المزامنة: الترتيب، التصنيف، التوقف عند انقطاع الشبكة، واستعادة العالق — مع نفس المفتاح دائماً.
import { describe, expect, it } from "vitest";
import { createMemoryOutbox } from "../src/lib/offline/outbox-store";
import { nextRetryDelay, recoverStuck, retryEntry, runSync, type Sender } from "../src/lib/offline/sync-engine";
import type { OutboxEntry, SyncResult } from "../src/lib/offline/types";
import { makeEntry } from "./helpers/outbox";

function recordingSender(plan: (e: OutboxEntry, call: number) => SyncResult | Error) {
  const calls: string[] = [];
  const send: Sender = async (e) => {
    calls.push(e.idempotencyKey);
    const r = plan(e, calls.length);
    if (r instanceof Error) throw r;
    return r;
  };
  return { send, calls };
}

const ok: SyncResult = { status: "synced", duplicate: false, message: "ok" };

describe("runSync", () => {
  it("sends pending entries in creation order with their original keys", async () => {
    const store = createMemoryOutbox("u", "t");
    const a = makeEntry("u", "t", { createdAt: 1 });
    const b = makeEntry("u", "t", { createdAt: 2 });
    const done = makeEntry("u", "t", { createdAt: 0, status: "synced", syncedAt: 1 });
    await store.append(b);
    await store.append(done);
    await store.append(a);
    const { send, calls } = recordingSender(() => ok);

    const summary = await runSync(store, send, () => 50);
    expect(calls).toEqual([a.idempotencyKey, b.idempotencyKey]);
    expect(summary).toMatchObject({ synced: 2, failed: 0, stoppedReason: null });
    expect((await store.get(a.idempotencyKey))?.status).toBe("synced");
  });

  it("marks permanent rejections as failed with the reason and continues", async () => {
    const store = createMemoryOutbox("u", "t");
    const bad = makeEntry("u", "t", { createdAt: 1 });
    const good = makeEntry("u", "t", { createdAt: 2 });
    await store.append(bad);
    await store.append(good);
    const { send } = recordingSender((e) =>
      e.idempotencyKey === bad.idempotencyKey
        ? { status: "rejected", error: { code: "INSUFFICIENT_STOCK", message: "الرصيد غير كافٍ" } }
        : ok,
    );
    const summary = await runSync(store, send);
    expect(summary).toMatchObject({ synced: 1, failed: 1 });
    const failed = await store.get(bad.idempotencyKey);
    expect(failed).toMatchObject({ status: "failed", attempts: 1, lastError: { code: "INSUFFICIENT_STOCK" } });
  });

  it("stops on network failure, keeping this and later entries pending (order preserved)", async () => {
    const store = createMemoryOutbox("u", "t");
    const entries = [1, 2, 3].map((n) => makeEntry("u", "t", { createdAt: n }));
    for (const e of entries) await store.append(e);
    const { send, calls } = recordingSender((_e, call) => (call === 2 ? new TypeError("Failed to fetch") : ok));

    const summary = await runSync(store, send);
    expect(calls).toHaveLength(2); // الثالثة لم تُرسل بعد انقطاع الشبكة
    expect(summary).toMatchObject({ synced: 1, stoppedReason: "NETWORK", remaining: 2 });
    const second = await store.get(entries[1]!.idempotencyKey);
    expect(second).toMatchObject({ status: "pending", attempts: 1, lastError: { code: "NETWORK" } });
    expect((await store.get(entries[2]!.idempotencyKey))?.status).toBe("pending");
  });

  it("replays with the same key after a lost response; the server reports duplicate", async () => {
    const store = createMemoryOutbox("u", "t");
    const e = makeEntry("u", "t");
    await store.append(e);
    // المحاولة الأولى: الخادم سجّل الحركة لكن الرد ضاع (انقطاع) — المحاولة الثانية تعيد نفس المفتاح.
    const serverSeen = new Set<string>();
    const send: Sender = async (entry) => {
      const dup = serverSeen.has(entry.idempotencyKey);
      serverSeen.add(entry.idempotencyKey);
      if (!dup) throw new TypeError("connection reset");
      return { status: "synced", duplicate: true, message: "dup" };
    };
    await runSync(store, send);
    await runSync(store, send);
    expect(serverSeen.size).toBe(1);
    expect(await store.get(e.idempotencyKey)).toMatchObject({ status: "synced", duplicate: true, attempts: 2 });
  });

  it("keeps entries pending when the active store differs (never syncs into the wrong store)", async () => {
    const store = createMemoryOutbox("u", "t");
    const e = makeEntry("u", "t");
    await store.append(e);
    const { send } = recordingSender(() => ({
      status: "retry",
      stop: true,
      error: { code: "ACTIVE_STORE_MISMATCH", message: "افتح المتجر" },
    }));
    expect((await runSync(store, send)).stoppedReason).toBe("ACTIVE_STORE_MISMATCH");
    expect((await store.get(e.idempotencyKey))?.status).toBe("pending");
  });

  it("recovers entries stuck in syncing (tab closed mid-request)", async () => {
    const store = createMemoryOutbox("u", "t");
    const stuck = makeEntry("u", "t", { status: "syncing" });
    await store.append(stuck);
    expect(await recoverStuck(store, 99)).toBe(1);
    const { send, calls } = recordingSender(() => ok);
    await runSync(store, send);
    expect(calls).toEqual([stuck.idempotencyKey]);
  });

  it("failed entries are retried only on explicit request, with the same key", async () => {
    const store = createMemoryOutbox("u", "t");
    const e = makeEntry("u", "t", { status: "failed", lastError: { code: "VALIDATION", message: "x" } });
    await store.append(e);
    const { send, calls } = recordingSender(() => ok);
    await runSync(store, send);
    expect(calls).toEqual([]);
    await retryEntry(store, e.idempotencyKey);
    await runSync(store, send);
    expect(calls).toEqual([e.idempotencyKey]);
  });
});

describe("nextRetryDelay", () => {
  it("backs off exponentially and caps at five minutes", () => {
    expect([1, 2, 3, 4].map(nextRetryDelay)).toEqual([5_000, 10_000, 20_000, 40_000]);
    expect(nextRetryDelay(50)).toBe(300_000);
  });
});
