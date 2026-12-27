"use client";
// مدير الطابور في المتصفح: نسخة واحدة لكل (مستخدم + متجر) في التبويب.
// المحفّزات: فتح التطبيق، عودة الاتصال (online)، عودة التبويب للواجهة، تراجع أسي للمعلّق، وزر يدوي.
// تعدد التبويبات: navigator.locks يضمن أن تبويباً واحداً فقط يزامن الطابور في نفس اللحظة،
// وBroadcastChannel يحدّث عرض بقية التبويبات. idempotency_key يحمي الخادم حتى لو فشل كل ذلك.
import { useSyncExternalStore } from "react";
import { licenseBlock } from "@/lib/license/license-client";
import { syncQueuedMovementAction } from "@/server/actions/outbox";
import { OutboxStorageError, openIndexedDbOutbox, type OutboxStore } from "./outbox-store";
import { assessStorage, type StorageHealth } from "./storage-health";
import { nextRetryDelay, retryEntry, runSync, type Sender } from "./sync-engine";
import type { MovementSummary, OutboxEntry, OutboxError, OutboxPayload, SyncResult } from "./types";
import { outboxScope } from "./types";

const SYNCED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export interface OutboxSnapshot {
  /** تم فتح التخزين المحلي (أو تبيّن أنه غير متاح). */
  ready: boolean;
  /** IndexedDB متاح؛ إن لم يكن تُرسل الحركات مباشرة ولا تُحفظ دون اتصال. */
  available: boolean;
  online: boolean;
  syncing: boolean;
  entries: readonly OutboxEntry[];
  pending: number;
  failed: number;
  storageError: string | null;
  /** آخر سبب توقف للمزامنة (شبكة/جلسة/متجر مختلف) لعرضه للمستخدم. */
  blockedBy: OutboxError | null;
  /** يزداد مع كل حركة تتزامن — لتحديث بيانات الصفحة. */
  syncedVersion: number;
  /** سعة التخزين المحلي وحالة التخزين الدائم (تُراقب قبل الامتلاء). */
  storage: StorageHealth | null;
}

const INITIAL: OutboxSnapshot = {
  ready: false,
  available: true,
  online: true,
  syncing: false,
  entries: [],
  pending: 0,
  failed: 0,
  storageError: null,
  blockedBy: null,
  syncedVersion: 0,
  storage: null,
};

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

const sendToServer: Sender = (entry) =>
  syncQueuedMovementAction({
    idempotencyKey: entry.idempotencyKey,
    userId: entry.userId,
    tenantId: entry.tenantId,
    payload: entry.payload,
  });

class OutboxManager {
  readonly #userId: string;
  readonly #tenantId: string;
  readonly #lockName: string;
  #store: OutboxStore | null = null;
  #opening: Promise<void> | null = null;
  #snapshot: OutboxSnapshot = INITIAL;
  #listeners = new Set<() => void>();
  #channel: BroadcastChannel | null = null;
  #retryTimer: ReturnType<typeof setTimeout> | null = null;
  #running: Promise<void> | null = null;
  #rerun = false;
  #persistRequested = false;
  #detach: (() => void) | null = null;

  constructor(userId: string, tenantId: string) {
    this.#userId = userId;
    this.#tenantId = tenantId;
    this.#lockName = `warehouse-outbox-sync:${outboxScope(userId, tenantId)}`;
  }

