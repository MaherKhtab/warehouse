// مُنشئ سجلات طابور للاختبارات.
import type { OutboxEntry } from "../../src/lib/offline/types";

let seq = 0;
export function makeEntry(userId: string, tenantId: string, over: Partial<OutboxEntry> = {}): OutboxEntry {
  seq += 1;
  return {
    idempotencyKey: `key-${seq}-${Math.random().toString(36).slice(2)}`,
    userId,
    tenantId,
    payload: { kind: "receipt", variantId: "v", locationId: "l", quantity: "1" },
    summary: { kindLabel: "استلام", item: "SKU", route: "WH1", quantity: "1" },
    status: "pending",
    attempts: 0,
    lastError: null,
    createdAt: 1_000 + seq,
    updatedAt: 1_000 + seq,
    syncedAt: null,
    dismissed: false,
    ...over,
  };
}
