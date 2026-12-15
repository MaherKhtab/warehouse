// تخزين ترخيص الأوفلاين على الجهاز (IndexedDB) — قاعدة مستقلة تماماً عن طابور الحركات:
// إلغاء الترخيص أو قفله لا يلمس الحركات المعلّقة (warehouse-outbox:*) إطلاقاً.
// سجل واحد لكل (مستخدم + متجر)، مفتاحه scope.
import type { StoredLicense } from "@/core/license/guard";

export const LICENSE_DB = "warehouse-license:v1";
const STORE = "licenses";

export interface LicenseStore {
  get(scope: string): Promise<StoredLicense | null>;
  put(record: StoredLicense): Promise<void>;
}

export function licenseScope(userId: string, tenantId: string): string {
  return `${userId}:${tenantId}`;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

export async function openIndexedDbLicenseStore(
  factory: IDBFactory | undefined = typeof indexedDB === "undefined" ? undefined : indexedDB,
): Promise<LicenseStore> {
  if (!factory) throw new Error("IndexedDB unavailable");
  const open = factory.open(LICENSE_DB, 1);
  open.onupgradeneeded = () => {
    if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE, { keyPath: "scope" });
  };
  const db = await request(open);
  return {
    async get(scope) {
      const tx = db.transaction(STORE, "readonly");
      const found = (await request(tx.objectStore(STORE).get(scope))) as StoredLicense | undefined;
      return found ?? null;
    },
    async put(record) {
      const tx = db.transaction(STORE, "readwrite");
      await request(tx.objectStore(STORE).put(record));
    },
  };
}

/** بديل في الذاكرة حين لا يتوفر IndexedDB (وضع خاص قديم): الترخيص يحتاج اتصالاً عند كل فتح. */
export function createMemoryLicenseStore(): LicenseStore {
  const map = new Map<string, StoredLicense>();
  return {
    get: async (scope) => map.get(scope) ?? null,
    put: async (record) => {
      map.set(record.scope, { ...record });
    },
  };
}
