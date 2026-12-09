// التكامل: مفاتيح API (تُخزَّن تجزئتها فقط)، Webhooks موقّعة HMAC-SHA256 من صندوق صادر بالمعاملة نفسها،
// واستيراد إشعارات الشحن المسبقة ASN بصيغة JSON أو CSV أو EDI X12 856.
import { createHash, createHmac, randomBytes } from "node:crypto";
import { DomainError } from "../db/errors";
import { assertUuid, withoutTenant, withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { createReceivingOrder } from "./inbound";

const toDate = (v: Date | string) => (v instanceof Date ? v : new Date(v));

// ═══════════════ مفاتيح API ═══════════════

export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  canWrite: boolean;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

const KEY_RE = /^wh_([a-z0-9]{10})_([A-Za-z0-9]{32})$/;
const ALNUM = "abcdefghijklmnopqrstuvwxyz0123456789";
const ALNUM_MIXED = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function randomString(alphabet: string, length: number): string {
  const bytes = randomBytes(length);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export function hashApiKey(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/** ينشئ مفتاحاً ويعيده مرة واحدة فقط؛ قاعدة البيانات تحفظ التجزئة والبادئة. */
export async function createApiKey(db: Database, tenantId: string, input: { name: string; canWrite: boolean }): Promise<{ id: string; key: string }> {
  if (!input.name.trim()) throw new DomainError("VALIDATION", "اسم المفتاح مطلوب");
  const prefix = randomString(ALNUM, 10);
  const key = `wh_${prefix}_${randomString(ALNUM_MIXED, 32)}`;
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO api_keys (tenant_id, name, prefix, key_hash, can_write) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, input.name.trim(), prefix, hashApiKey(key), input.canWrite],
    );
    return { id: (rows[0] as { id: string }).id, key };
  });
}

export async function revokeApiKey(db: Database, tenantId: string, id: string): Promise<void> {
  await withTenant(db, tenantId, (tx) => tx.query(`UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, [id]));
}

export async function listApiKeys(db: Database, tenantId: string): Promise<ApiKey[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; name: string; prefix: string; can_write: boolean; created_at: Date; last_used_at: Date | null; revoked_at: Date | null }>(
      `SELECT id, name, prefix, can_write, created_at, last_used_at, revoked_at FROM api_keys ORDER BY revoked_at NULLS FIRST, created_at DESC`,
    );
    return rows.map((r) => ({
      id: r.id, name: r.name, prefix: r.prefix, canWrite: r.can_write, createdAt: toDate(r.created_at),
      lastUsedAt: r.last_used_at ? toDate(r.last_used_at) : null, revokedAt: r.revoked_at ? toDate(r.revoked_at) : null,
    }));
  });
}

export interface ApiPrincipal {
  tenantId: string;
  keyId: string;
  prefix: string;
  canWrite: boolean;
}

/** يتحقق من مفتاح Bearer عبر دالة قاعدة البيانات (بصلاحية المالك، لا تكشف إلا المتجر لمفتاح صالح). */
export async function authenticateApiKey(db: Database, raw: string): Promise<ApiPrincipal | null> {
  const m = KEY_RE.exec(raw.trim());
  if (!m) return null;
  const prefix = m[1] as string;
  const row = await withoutTenant(db, async (tx) => {
    const { rows } = await tx.query<{ tenant_id: string; key_id: string; can_write: boolean }>(
      `SELECT tenant_id, key_id, can_write FROM app.resolve_api_key($1, $2)`,
      [prefix, hashApiKey(raw.trim())],
    );
    return rows[0] ?? null;
  });
  return row ? { tenantId: row.tenant_id, keyId: row.key_id, prefix, canWrite: row.can_write } : null;
}

/** قاعدة بسياق متجر المفتاح وهويته كفاعل (api_<prefix>) — يظهر في سجل التدقيق. */
export function apiDatabase(base: Database, principal: ApiPrincipal): Database {
  assertUuid(principal.tenantId, "tenantId");
  const actor = `api_${principal.prefix}`;
  return {
    boundTenantId: principal.tenantId,
    transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
      return base.transaction(async (tx) => {
        await tx.query("SELECT set_config('app.current_user_id', $1, true)", [actor]);
        return fn(tx);
      });
    },
  };
}

// ═══════════════ Webhooks ═══════════════

export const WEBHOOK_EVENTS = ["stock.moved", "order.picked", "shipment.dispatched", "receiving.closed"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export interface WebhookEndpoint {
  id: string;
  url: string;
  events: string[];
  isActive: boolean;
  createdAt: Date;
  pending: number;
  delivered: number;
  failed: number;
  lastError: string | null;
}

export async function createWebhook(db: Database, tenantId: string, input: { url: string; events: readonly string[] }): Promise<{ id: string; secret: string }> {
  const url = input.url.trim();
  if (!/^https?:\/\/\S{3,}$/.test(url) || url.length > 500) throw new DomainError("VALIDATION", "عنوان URL غير صالح");
  const events = input.events.filter((e): e is WebhookEvent => (WEBHOOK_EVENTS as readonly string[]).includes(e));
  if (events.length === 0) throw new DomainError("VALIDATION", "اختر حدثاً واحداً على الأقل");
  const secret = `whsec_${randomString(ALNUM_MIXED, 32)}`;
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO webhook_endpoints (tenant_id, url, secret, events) VALUES ($1, $2, $3, $4::text[]) RETURNING id`,
      [tenantId, url, secret, events],
    );
    return { id: (rows[0] as { id: string }).id, secret };
  });
}

