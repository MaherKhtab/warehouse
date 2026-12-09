// الصادر المؤسسي: موجات التجهيز (موجة/دفعة/منطقة)، محطة التغليف بكراتين SSCC، والشحن مع شركات النقل.
// الصرف من المخزون يحدث عند تأكيد سطر التجهيز (حركة issue في الدفتر)؛ التغليف والشحن مستندات تتبع المجهَّز.
// التحقق من «لا تغليف أكثر من المجهَّز» مفروض في قاعدة البيانات (app.check_pack_quantity → W0019).
import { gtinCheckDigit } from "../barcode/gtin";
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import type { Quantity } from "./inventory";
import { insertPickList, type PickPolicy } from "./operations";

const num = (v: string | number | null | undefined) => Number(v ?? 0);
const toDate = (v: Date | string) => (v instanceof Date ? v : new Date(v));

// ═══════════════ SSCC (GS1) ═══════════════

/** بادئة شركة GS1 الافتراضية للتجربة (مثال GS1 الرسمي) — يضبط المتجر بادئته الحقيقية في الإعدادات. */
export const DEFAULT_GS1_PREFIX = "0614141";

/** SSCC-18 = رقم امتداد + بادئة الشركة + رقم تسلسلي + رقم تحقق (Mod-10 كباقي أرقام GS1). */
export function buildSscc(prefix: string, serial: number, extension = 0): string {
  if (!/^\d{6,10}$/.test(prefix)) throw new DomainError("VALIDATION", "بادئة GS1 يجب أن تكون 6–10 أرقام");
  const serialDigits = 16 - prefix.length;
  const s = String(serial);
  if (s.length > serialDigits) throw new DomainError("VALIDATION", "نفدت أرقام SSCC لهذه البادئة");
  const body = `${extension}${prefix}${s.padStart(serialDigits, "0")}`;
  return `${body}${gtinCheckDigit(body)}`;
}

export function isValidSscc(code: string): boolean {
  return /^\d{18}$/.test(code) && gtinCheckDigit(code.slice(0, 17)) === Number(code[17]);
}

/** يصدر SSCC جديداً للمتجر الحالي من عدّاد ذري داخل المعاملة. */
export async function nextSscc(tx: SqlClient, extension = 0): Promise<string> {
  const { rows } = await tx.query<{ prefix: string | null; n: string }>(
    `SELECT (SELECT settings ->> 'gs1_prefix' FROM tenants WHERE id = app.current_tenant_id()) AS prefix,
            app.next_counter('sscc')::text AS n`,
  );
  const prefix = rows[0]?.prefix && /^\d{6,10}$/.test(rows[0].prefix) ? rows[0].prefix : DEFAULT_GS1_PREFIX;
  return buildSscc(prefix, Number(rows[0]?.n ?? 1), extension);
}

// ═══════════════ الموجات ═══════════════

export type WaveStrategy = "wave" | "batch" | "zone";

export interface WaveCandidate {
  orderRef: string;
  customer: string | null;
  lines: number;
  units: number;
}

/** الطلبات الجاهزة للتجهيز: لها حجوزات نشطة وليست في قائمة تجهيز مفتوحة. */
export async function listWaveCandidates(db: Database, tenantId: string): Promise<WaveCandidate[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ order_ref: string; customer: string | null; lines: string; units: string }>(
      `SELECT r.order_ref, max(r.customer) AS customer, count(*)::text AS lines, sum(r.quantity)::text AS units
         FROM reservations r
        WHERE r.status = 'active'
          AND NOT EXISTS (SELECT 1 FROM pick_lists p WHERE p.order_ref = r.order_ref AND p.status = 'open')
        GROUP BY r.order_ref
        ORDER BY min(r.created_at)`,
    );
    return rows.map((r) => ({ orderRef: r.order_ref, customer: r.customer, lines: num(r.lines), units: num(r.units) }));
  });
}

/**
 * موجة: قائمة تجهيز لكل طلب (من حجوزاته) في معاملة واحدة.
 * - wave: قوائم مستقلة تُطلق معاً.  - batch: سلة واحدة بخانة لكل طلب ومسار موحّد.  - zone: المسار مقسوم حسب المنطقة.
 */