  /* ── useSyncExternalStore ── */
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    if (this.#listeners.size === 1) this.#attach();
    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size === 0) this.#detach?.();
    };
  };

  getSnapshot = (): OutboxSnapshot => this.#snapshot;

  #set(patch: Partial<OutboxSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...patch };
    this.#listeners.forEach((l) => l());
  }

  /* ── دورة الحياة ── */
  #attach(): void {
    const onOnline = () => {
      this.#set({ online: true });
      void this.syncNow();
    };
    const onOffline = () => this.#set({ online: false });
    const onVisible = () => {
      if (document.visibilityState === "visible") void this.syncNow();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);

    if (typeof BroadcastChannel !== "undefined") {
      this.#channel = new BroadcastChannel(this.#lockName);
      this.#channel.onmessage = () => void this.#refresh();
    }
    this.#set({ online: navigator.onLine });
    void this.#open().then(() => this.syncNow()); // المزامنة عند فتح التطبيق

    this.#detach = () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
      this.#channel?.close();
      this.#channel = null;
      if (this.#retryTimer) clearTimeout(this.#retryTimer);
      this.#detach = null;
    };
  }

  #open(): Promise<void> {
    this.#opening ??= (async () => {
      try {
        this.#store = await openIndexedDbOutbox(this.#userId, this.#tenantId);
        await this.#store.pruneSynced(Date.now() - SYNCED_RETENTION_MS);
        this.#set({ ready: true, available: true });
        await this.#refresh();
        void this.#checkStorage();
      } catch (error) {
        this.#set({
          ready: true,
          available: false,
          storageError:
            error instanceof OutboxStorageError ? error.message : "التخزين المحلي غير متاح؛ الحركات تحتاج اتصالاً",
        });
      }
    })();
    return this.#opening;
  }

  async #refresh(): Promise<void> {
    if (!this.#store) return;
    const entries = await this.#store.list();
    const pending = entries.filter((e) => e.status === "pending" || e.status === "syncing").length;
    const failed = entries.filter((e) => e.status === "failed" && !e.dismissed).length;
    this.#set({ entries, pending, failed });
  }

  #broadcast(): void {
    this.#channel?.postMessage("changed");
  }

  /** يطلب تخزيناً دائماً حتى لا يمسح المتصفح الطابور عند ضيق المساحة. */
  async #requestPersistence(): Promise<void> {
    if (this.#persistRequested) return;
    this.#persistRequested = true;
    try {
      if (navigator.storage?.persisted && !(await navigator.storage.persisted())) {
        await navigator.storage.persist?.();
      }
    } catch {
      // غير مدعوم أو مرفوض: الطابور يبقى يعمل، مع احتمال الحذف عند ضيق المساحة.
    }
    await this.#checkStorage();
  }

  /** يقيس السعة والتخزين الدائم دون أن يمنع أي حفظ (التحذير فقط). */
  async #checkStorage(): Promise<void> {
    try {
      const storage = navigator.storage;
      const [estimate, persisted] = await Promise.all([
        storage?.estimate ? storage.estimate() : Promise.resolve(null),
        storage?.persisted ? storage.persisted() : Promise.resolve(null),
      ]);
      this.#set({ storage: assessStorage(estimate, persisted) });
    } catch {
      this.#set({ storage: assessStorage(null, null) });
    }
  }

  /* ── العمليات ── */

  /**
   * يضيف حركة إلى الطابور (بمفتاح جديد ثابت) ثم يحاول مزامنتها فوراً.
   * يعيد حالة الحركة بعد المحاولة: synced / failed / pending (دون اتصال).
   * إن كان التخزين المحلي غير متاح تُرسل مباشرة دون حفظ.
   */
  async enqueue(
    payload: OutboxPayload,
    summary: MovementSummary,
    /** أقصى انتظار للرد: بعده تعود العملية محفوظة (pending) ويكمل إرسالها في الخلفية، فلا يقف الكاشير أمام خادم بطيء. */
    patience = Number.POSITIVE_INFINITY,
  ): Promise<{ entry?: OutboxEntry; direct?: SyncResult }> {
    // حارس الترخيص: لا تُقبل حركة جديدة والترخيص مقفل (انتهى/أُلغي/تلاعب بالساعة). المعلّق سابقاً لا يُمس.
    const blocked = licenseBlock(this.#userId, this.#tenantId);
    if (blocked) return { direct: { status: "rejected", error: { code: "LICENSE_LOCKED", message: blocked } } };
    await this.#open();
    const now = Date.now();
    const entry: OutboxEntry = {
      idempotencyKey: newKey(),
      userId: this.#userId,
      tenantId: this.#tenantId,
      payload,
      summary,
      status: "pending",
      attempts: 0,
      lastError: null,
      createdAt: now,
      updatedAt: now,
      syncedAt: null,
      dismissed: false,
    };

    if (!this.#store) {
      // بلا تخزين محلي: إرسال مباشر (يتطلب اتصالاً). المفتاح يحمي من التكرار عند إعادة المحاولة.
      try {
        return { direct: await sendToServer(entry) };
      } catch {
        return {
          direct: {
            status: "rejected",
            error: { code: "NETWORK", message: "لا يوجد اتصال، والتخزين المحلي غير متاح لحفظ الحركة" },
          },
        };
      }
    }

    await this.#store.append(entry); // قد يرمي QUOTA — تعرضه الواجهة
    void (this.#persistRequested ? this.#checkStorage() : this.#requestPersistence());
    await this.#refresh();
    this.#broadcast();
    const syncing = this.syncNow();
    if (Number.isFinite(patience)) await Promise.race([syncing, new Promise((r) => setTimeout(r, patience))]);
    else await syncing;
    return { entry: await this.#store.get(entry.idempotencyKey) };
  }

  /** مزامنة الآن (تلقائية أو يدوية). لا تعمل دون اتصال، ولا تتزامن مع تبويب آخر. */
  async syncNow(): Promise<void> {
    await this.#open();
    const store = this.#store;
    if (!store) return;
    if (!navigator.onLine) {
      this.#set({ online: false });
      return;
    }
    if (this.#running) {
      this.#rerun = true; // سيُعاد التشغيل بعد انتهاء الجولة الحالية
      return this.#running;
    }
    this.#running = (async () => {
      do {
        this.#rerun = false;
        this.#set({ syncing: true });
        const before = this.#snapshot.syncedVersion;
        const summary = await this.#withLock(() => runSync(store, sendToServer));
        await this.#refresh();
        this.#set({
          syncing: false,
          blockedBy: summary?.stoppedReason
            ? ((await store.list()).find((e) => e.status === "pending" && e.lastError)?.lastError ?? null)
            : null,
          syncedVersion: before + (summary?.synced ?? 0),
        });
        if (summary) this.#broadcast();
      } while (this.#rerun);
      this.#scheduleRetry();
    })().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  /** يعيد null إن كان تبويب آخر يزامن الآن (سيبث التغييرات عند انتهائه). */
  async #withLock<T>(fn: () => Promise<T>): Promise<T | null> {
    if (typeof navigator !== "undefined" && navigator.locks) {
      return navigator.locks.request(this.#lockName, { ifAvailable: true }, async (lock) => (lock ? fn() : null));
    }
    return fn();
  }

  #scheduleRetry(): void {
    if (this.#retryTimer) clearTimeout(this.#retryTimer);
    this.#retryTimer = null;
    const waiting = this.#snapshot.entries.filter((e) => e.status === "pending");
    if (waiting.length === 0 || this.#listeners.size === 0) return;
    const attempts = Math.min(...waiting.map((e) => e.attempts));
    this.#retryTimer = setTimeout(() => void this.syncNow(), nextRetryDelay(attempts));
  }

  async retry(key: string): Promise<void> {
    if (!this.#store) return;
    await retryEntry(this.#store, key);
    await this.#refresh();
    this.#broadcast();
    await this.syncNow();
  }

  /** إخفاء حركة فاشلة من القائمة. السجل يبقى في الطابور (للإلحاق فقط) ولا يُرسل. */
  async dismiss(key: string): Promise<void> {
    if (!this.#store) return;
    const entry = await this.#store.get(key);
    if (!entry || entry.status !== "failed") return;
    await this.#store.update(key, { dismissed: true });
    await this.#refresh();
    this.#broadcast();
  }
}

const managers = new Map<string, OutboxManager>();

export function getOutbox(userId: string, tenantId: string): OutboxManager {
  const scope = outboxScope(userId, tenantId);
  let manager = managers.get(scope);
  if (!manager) {
    manager = new OutboxManager(userId, tenantId);
    managers.set(scope, manager);
  }
  return manager;
}

const serverSnapshot = (): OutboxSnapshot => INITIAL;

/** حالة الطابور للمستخدم والمتجر الحاليين (معزولة تماماً عن أي متجر أو مستخدم آخر). */
export function useOutbox(userId: string, tenantId: string) {
  const manager = getOutbox(userId, tenantId);
  const snapshot = useSyncExternalStore(manager.subscribe, manager.getSnapshot, serverSnapshot);
  return { snapshot, manager };
}

export type { OutboxManager };