export async function setWebhookActive(db: Database, tenantId: string, id: string, active: boolean): Promise<void> {
  await withTenant(db, tenantId, (tx) => tx.query(`UPDATE webhook_endpoints SET is_active = $2 WHERE id = $1`, [id, active]));
}

export async function listWebhooks(db: Database, tenantId: string): Promise<WebhookEndpoint[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; url: string; events: string[]; is_active: boolean; created_at: Date; pending: string; delivered: string; failed: string; last_error: string | null }>(
      `SELECT e.id, e.url, e.events, e.is_active, e.created_at,
              count(d.*) FILTER (WHERE d.status = 'pending')::text AS pending,
              count(d.*) FILTER (WHERE d.status = 'delivered')::text AS delivered,
              count(d.*) FILTER (WHERE d.status = 'failed')::text AS failed,
              (SELECT last_error FROM webhook_deliveries x WHERE x.endpoint_id = e.id AND x.last_error IS NOT NULL ORDER BY x.created_at DESC LIMIT 1) AS last_error
         FROM webhook_endpoints e LEFT JOIN webhook_deliveries d ON d.tenant_id = e.tenant_id AND d.endpoint_id = e.id
        GROUP BY e.tenant_id, e.id ORDER BY e.created_at DESC`,
    );
    return rows.map((r) => ({
      id: r.id, url: r.url, events: r.events, isActive: r.is_active, createdAt: toDate(r.created_at),
      pending: Number(r.pending), delivered: Number(r.delivered), failed: Number(r.failed), lastError: r.last_error,
    }));
  });
}

/** توقيع الطلب: sha256=HMAC(secret, timestamp + "." + body) — يتحقق المستقبل منه ويرفض القديم. */
export function signWebhook(secret: string, timestamp: string, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number }>;

const MAX_ATTEMPTS = 5;

/**
 * يرسل الإشعارات المعلّقة لمتجر: قراءة في معاملة، الإرسال خارجها (لا اتصال شبكة داخل معاملة)، ثم تحديث الحالة.
 * فشل الإرسال يزيد المحاولات؛ بعد 5 محاولات يصبح «فشل» نهائياً. معرّف التسليم ثابت ليكتشف المستقبل التكرار.
 */