export async function createWave(
  db: Database,
  tenantId: string,
  input: { reference: string; strategy: WaveStrategy; policy: PickPolicy; orderRefs: readonly string[] },
): Promise<{ id: string; pickLists: number }> {
  const ref = input.reference.trim();
  if (!ref) throw new DomainError("VALIDATION", "رقم الموجة مطلوب");
  const orders = [...new Set(input.orderRefs.map((o) => o.trim()).filter(Boolean))];
  if (orders.length === 0) throw new DomainError("VALIDATION", "اختر طلباً واحداً على الأقل");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO pick_waves (tenant_id, reference, strategy) VALUES ($1, $2, $3) RETURNING id`,
      [tenantId, ref, input.strategy],
    );
    const waveId = (rows[0] as { id: string }).id;
    let tote = 1;
    for (const orderRef of orders) {
      const lines = await tx.query<{ variant_id: string; quantity: string }>(
        `SELECT variant_id, sum(quantity)::text AS quantity FROM reservations
          WHERE order_ref = $1 AND status = 'active' GROUP BY variant_id`,
        [orderRef],
      );
      if (lines.rows.length === 0) throw new DomainError("VALIDATION", `الطلب ${orderRef} بلا حجوزات نشطة`);
      await insertPickList(tx, tenantId, {
        reference: `${ref}-${tote}`,
        orderRef,
        policy: input.policy,
        lines: lines.rows.map((l) => ({ variantId: l.variant_id, quantity: l.quantity })),
        waveId,
        tote: input.strategy === "batch" ? tote : undefined,
      });
      tote++;
    }
    return { id: waveId, pickLists: orders.length };
  });
}

export interface WaveStop {
  lineId: string;
  sequence: number;
  orderRef: string;
  tote: number | null;
  sku: string;
  name: string;
  path: string;
  zone: string;
  lotCode: string | null;
  quantity: number;
  pickedAt: Date | null;
}

export interface Wave {
  id: string;
  reference: string;
  strategy: WaveStrategy;
  status: "open" | "picked";
  createdAt: Date;
  orders: string[];
  /** مسار موحّد مرتب حسب الرفوف (للدفعة: سلة واحدة؛ للمنطقة: مجمّع حسب zone). */
  stops: WaveStop[];
}

/** المنطقة = أول مستويين من المسار (المستودع/المنطقة) — كل عامل منطقة يرى محطاته فقط. */
export function zoneOf(path: string): string {
  return path.split("/").slice(0, 2).join("/");
}

export async function listWaves(db: Database, tenantId: string): Promise<Wave[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows: waves } = await tx.query<{ id: string; reference: string; strategy: WaveStrategy; status: Wave["status"]; created_at: Date }>(
      `SELECT id, reference, strategy, status, created_at FROM pick_waves ORDER BY status, created_at DESC LIMIT 50`,
    );
    if (waves.length === 0) return [];
    const { rows: stops } = await tx.query<{
      wave_id: string; line_id: string; sequence: number; order_ref: string; tote: number | null; sku: string; name: string;
      path: string; lot_code: string | null; quantity: string; picked_at: Date | null;
    }>(
      `SELECT p.wave_id, pl.id AS line_id, pl.sequence, p.order_ref, pl.tote, v.sku,
              btrim(t.name || ' ' || coalesce(v.name, '')) AS name, l.path, pl.lot_code, pl.quantity::text AS quantity, pl.picked_at
         FROM pick_lines pl
         JOIN pick_lists p ON p.tenant_id = pl.tenant_id AND p.id = pl.pick_id
         JOIN product_variants v ON v.tenant_id = pl.tenant_id AND v.id = pl.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
         JOIN stock_locations l ON l.tenant_id = pl.tenant_id AND l.id = pl.location_id
        WHERE p.wave_id = ANY ($1::uuid[])
        ORDER BY l.path, p.order_ref`,
      [waves.map((w) => w.id)],
    );
    return waves.map((w) => {
      const mine = stops.filter((s) => s.wave_id === w.id);
      const route = mine.map((s) => ({
        lineId: s.line_id,
        sequence: Number(s.sequence),
        orderRef: s.order_ref,
        tote: s.tote === null ? null : Number(s.tote),
        sku: s.sku,
        name: s.name,
        path: s.path,
        zone: zoneOf(s.path),
        lotCode: s.lot_code,
        quantity: num(s.quantity),
        pickedAt: s.picked_at ? toDate(s.picked_at) : null,
      }));
      if (w.strategy === "zone") route.sort((a, b) => a.zone.localeCompare(b.zone) || a.path.localeCompare(b.path));
      return {
        id: w.id,
        reference: w.reference,
        strategy: w.strategy,
        status: w.status,
        createdAt: toDate(w.created_at),
        orders: [...new Set(mine.map((s) => s.order_ref))],
        stops: route,
      };
    });
  });
}

// ═══════════════ محطة التغليف ═══════════════

export interface PackingOrder {
  orderRef: string;
  /** المجهَّز مقابل المغلَّف لكل صنف — الفرق هو ما ينتظر التغليف. */
  items: { variantId: string; sku: string; name: string; barcode: string | null; picked: number; packed: number }[];
  packages: { id: string; sscc: string; carton: string; status: "open" | "sealed" | "shipped"; weightKg: number | null; units: number }[];
}

/** الطلبات التي جُهِّز منها شيء وما زالت تنتظر التغليف أو الشحن. */
export async function listPackingQueue(db: Database, tenantId: string): Promise<PackingOrder[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows: items } = await tx.query<{ order_ref: string; variant_id: string; sku: string; name: string; barcode: string | null; picked: string; packed: string }>(
      `WITH picked AS (
         SELECT p.order_ref, pl.variant_id, sum(pl.quantity) AS qty
           FROM pick_lines pl JOIN pick_lists p ON p.tenant_id = pl.tenant_id AND p.id = pl.pick_id
          WHERE pl.picked_at IS NOT NULL GROUP BY p.order_ref, pl.variant_id),
       packed AS (
         SELECT k.order_ref, l.variant_id, sum(l.quantity) AS qty
           FROM package_lines l JOIN packages k ON k.tenant_id = l.tenant_id AND k.id = l.package_id
          GROUP BY k.order_ref, l.variant_id)
       SELECT pk.order_ref, pk.variant_id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, v.barcode,
              pk.qty::text AS picked, coalesce(pc.qty, 0)::text AS packed
         FROM picked pk
         JOIN product_variants v ON v.id = pk.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
         LEFT JOIN packed pc ON pc.order_ref = pk.order_ref AND pc.variant_id = pk.variant_id
        WHERE NOT EXISTS (SELECT 1 FROM outbound_shipments s WHERE s.order_ref = pk.order_ref AND s.status = 'dispatched')
        ORDER BY pk.order_ref, v.sku`,
    );
    const { rows: pkgs } = await tx.query<{ id: string; order_ref: string; sscc: string; carton: string; status: PackingOrder["packages"][number]["status"]; weight_kg: string | null; units: string }>(
      `SELECT k.id, k.order_ref, k.sscc, k.carton, k.status, k.weight_kg::text AS weight_kg,
              coalesce((SELECT sum(quantity) FROM package_lines l WHERE l.package_id = k.id), 0)::text AS units
         FROM packages k WHERE k.status <> 'shipped' ORDER BY k.created_at`,
    );
    const orders = [...new Set([...items.map((i) => i.order_ref), ...pkgs.map((p) => p.order_ref)])];
    return orders.map((o) => ({
      orderRef: o,
      items: items
        .filter((i) => i.order_ref === o)
        .map((i) => ({ variantId: i.variant_id, sku: i.sku, name: i.name, barcode: i.barcode, picked: num(i.picked), packed: num(i.packed) })),
      packages: pkgs
        .filter((p) => p.order_ref === o)
        .map((p) => ({ id: p.id, sscc: p.sscc, carton: p.carton, status: p.status, weightKg: p.weight_kg === null ? null : num(p.weight_kg), units: num(p.units) })),
    }));
  });
}

export async function openPackage(db: Database, tenantId: string, input: { orderRef: string; carton?: string }): Promise<{ id: string; sscc: string }> {
  const orderRef = input.orderRef.trim();
  if (!orderRef) throw new DomainError("VALIDATION", "رقم الطلب مطلوب");
  return withTenant(db, tenantId, async (tx) => {
    const sscc = await nextSscc(tx);
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO packages (tenant_id, sscc, order_ref, carton) VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, sscc, orderRef, input.carton?.trim() || "M"],
    );
    return { id: (rows[0] as { id: string }).id, sscc };
  });
}

/** مسح صنف في كرتونة مفتوحة. قاعدة البيانات ترفض تجاوز المجهَّز للطلب (W0019). */
export async function packItem(
  db: Database,
  tenantId: string,
  input: { packageId: string; variantId: string; quantity: Quantity; lotCode?: string; serialNumber?: string },
): Promise<void> {
  if (!(Number(input.quantity) > 0)) throw new DomainError("VALIDATION", "الكمية يجب أن تكون موجبة");
  await withTenant(db, tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO package_lines (tenant_id, package_id, variant_id, quantity, lot_code, serial_number)
       VALUES ($1, $2, $3, $4::numeric, $5, $6)`,
      [tenantId, input.packageId, input.variantId, String(input.quantity), input.lotCode ?? null, input.serialNumber ?? null],
    );
  });
}

