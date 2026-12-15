// منسّق الترخيص على الجهاز: فحص محلي (بلا شبكة) وتجديد من الخادم عند الاتصال.
// بلا React ولا Next — التبعيات (التخزين، الطلب، الساعة) تُحقن، فيُختبر كما هو.
//
// القواعد:
//   - التجديد الناجح يستبدل الشهادة، ويعاير الساعة (offset = وقت الخادم − وقت الجهاز)، ويرفع أي قفل.
//   - رفض الخادم (موقوف/منتهٍ) يلغي الشهادة المحلية فوراً ويحفظ قفلاً لا يُرفع إلا بتجديد ناجح.
//   - تعذّر الوصول للخادم (شبكة/جلسة/خطأ) لا يغيّر شيئاً: يُعتمد على الشهادة المحلية.
//   - إرجاع الساعة أو شهادة لا يُتحقق منها يُحفظ كقفل دائم حتى التجديد (لا يكفي تصحيح الساعة).
import { verifyLicenseToken } from "@/core/license/certificate";
import { evaluateLicense, isStickyLock, type LicenseExpectation, type LicenseVerdict, type StoredLicense } from "@/core/license/guard";
import { licenseScope, type LicenseStore } from "./license-store";

export type RenewResponse =
  | { kind: "granted"; token: string; publicKey: string; serverTime: number }
  | { kind: "revoked"; reason: string; message: string }
  | { kind: "unavailable" };

export interface LicenseDeps {
  store: LicenseStore;
  fetchLicense: () => Promise<RenewResponse>;
  now: () => number;
}

export interface LicenseCheck {
  verdict: LicenseVerdict;
  /** آخر تجديد ناجح (وقت مصحَّح) أو null. */
  renewedAt: number | null;
}

export class LicenseController {
  readonly scope: string;
  /** العمليات متسلسلة: فحص دوري لا يكتب فوق شهادة جديدة كتبها تجديد متزامن. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly expect: LicenseExpectation,
    private readonly deps: LicenseDeps,
  ) {
    this.scope = licenseScope(expect.userId, expect.tenantId);
  }

  #serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn, fn);
    this.#queue = run.catch(() => undefined);
    return run;
  }

  /** فحص محلي كامل (توقيع، هوية، مدة، ساعة) دون أي طلب شبكة. يحفظ last_seen والأقفال الدائمة. */
  check(): Promise<LicenseCheck> {
    return this.#serial(() => this.#check());
  }

  /** يطلب شهادة جديدة من الخادم ويطبّق الرد، ثم يعيد الفحص المحلي. */
  async renew(): Promise<LicenseCheck> {
    let response: RenewResponse;
    try {
      response = await this.deps.fetchLicense();
    } catch {
      response = { kind: "unavailable" };
    }
    return this.#serial(() => this.#apply(response));
  }

  async #check(): Promise<LicenseCheck> {
    const record = await this.deps.store.get(this.scope);
    const { verdict, lastSeen } = await evaluateLicense(record, this.expect, this.deps.now());
    if (record) {
      const lock =
        !verdict.ok && !record.lock && isStickyLock(verdict.reason) ? { reason: verdict.reason, message: "", at: lastSeen } : record.lock;
      if (lock !== record.lock || lastSeen !== record.lastSeen) await this.deps.store.put({ ...record, lastSeen, lock });
    }
    return { verdict, renewedAt: record?.renewedAt ?? null };
  }

  async #apply(response: RenewResponse): Promise<LicenseCheck> {
    const existing = await this.deps.store.get(this.scope);

    if (response.kind === "granted") {
      const payload = await verifyLicenseToken(response.token, response.publicKey);
      // رد لا يُتحقق منه أو لهوية أخرى لا يُحفظ — نبقى على الشهادة الحالية
      if (payload && payload.tenantId === this.expect.tenantId && payload.userId === this.expect.userId) {
        const record: StoredLicense = {
          scope: this.scope,
          token: response.token,
          publicKey: response.publicKey,
          offsetMs: response.serverTime - this.deps.now(),
          lastSeen: response.serverTime,
          renewedAt: response.serverTime,
          lock: null,
        };
        await this.deps.store.put(record);
      }
    } else if (response.kind === "revoked") {
      const at = existing ? existing.lastSeen : this.deps.now();
      await this.deps.store.put({
        scope: this.scope,
        token: null, // إلغاء الترخيص المحلي — الحركات المعلّقة في قاعدة الطابور المستقلة لا تُمس
        publicKey: existing?.publicKey ?? null,
        offsetMs: existing?.offsetMs ?? 0,
        lastSeen: existing?.lastSeen ?? at,
        renewedAt: existing?.renewedAt ?? null,
        lock: { reason: "revoked", message: response.message, at },
      });
    }
    return this.#check();
  }
}

/** يحوّل رد /api/license إلى RenewResponse (أي رد غير متوقع = غير متاح، لا إلغاء). */
export async function parseRenewResponse(res: Response): Promise<RenewResponse> {
  if (res.redirected || !(res.headers.get("content-type") ?? "").includes("application/json")) return { kind: "unavailable" };
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.ok && body?.status === "granted" && typeof body.token === "string" && typeof body.publicKey === "string" && typeof body.serverTime === "number") {
    return { kind: "granted", token: body.token, publicKey: body.publicKey, serverTime: body.serverTime };
  }
  if (res.status === 403 && body?.status === "revoked") {
    return { kind: "revoked", reason: String(body.reason ?? ""), message: typeof body.message === "string" ? body.message : "" };
  }
  return { kind: "unavailable" };
}
