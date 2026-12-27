// تخزين طابور الحركات محلياً في IndexedDB.
// العزل: قاعدة IndexedDB مستقلة لكل (مستخدم + متجر) على نفس الجهاز، وكل سجل يحمل معرّفيه أيضاً.
// الإلحاق فقط: الحركة تُضاف مرة واحدة بمفتاحها الأصلي، ولا يتغير منها إلا حقول الحالة.
import type { OutboxEntry, OutboxError, OutboxReceipt, OutboxStatus } from "./types";

const DB_PREFIX = "warehouse-outbox:v1";
const STORE = "entries";
const SCOPE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

/** الحقول القابلة للتحديث فقط — المفتاح والحمولة والنطاق ثابتة. */
export type OutboxPatch = Partial<{
  status: OutboxStatus;
  attempts: number;
  lastError: OutboxError | null;
  updatedAt: number;
  syncedAt: number | null;
  dismissed: boolean;
  duplicate: boolean;
  receipt: OutboxReceipt;
}>;

export interface OutboxStore {
  readonly userId: string;
  readonly tenantId: string;
  /** يضيف حركة جديدة؛ يرفض إن وُجد نفس المفتاح (لا استبدال). */
  append(entry: OutboxEntry): Promise<void>;
  get(key: string): Promise<OutboxEntry | undefined>;
  update(key: string, patch: OutboxPatch): Promise<OutboxEntry>;
  /** كل السجلات بترتيب الإنشاء. */
  list(): Promise<OutboxEntry[]>;
  /** تنظيف دوري: يحذف فقط الحركات المتزامنة الأقدم من الحد. الحركات غير المتزامنة لا تُحذف أبداً. */
  pruneSynced(olderThan: number): Promise<number>;
  close(): void;
}

export type OutboxStorageErrorCode = "UNAVAILABLE" | "QUOTA" | "DUPLICATE_KEY" | "NOT_FOUND" | "SCOPE";

export class OutboxStorageError extends Error {
  constructor(
    readonly code: OutboxStorageErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "OutboxStorageError";
  }
}

function assertScope(userId: string, tenantId: string): void {
  if (!SCOPE_ID_RE.test(userId) || !SCOPE_ID_RE.test(tenantId)) {
    throw new OutboxStorageError("SCOPE", "معرّف المستخدم أو المتجر غير صالح للطابور المحلي");
  }
}

function assertEntryScope(store: { userId: string; tenantId: string }, entry: OutboxEntry): void {
  if (entry.userId !== store.userId || entry.tenantId !== store.tenantId) {
    throw new OutboxStorageError("SCOPE", "الحركة لا تتبع المستخدم والمتجر الحاليين");
  }
}

function applyPatch(entry: OutboxEntry, patch: OutboxPatch): OutboxEntry {
  const next = { ...entry };
  if (patch.status !== undefined) next.status = patch.status;
  if (patch.attempts !== undefined) next.attempts = patch.attempts;
  if (patch.lastError !== undefined) next.lastError = patch.lastError;
  if (patch.syncedAt !== undefined) next.syncedAt = patch.syncedAt;
  if (patch.dismissed !== undefined) next.dismissed = patch.dismissed;
  if (patch.duplicate !== undefined) next.duplicate = patch.duplicate;
  if (patch.receipt !== undefined) next.receipt = patch.receipt;
  next.updatedAt = patch.updatedAt ?? Date.now();
  return next;
}

function isQuotaError(error: unknown): boolean {
  return error instanceof DOMException && (error.name === "QuotaExceededError" || error.code === 22);
}

function toStorageError(error: unknown): unknown {
  if (error instanceof OutboxStorageError) return error;
  if (isQuotaError(error)) {
    return new OutboxStorageError("QUOTA", "مساحة التخزين على الجهاز ممتلئة؛ أفرغ مساحة ثم أعد المحاولة", { cause: error });
  }
  if (error instanceof DOMException && error.name === "ConstraintError") {
    return new OutboxStorageError("DUPLICATE_KEY", "الحركة موجودة مسبقاً في الطابور", { cause: error });
  }
  return error;
}

/* ─────────────────────────── IndexedDB ─────────────────────────── */

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    // خطأ الطلب (مثل ConstraintError عند مفتاح مكرر) يصل للمعاملة قبل ضبط tx.error؛ نأخذه من مصدره.
    tx.onerror = (event) => {
      const source = event.target as IDBRequest | null;
      reject(source?.error ?? tx.error ?? new DOMException("transaction failed", "UnknownError"));
    };
    tx.onabort = () => reject(tx.error ?? new DOMException("transaction aborted", "AbortError"));
  });
}