export async function sealPackage(
  db: Database,
  tenantId: string,
  input: { packageId: string; weightKg: Quantity; lengthCm?: Quantity; widthCm?: Quantity; heightCm?: Quantity },
): Promise<void> {
  if (!(Number(input.weightKg) > 0)) throw new DomainError("VALIDATION", "أدخل وزن الكرتونة");
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query(
      `UPDATE packages SET status = 'sealed', sealed_at = now(), weight_kg = $2::numeric,
              length_cm = $3::numeric, width_cm = $4::numeric, height_cm = $5::numeric
        WHERE id = $1 AND status = 'open' AND EXISTS (SELECT 1 FROM package_lines l WHERE l.package_id = packages.id)
        RETURNING id`,
      [input.packageId, String(input.weightKg), input.lengthCm ? String(input.lengthCm) : null, input.widthCm ? String(input.widthCm) : null, input.heightCm ? String(input.heightCm) : null],
    );
    if (rows.length === 0) throw new DomainError("VALIDATION", "الكرتونة فارغة أو مغلقة مسبقاً");
  });
}

// ═══════════════ شركات النقل والشحن ═══════════════

export interface Carrier {
  id: string;
  code: string;
  name: string;
  baseRate: number;
  perKg: number;
  volumetricDivisor: number;
  transitDays: number;
  trackingUrl: string | null;
}

