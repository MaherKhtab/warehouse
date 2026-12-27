// محرك المزامنة — منطق نقي بلا اعتماد على المتصفح (قابل للاختبار بالكامل).
// يرسل الحركات المعلّقة بترتيب إنشائها، بنفس idempotency_key الأصلي في كل محاولة:
// الخادم يضمن ألا تتكرر الحركة مهما أُعيد إرسالها.
import type { OutboxStore } from "./outbox-store";
import type { OutboxEntry, SyncResult } from "./types";

export type Sender = (entry: OutboxEntry) => Promise<SyncResult>;

export interface SyncSummary {
  synced: number;
  failed: number;
  remaining: number;
  /** توقف المحرك قبل إنهاء الطابور (شبكة/جلسة/متجر مختلف). */
  stoppedReason: string | null;
}

/** المحاولة التالية لحركة معلّقة: تراجع أسي من 5 ثوانٍ حتى 5 دقائق. */
export function nextRetryDelay(attempts: number): number {
  return Math.min(5_000 * 2 ** Math.max(0, attempts - 1), 300_000);
}

/** يعيد الحركات العالقة في "syncing" (تبويب أُغلق أثناء الإرسال) إلى "pending". آمن بفضل idempotency_key. */
export async function recoverStuck(store: OutboxStore, now: number): Promise<number> {
  let recovered = 0;
  for (const e of await store.list()) {
    if (e.status === "syncing") {
      await store.update(e.idempotencyKey, { status: "pending", updatedAt: now });
      recovered += 1;
    }
  }
  return recovered;
}

/**
 * يرسل كل الحركات المعلّقة بالترتيب. يجب تشغيله داخل قفل يمنع تشغيلاً متزامناً آخر لنفس الطابور.
 * - synced   → متزامنة.
 * - rejected → فاشلة مع السبب (لا إعادة تلقائية؛ المستخدم يعيد المحاولة أو يخفيها). يُكمل لما بعدها.
 * - retry    → تبقى معلّقة؛ إن كان stop (شبكة/جلسة) يتوقف المحرك فوراً حفاظاً على الترتيب.
 * - استثناء من المرسِل (مثل انقطاع الشبكة أثناء الطلب) يُعامل كـ retry مع توقف.
 */
export async function runSync(store: OutboxStore, send: Sender, now: () => number = Date.now): Promise<SyncSummary> {
  await recoverStuck(store, now());
  const summary: SyncSummary = { synced: 0, failed: 0, remaining: 0, stoppedReason: null };
  const pending = (await store.list()).filter((e) => e.status === "pending");

  for (let i = 0; i < pending.length; i++) {
    const entry = pending[i] as OutboxEntry;
    await store.update(entry.idempotencyKey, { status: "syncing", updatedAt: now() });

    let result: SyncResult;
    try {
      result = await send(entry);
    } catch (error) {
      result = {
        status: "retry",
        stop: true,
        error: { code: "NETWORK", message: error instanceof Error ? error.message : "تعذر الاتصال بالخادم" },
      };
    }

    const attempts = entry.attempts + 1;
    if (result.status === "synced") {
      await store.update(entry.idempotencyKey, {
        status: "synced",
        attempts,
        lastError: null,
        syncedAt: now(),
        duplicate: result.duplicate,
        receipt: result.receipt,
        updatedAt: now(),
      });
      summary.synced += 1;
    } else if (result.status === "rejected") {
      await store.update(entry.idempotencyKey, { status: "failed", attempts, lastError: result.error, updatedAt: now() });
      summary.failed += 1;
    } else {
      await store.update(entry.idempotencyKey, { status: "pending", attempts, lastError: result.error, updatedAt: now() });
      if (result.stop) {
        summary.stoppedReason = result.error.code;
        summary.remaining = pending.length - i;
        return summary;
      }
      summary.remaining += 1;
    }
  }
  return summary;
}

/** إعادة حركة فاشلة إلى الطابور (بنفس مفتاحها الأصلي) بطلب صريح من المستخدم. */
export async function retryEntry(store: OutboxStore, key: string, now: number = Date.now()): Promise<void> {
  const entry = await store.get(key);
  if (!entry || entry.status !== "failed") return;
  await store.update(key, { status: "pending", updatedAt: now });
}