export function outboxDatabaseName(userId: string, tenantId: string): string {
  assertScope(userId, tenantId);
  return `${DB_PREFIX}:${userId}:${tenantId}`;
}

/** يفتح (أو ينشئ) قاعدة الطابور لهذا المستخدم وهذا المتجر فقط. */
export async function openIndexedDbOutbox(
  userId: string,
  tenantId: string,
  factory: IDBFactory | undefined = typeof indexedDB === "undefined" ? undefined : indexedDB,
): Promise<OutboxStore> {
  const name = outboxDatabaseName(userId, tenantId);
  if (!factory) throw new OutboxStorageError("UNAVAILABLE", "التخزين المحلي غير متاح في هذا المتصفح");

  let db: IDBDatabase;
  try {
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = factory.open(name, 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore(STORE, { keyPath: "idempotencyKey" });
        store.createIndex("createdAt", "createdAt");
        store.createIndex("status", "status");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new OutboxStorageError("UNAVAILABLE", "التخزين المحلي محجوب بتبويب آخر"));
    });
  } catch (error) {
    if (error instanceof OutboxStorageError) throw error;
    throw new OutboxStorageError("UNAVAILABLE", "تعذر فتح التخزين المحلي (وضع التصفح الخاص أو إعدادات المتصفح)", {
      cause: error,
    });
  }
  // نسخة أحدث من التطبيق في تبويب آخر تطلب الترقية: نغلق بأمان.
  db.onversionchange = () => db.close();

  const self: OutboxStore = {
    userId,
    tenantId,
    async append(entry) {
      assertEntryScope(self, entry);
      try {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).add(entry); // add (لا put): يرفض المفتاح المكرر
        await done(tx);
      } catch (error) {
        throw toStorageError(error);
      }
    },
    async get(key) {
      const tx = db.transaction(STORE, "readonly");
      return (await request(tx.objectStore(STORE).get(key))) as OutboxEntry | undefined;
    },
    async update(key, patch) {
      try {
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        const current = (await request(store.get(key))) as OutboxEntry | undefined;
        if (!current) throw new OutboxStorageError("NOT_FOUND", "الحركة غير موجودة في الطابور");
        const next = applyPatch(current, patch);
        store.put(next);
        await done(tx);
        return next;
      } catch (error) {
        throw toStorageError(error);
      }
    },
    async list() {
      const tx = db.transaction(STORE, "readonly");
      return (await request(tx.objectStore(STORE).index("createdAt").getAll())) as OutboxEntry[];
    },
    async pruneSynced(olderThan) {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const all = (await request(store.getAll())) as OutboxEntry[];
      let removed = 0;
      for (const e of all) {
        if (e.status === "synced" && (e.syncedAt ?? e.updatedAt) < olderThan) {
          store.delete(e.idempotencyKey);
          removed += 1;
        }
      }
      await done(tx);
      return removed;
    },
    close() {
      db.close();
    },
  };
  return self;
}

/* ─────────────────────────── ذاكرة (للاختبارات/الاحتياط) ─────────────────────────── */

export function createMemoryOutbox(userId: string, tenantId: string): OutboxStore {
  assertScope(userId, tenantId);
  const rows = new Map<string, OutboxEntry>();
  const self: OutboxStore = {
    userId,
    tenantId,
    async append(entry) {
      assertEntryScope(self, entry);
      if (rows.has(entry.idempotencyKey)) throw new OutboxStorageError("DUPLICATE_KEY", "الحركة موجودة مسبقاً في الطابور");
      rows.set(entry.idempotencyKey, structuredClone(entry));
    },
    async get(key) {
      const e = rows.get(key);
      return e ? structuredClone(e) : undefined;
    },
    async update(key, patch) {
      const current = rows.get(key);
      if (!current) throw new OutboxStorageError("NOT_FOUND", "الحركة غير موجودة في الطابور");
      const next = applyPatch(current, patch);
      rows.set(key, next);
      return structuredClone(next);
    },
    async list() {
      return [...rows.values()].sort((a, b) => a.createdAt - b.createdAt).map((e) => structuredClone(e));
    },
    async pruneSynced(olderThan) {
      let removed = 0;
      for (const [k, e] of rows) {
        if (e.status === "synced" && (e.syncedAt ?? e.updatedAt) < olderThan) {
          rows.delete(k);
          removed += 1;
        }
      }
      return removed;
    },
    close() {},
  };
  return self;
}