export async function createCarrier(
  db: Database,
  tenantId: string,
  input: { code: string; name: string; baseRate: Quantity; perKg: Quantity; volumetricDivisor?: number; transitDays?: number; trackingUrl?: string },
): Promise<{ id: string }> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO carriers (tenant_id, code, name, base_rate, per_kg, volumetric_divisor, transit_days, tracking_url)
       VALUES ($1, upper($2), $3, $4::numeric, $5::numeric, $6, $7, $8) RETURNING id`,
      [tenantId, input.code.trim(), input.name.trim(), String(input.baseRate), String(input.perKg), input.volumetricDivisor ?? 5000, input.transitDays ?? 2, input.trackingUrl?.trim() || null],
    );
    return { id: (rows[0] as { id: string }).id };
  });
}

export async function listCarriers(db: Database, tenantId: string): Promise<Carrier[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; code: string; name: string; base_rate: string; per_kg: string; volumetric_divisor: number; transit_days: number; tracking_url: string | null }>(
      `SELECT id, code, name, base_rate::text AS base_rate, per_kg::text AS per_kg, volumetric_divisor, transit_days, tracking_url
         FROM carriers WHERE is_active ORDER BY code`,
    );
    return rows.map((r) => ({
      id: r.id, code: r.code, name: r.name, baseRate: num(r.base_rate), perKg: num(r.per_kg),
      volumetricDivisor: Number(r.volumetric_divisor), transitDays: Number(r.transit_days), trackingUrl: r.tracking_url,
    }));
  });
}

export interface ParcelDims {
  weightKg: number;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
}

/** الوزن المحتسب = الأكبر بين الفعلي والحجمي (ط×ع×ر ÷ المقسوم)، مقرباً لأعلى نصف كيلو كما تفعل شركات الشحن. */
export function chargeableWeight(parcels: readonly ParcelDims[], divisor: number): number {
  const kg = parcels.reduce((sum, p) => {
    const vol = p.lengthCm && p.widthCm && p.heightCm ? (p.lengthCm * p.widthCm * p.heightCm) / divisor : 0;
    return sum + Math.max(p.weightKg, vol);
  }, 0);
  return Math.ceil(kg * 2) / 2;
}

export function rateFor(carrier: Pick<Carrier, "baseRate" | "perKg" | "volumetricDivisor">, parcels: readonly ParcelDims[]): { chargeableKg: number; price: number } {
  const chargeableKg = chargeableWeight(parcels, carrier.volumetricDivisor);
  return { chargeableKg, price: Math.round((carrier.baseRate + carrier.perKg * chargeableKg) * 100) / 100 };
}

async function sealedParcels(tx: SqlClient, orderRef: string): Promise<(ParcelDims & { id: string })[]> {
  const { rows } = await tx.query<{ id: string; weight_kg: string; length_cm: string | null; width_cm: string | null; height_cm: string | null }>(
    `SELECT id, weight_kg::text AS weight_kg, length_cm::text AS length_cm, width_cm::text AS width_cm, height_cm::text AS height_cm
       FROM packages WHERE order_ref = $1 AND status = 'sealed' AND shipment_id IS NULL`,
    [orderRef],
  );
  return rows.map((r) => ({
    id: r.id,
    weightKg: num(r.weight_kg),
    lengthCm: r.length_cm === null ? null : num(r.length_cm),
    widthCm: r.width_cm === null ? null : num(r.width_cm),
    heightCm: r.height_cm === null ? null : num(r.height_cm),
  }));
}

export interface RateQuote {
  carrierId: string;
  code: string;
  name: string;
  chargeableKg: number;
  price: number;
  transitDays: number;
}

/** مقارنة أسعار كل شركات النقل لكراتين الطلب المغلقة — الأرخص أولاً. */
export async function quoteOrder(db: Database, tenantId: string, orderRef: string): Promise<RateQuote[]> {
  const carriers = await listCarriers(db, tenantId);
  const parcels = await withTenant(db, tenantId, (tx) => sealedParcels(tx, orderRef));
  if (parcels.length === 0) return [];
  return carriers
    .map((c) => ({ carrierId: c.id, code: c.code, name: c.name, transitDays: c.transitDays, ...rateFor(c, parcels) }))
    .sort((a, b) => a.price - b.price || a.transitDays - b.transitDays);
}

/**
 * إنشاء شحنة صادرة وبوليصتها: تربط كل الكراتين المغلقة للطلب، تحسب السعر، وتصدر رقم تتبع.
 * محوّل الأسعار الجدولي مدمج؛ ربط API شركة نقل حقيقية يستبدل توليد رقم التتبع فقط (نفس العقد).
 */
export async function createOutboundShipment(
  db: Database,
  tenantId: string,
  input: { orderRef: string; carrierId: string; shipTo: { name: string; city?: string; address?: string; phone?: string } },
): Promise<{ id: string; reference: string; trackingNumber: string; price: number }> {
  const orderRef = input.orderRef.trim();
  if (!input.shipTo.name.trim()) throw new DomainError("VALIDATION", "اسم المستلم مطلوب");
  const carrier = (await listCarriers(db, tenantId)).find((c) => c.id === input.carrierId);
  if (!carrier) throw new DomainError("NOT_FOUND", "شركة النقل غير موجودة");
  return withTenant(db, tenantId, async (tx) => {
    const parcels = await sealedParcels(tx, orderRef);
    if (parcels.length === 0) throw new DomainError("VALIDATION", "لا كراتين مغلقة لهذا الطلب؛ أغلق الكراتين أولاً");
    const { price } = rateFor(carrier, parcels);
    const n = await tx.query<{ n: string }>(`SELECT app.next_counter('outbound')::text AS n`);
    const seq = Number(n.rows[0]?.n ?? 1);
    const reference = `OUT-${String(seq).padStart(5, "0")}`;
    const digits = String(seq).padStart(9, "0");
    const trackingNumber = `${carrier.code.replace(/[^A-Z0-9]/g, "")}${digits}${gtinCheckDigit(digits)}`;
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO outbound_shipments (tenant_id, reference, order_ref, carrier_id, ship_to, tracking_number, rate, status, labelled_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7::numeric, 'labelled', now()) RETURNING id`,
      [tenantId, reference, orderRef, carrier.id, JSON.stringify(input.shipTo), trackingNumber, String(price)],
    );
    const id = (rows[0] as { id: string }).id;
    await tx.query(`UPDATE packages SET shipment_id = $1 WHERE id = ANY ($2::uuid[])`, [id, parcels.map((p) => p.id)]);
    return { id, reference, trackingNumber, price };
  });
}