export async function dispatchWebhooks(db: Database, tenantId: string, fetchImpl: FetchLike, limit = 50): Promise<{ delivered: number; failed: number }> {
  const pending = await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; event: string; payload: unknown; created_at: Date; url: string; secret: string }>(
      `SELECT d.id, d.event, d.payload, d.created_at, e.url, e.secret
         FROM webhook_deliveries d JOIN webhook_endpoints e ON e.tenant_id = d.tenant_id AND e.id = d.endpoint_id
        WHERE d.status = 'pending' AND e.is_active ORDER BY d.created_at LIMIT $1`,
      [limit],
    );
    return rows;
  });
  let delivered = 0;
  let failed = 0;
  for (const d of pending) {
    const body = JSON.stringify({ id: d.id, event: d.event, createdAt: toDate(d.created_at).toISOString(), data: d.payload });
    const timestamp = String(Math.floor(Date.now() / 1000));
    let error: string | null = null;
    try {
      const res = await fetchImpl(d.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-warehouse-event": d.event,
          "x-warehouse-delivery": d.id,
          "x-warehouse-timestamp": timestamp,
          "x-warehouse-signature": signWebhook(d.secret, timestamp, body),
        },
        body,
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) error = `HTTP ${res.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message.slice(0, 200) : "network error";
    }
    await withTenant(db, tenantId, (tx) =>
      tx.query(
        `UPDATE webhook_deliveries SET attempts = attempts + 1, last_error = $2,
                status = CASE WHEN $2::text IS NULL THEN 'delivered' WHEN attempts + 1 >= $3 THEN 'failed' ELSE 'pending' END,
                delivered_at = CASE WHEN $2::text IS NULL THEN now() ELSE NULL END
          WHERE id = $1`,
        [d.id, error, MAX_ATTEMPTS],
      ),
    );
    if (error) failed++;
    else delivered++;
  }
  return { delivered, failed };
}

// ═══════════════ ASN: JSON / CSV / EDI X12 856 ═══════════════

export interface AsnDocument {
  reference: string;
  supplier?: string;
  expectedOn?: string;
  /** الرمز يُطابق بالـ SKU أو الباركود. */
  lines: { code: string; quantity: number }[];
}

/** محلل X12 856 (Ship Notice) للمقاطع اللازمة: BSN (الرقم/التاريخ)، N1*SF (المورد)، DTM*017/011، LIN، SN1. */
export function parseX12Asn(text: string): AsnDocument {
  const segTerm = text.includes("~") ? "~" : "\n";
  const segments = text.split(segTerm).map((s) => s.trim()).filter(Boolean);
  const elemSep = segments[0]?.startsWith("ISA") ? (segments[0][3] ?? "*") : "*";
  const doc: AsnDocument = { reference: "", lines: [] };
  let code: string | null = null;
  for (const seg of segments) {
    const e = seg.split(elemSep);
    switch (e[0]) {
      case "BSN":
        doc.reference = e[2]?.trim() ?? "";
        break;
      case "N1":
        if (e[1] === "SF" || e[1] === "SU") doc.supplier = e[2]?.trim();
        break;
      case "DTM":
        if ((e[1] === "017" || e[1] === "011") && /^\d{8}$/.test(e[2] ?? "")) {
          const d = e[2] as string;
          doc.expectedOn = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
        }
        break;
      case "LIN": {
        // LIN*<id>*<qualifier>*<value>*<qualifier>*<value>... — نفضّل SKU البائع ثم الباركود
        code = null;
        for (let i = 2; i + 1 < e.length; i += 2) {
          const q = e[i];
          const v = e[i + 1]?.trim();
          if (!v) continue;
          if (q === "SK" || q === "VN" || q === "BP") { code = v; break; }
          if ((q === "UP" || q === "EN" || q === "UK") && !code) code = v;
        }
        break;
      }
      case "SN1": {
        const qty = Number(e[2]);
        if (code && qty > 0) doc.lines.push({ code, quantity: qty });
        code = null;
        break;
      }
      default:
        break;
    }
  }
  if (!doc.reference) throw new DomainError("VALIDATION", "مقطع BSN (رقم الإشعار) مفقود في ملف X12");
  if (doc.lines.length === 0) throw new DomainError("VALIDATION", "لا سطور LIN/SN1 في ملف X12");
  return doc;
}

/** CSV بسيط: سطر عنوان sku,quantity ثم السطور. الرقم والمورد يُمرَّران مع الطلب. */
export function parseCsvAsn(text: string, meta: { reference: string; supplier?: string; expectedOn?: string }): AsnDocument {
  const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const start = rows[0] && /[a-z]/i.test(rows[0].split(",")[1] ?? "") ? 1 : 0;
  const lines = rows.slice(start).map((l, i) => {
    const [code, qty] = l.split(",").map((x) => x.trim().replace(/^"|"$/g, ""));
    const quantity = Number(qty);
    if (!code || !(quantity > 0)) throw new DomainError("VALIDATION", `سطر CSV رقم ${i + 1 + start} غير صالح`);
    return { code, quantity };
  });
  if (!meta.reference.trim()) throw new DomainError("VALIDATION", "رقم الإشعار مطلوب");
  return { reference: meta.reference.trim(), supplier: meta.supplier, expectedOn: meta.expectedOn, lines };
}

export function parseJsonAsn(value: unknown): AsnDocument {
  const v = value as { reference?: unknown; supplier?: unknown; expectedOn?: unknown; lines?: unknown };
  if (typeof v?.reference !== "string" || !Array.isArray(v.lines)) throw new DomainError("VALIDATION", "صيغة JSON: {reference, lines:[{sku, quantity}]}");
  return {
    reference: v.reference,
    supplier: typeof v.supplier === "string" ? v.supplier : undefined,
    expectedOn: typeof v.expectedOn === "string" ? v.expectedOn : undefined,
    lines: v.lines.map((l: { sku?: unknown; barcode?: unknown; quantity?: unknown }) => {
      const code = typeof l?.sku === "string" ? l.sku : typeof l?.barcode === "string" ? l.barcode : "";
      const quantity = Number(l?.quantity);
      if (!code || !(quantity > 0)) throw new DomainError("VALIDATION", "كل سطر يحتاج sku (أو barcode) وكمية موجبة");
      return { code, quantity };
    }),
  };
}

/** يكشف الصيغة تلقائياً: ISA/ST*856 → X12، { → JSON، غير ذلك CSV. */
export function parseAsn(text: string, meta: { reference?: string; supplier?: string; expectedOn?: string } = {}): AsnDocument {
  const t = text.trim();
  if (/^ISA|^ST\*856|^GS\*/.test(t) || t.includes("BSN*")) return parseX12Asn(t);
  if (t.startsWith("{")) {
    try {
      return parseJsonAsn(JSON.parse(t));
    } catch (e) {
      if (e instanceof DomainError) throw e;
      throw new DomainError("VALIDATION", "JSON غير صالح");
    }
  }
  return parseCsvAsn(t, { reference: meta.reference ?? "", supplier: meta.supplier, expectedOn: meta.expectedOn });
}

/** يحوّل ASN إلى أمر استلام: يطابق الرموز بالـ SKU أو الباركود أو باركود وحدة القياس (مضروباً في معاملها). */
export async function importAsn(db: Database, tenantId: string, asn: AsnDocument): Promise<{ id: string; lines: number; unknown: string[] }> {
  const codes = [...new Set(asn.lines.map((l) => l.code))];
  const map = await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ code: string; variant_id: string; factor: string }>(
      `SELECT c.code, coalesce(v.id, u.variant_id) AS variant_id, coalesce(u.factor, 1)::text AS factor
         FROM unnest($1::text[]) AS c(code)
         LEFT JOIN product_variants v ON v.sku = c.code OR v.barcode = c.code
         LEFT JOIN variant_uoms u ON u.barcode = c.code
        WHERE v.id IS NOT NULL OR u.id IS NOT NULL`,
      [codes],
    );
    return new Map(rows.map((r) => [r.code, { variantId: r.variant_id, factor: Number(r.factor) }]));
  });
  const unknown = codes.filter((c) => !map.has(c));
  if (unknown.length > 0) throw new DomainError("VALIDATION", `رموز غير معروفة في الإشعار: ${unknown.join("، ")}`);
  const merged = new Map<string, number>();
  for (const l of asn.lines) {
    const m = map.get(l.code) as { variantId: string; factor: number };
    merged.set(m.variantId, (merged.get(m.variantId) ?? 0) + l.quantity * m.factor);
  }
  const { id } = await createReceivingOrder(db, tenantId, {
    reference: asn.reference,
    supplier: asn.supplier,
    expectedOn: asn.expectedOn,
    lines: [...merged].map(([variantId, qty]) => ({ variantId, expectedQty: String(qty) })),
  });
  return { id, lines: merged.size, unknown };
}
