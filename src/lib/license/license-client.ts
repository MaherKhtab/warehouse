"use client";
// حالة الترخيص في المتصفح لكل (مستخدم + متجر)، مع محفّزات الفحص والتجديد:
//   - فحص محلي فوري عند الفتح، وكل دقيقة، وعند عودة التبويب — بلا أي طلب شبكة.
//   - تجديد من الخادم عند الفتح وعند عودة الاتصال، ثم مرة كل ساعة على الأكثر أثناء الاستخدام
//     (لا استطلاع مستمر يوقظ قاعدة البيانات السحابية).
import { useSyncExternalStore } from "react";
import { shouldLock, type LicenseVerdict } from "@/core/license/guard";
import { LicenseController, parseRenewResponse } from "./license-controller";
import { createMemoryLicenseStore, licenseScope, openIndexedDbLicenseStore, type LicenseStore } from "./license-store";

const CHECK_EVERY_MS = 60_000;
const RENEW_EVERY_MS = 60 * 60_000;
const MIN_RENEW_GAP_MS = 60_000;
/** مهل إعادة المحاولة وحدها حين يتعذر التجديد ولا شهادة سليمة على الجهاز (شبكة متقطعة، خادم يستيقظ). */
const RETRY_MS = [4_000, 12_000, 30_000, 60_000] as const;

export interface LicenseSnapshot {
  /** اكتمل أول فحص محلي (قبله لا يُعرض قفل حتى لا تومض الشاشة). */
  checked: boolean;
  verdict: LicenseVerdict | null;
  renewedAt: number | null;
  renewing: boolean;
  online: boolean;
  /** انتهت أول محاولة تجديد منذ فتح الصفحة (لا قفل لمتصل قبلها). */
  settled: boolean;
}

const INITIAL: LicenseSnapshot = { checked: false, verdict: null, renewedAt: null, renewing: false, online: true, settled: false };

let storePromise: Promise<LicenseStore> | null = null;
function licenseStore(): Promise<LicenseStore> {
  storePromise ??= openIndexedDbLicenseStore().catch(() => createMemoryLicenseStore());
  return storePromise;
}

async function fetchLicense() {
  const res = await fetch("/api/license", { method: "POST", credentials: "same-origin", cache: "no-store" });
  return parseRenewResponse(res);
}

class LicenseManager {
  #snapshot: LicenseSnapshot = INITIAL;
  #listeners = new Set<() => void>();
  #controller: Promise<LicenseController>;
  #lastRenewAttempt = 0;
  #retries = 0;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #detach: (() => void) | null = null;

  constructor(userId: string, tenantId: string) {
    this.#controller = licenseStore().then((store) => new LicenseController({ userId, tenantId }, { store, fetchLicense, now: Date.now }));
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    if (this.#listeners.size === 1) this.#attach();
    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size === 0) this.#detach?.();
    };
  };

  getSnapshot = (): LicenseSnapshot => this.#snapshot;

  #set(patch: Partial<LicenseSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...patch };
    this.#listeners.forEach((l) => l());
  }

  #attach(): void {
    const onOnline = () => {
      this.#set({ online: true });
      void this.renew();
    };
    const onOffline = () => this.#set({ online: false });
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void this.check();
      if (Date.now() - (this.#snapshot.renewedAt ?? 0) > RENEW_EVERY_MS) void this.renew();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(() => void this.check(), CHECK_EVERY_MS);
    this.#set({ online: navigator.onLine });
    void this.check().then(() => this.renew());
    this.#detach = () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
      clearTimeout(this.#retryTimer);
      this.#detach = null;
    };
  }

  async check(): Promise<void> {
    const result = await (await this.#controller).check();
    this.#set({ checked: true, verdict: result.verdict, renewedAt: result.renewedAt });
  }

  /** تجديد من الخادم (لا يعمل دون اتصال، ولا أكثر من مرة في الدقيقة إلا بطلب صريح). */
  async renew(force = false): Promise<void> {
    if (!navigator.onLine || this.#snapshot.renewing) return;
    if (!force && Date.now() - this.#lastRenewAttempt < MIN_RENEW_GAP_MS) return;
    this.#lastRenewAttempt = Date.now();
    this.#set({ renewing: true });
    try {
      const result = await (await this.#controller).renew();
      this.#set({ checked: true, verdict: result.verdict, renewedAt: result.renewedAt });
    } finally {
      this.#set({ renewing: false, settled: true });
      this.#scheduleRetry();
    }
  }

  /** بلا شهادة سليمة والجهاز متصل: نعيد المحاولة وحدنا بدل أن ننتظر ضغطة المستخدم. */
  #scheduleRetry(): void {
    clearTimeout(this.#retryTimer);
    const v = this.#snapshot.verdict;
    if (!v || v.ok || v.reason === "revoked") {
      this.#retries = 0;
      return;
    }
    const wait = RETRY_MS[Math.min(this.#retries++, RETRY_MS.length - 1)];
    this.#retryTimer = setTimeout(() => void this.renew(true), wait);
  }
}

const managers = new Map<string, LicenseManager>();

function getManager(userId: string, tenantId: string): LicenseManager {
  const scope = licenseScope(userId, tenantId);
  let m = managers.get(scope);
  if (!m) {
    m = new LicenseManager(userId, tenantId);
    managers.set(scope, m);
  }
  return m;
}

const serverSnapshot = (): LicenseSnapshot => INITIAL;

export function useLicense(userId: string, tenantId: string) {
  const manager = getManager(userId, tenantId);
  const snapshot = useSyncExternalStore(manager.subscribe, manager.getSnapshot, serverSnapshot);
  return { snapshot, manager };
}

/**
 * سبب منع العمليات محلياً إن كان الترخيص مقفلاً (للطابور قبل حفظ أي حركة)، وإلا null.
 * قبل اكتمال أول فحص لا يُمنع شيء (الفحص يستغرق أجزاء من الثانية من IndexedDB).
 */
export function licenseBlock(userId: string, tenantId: string): string | null {
  const s = managers.get(licenseScope(userId, tenantId))?.getSnapshot();
  return s && shouldLock(s) ? "ترخيص العمل على هذا الجهاز مقفل؛ اتصل بالإنترنت لتجديد الاشتراك" : null;
}