export async function dispatchShipment(db: Database, tenantId: string, shipmentId: string): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query(
      `UPDATE outbound_shipments SET status = 'dispatched', dispatched_at = now() WHERE id = $1 AND status = 'labelled' RETURNING id`,
      [shipmentId],
    );
    if (rows.length === 0) throw new DomainError("VALIDATION", "الشحنة غير جاهزة أو أُرسلت مسبقاً");
    await tx.query(`UPDATE packages SET status = 'shipped' WHERE shipment_id = $1`, [shipmentId]);
  });
}

export interface OutboundShipment {
  id: string;
  reference: string;
  orderRef: string;
  carrier: string | null;
  carrierCode: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  rate: number | null;
  status: "draft" | "labelled" | "dispatched";
  shipTo: { name?: string; city?: string; address?: string; phone?: string };
  packages: { sscc: string; weightKg: number | null; carton: string }[];
  createdAt: Date;
  dispatchedAt: Date | null;
}

export async function listOutboundShipments(db: Database, tenantId: string, filter: { orderRef?: string } = {}): Promise<OutboundShipment[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; reference: string; order_ref: string; carrier: string | null; carrier_code: string | null; tracking_number: string | null;
      tracking_url: string | null; rate: string | null; status: OutboundShipment["status"]; ship_to: OutboundShipment["shipTo"];
      created_at: Date; dispatched_at: Date | null;
    }>(
      `SELECT s.id, s.reference, s.order_ref, c.name AS carrier, c.code AS carrier_code, s.tracking_number, c.tracking_url,
              s.rate::text AS rate, s.status, s.ship_to, s.created_at, s.dispatched_at
         FROM outbound_shipments s LEFT JOIN carriers c ON c.tenant_id = s.tenant_id AND c.id = s.carrier_id
        WHERE ($1::text IS NULL OR s.order_ref = $1)
        ORDER BY s.created_at DESC LIMIT 100`,
      [filter.orderRef ?? null],
    );
    const { rows: pk } = await tx.query<{ shipment_id: string; sscc: string; weight_kg: string | null; carton: string }>(
      `SELECT shipment_id, sscc, weight_kg::text AS weight_kg, carton FROM packages WHERE shipment_id IS NOT NULL ORDER BY sscc`,
    );
    return rows.map((r) => ({
      id: r.id,
      reference: r.reference,
      orderRef: r.order_ref,
      carrier: r.carrier,
      carrierCode: r.carrier_code,
      trackingNumber: r.tracking_number,
      trackingUrl: r.tracking_url && r.tracking_number ? r.tracking_url.replace("{tracking}", encodeURIComponent(r.tracking_number)) : null,
      rate: r.rate === null ? null : num(r.rate),
      status: r.status,
      shipTo: r.ship_to ?? {},
      packages: pk.filter((p) => p.shipment_id === r.id).map((p) => ({ sscc: p.sscc, weightKg: p.weight_kg === null ? null : num(p.weight_kg), carton: p.carton })),
      createdAt: toDate(r.created_at),
      dispatchedAt: r.dispatched_at ? toDate(r.dispatched_at) : null,
    }));
  });
}
