// التقارير الذكية: أعمار المخزون، تحليل ABC، الصلاحية، وسجل التدقيق — قراءة فقط تحت RLS.
import { withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";

const num = (v: string | number | null | undefined) => Number(v ?? 0);
const toDate = (v: Date | string) => (v instanceof Date ? v : new Date(v));

// ═══════════════ أعمار المخزون ═══════════════

export type AgeBucket = "0-30" | "31-90" | "90+";

export interface AgingRow {
  sku: string;
  name: string;
  path: string;
  lotCode: string | null;
  quantity: number;
  /** القيمة بالتكلفة (تكلفة النسخة أو التكلفة الأساسية للقالب). */
  value: number;
  ageDays: number;
  bucket: AgeBucket;
}

export interface AgingReport {
  buckets: Record<AgeBucket, { units: number; value: number; cards: number }>;
  rows: AgingRow[];
}

/**
 * عمر كل بطاقة رصيد = الأيام منذ آخر حركة وارد إليها (استلام/نقل/مرتجع).
 * تعريف عملي وشفاف: البضاعة التي لم يدخلها شيء منذ مدة طويلة هي الراكدة.
 */
export async function getStockAging(db: Database, tenantId: string, asOf = new Date()): Promise<AgingReport> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ sku: string; name: string; path: string; lot_code: string | null; quantity: string; cost: string; last_in: Date | null }>(
      `SELECT v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, l.path, s.lot_code, s.quantity::text AS quantity,
              coalesce(v.cost, t.base_cost, 0)::text AS cost,
              (SELECT max(m.occurred_at) FROM stock_movements m
                WHERE m.variant_id = s.variant_id AND m.to_location_id = s.location_id
                  AND m.lot_code IS NOT DISTINCT FROM s.lot_code
                  AND m.movement_type IN ('receipt', 'transfer', 'return_in', 'assembly', 'disassembly')) AS last_in
         FROM stock_items s
         JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
         JOIN product_variants v ON v.tenant_id = s.tenant_id AND v.id = s.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE NOT l.is_virtual AND s.quantity > 0`,
    );
    const buckets: AgingReport["buckets"] = {
      "0-30": { units: 0, value: 0, cards: 0 },
      "31-90": { units: 0, value: 0, cards: 0 },
      "90+": { units: 0, value: 0, cards: 0 },
    };
    const out = rows.map((r) => {
      const ageDays = r.last_in ? Math.max(0, Math.floor((asOf.getTime() - toDate(r.last_in).getTime()) / 86_400_000)) : 0;
      const bucket: AgeBucket = ageDays <= 30 ? "0-30" : ageDays <= 90 ? "31-90" : "90+";
      const quantity = num(r.quantity);
      const value = quantity * num(r.cost);
      buckets[bucket].units += quantity;
      buckets[bucket].value += value;
      buckets[bucket].cards += 1;
      return { sku: r.sku, name: r.name, path: r.path, lotCode: r.lot_code, quantity, value, ageDays, bucket };
    });
    out.sort((a, b) => b.ageDays - a.ageDays || b.value - a.value);
    return { buckets, rows: out };
  });
}

// ═══════════════ تحليل ABC ═══════════════

export interface AbcRow {
  variantId: string;
  sku: string;
  name: string;
  issuedUnits: number;
  /** قيمة الصرف بسعر البيع خلال الفترة. */
  issuedValue: number;
  share: number;
  cumulative: number;
  klass: "A" | "B" | "C";
}

/** A: أعلى الأصناف قيمة حتى 80% من قيمة الصرف، B: حتى 95%، C: الباقي (وكل صنف بلا صرف). */
export async function getAbcAnalysis(db: Database, tenantId: string, days = 90): Promise<AbcRow[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; sku: string; name: string; units: string; value: string }>(
      `SELECT v.id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name,
              coalesce(sum(m.quantity), 0)::text AS units,
              coalesce(sum(m.quantity * coalesce(v.price, t.base_price, 0)), 0)::text AS value
         FROM product_variants v
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
         LEFT JOIN stock_movements m ON m.tenant_id = v.tenant_id AND m.variant_id = v.id
              AND m.movement_type = 'issue' AND m.occurred_at >= now() - make_interval(days => $1)
        WHERE v.status = 'active'
        GROUP BY v.id, v.sku, t.name, v.name`,
      [days],
    );
    const items = rows.map((r) => ({ variantId: r.id, sku: r.sku, name: r.name, issuedUnits: num(r.units), issuedValue: num(r.value) }));
    items.sort((a, b) => b.issuedValue - a.issuedValue || a.sku.localeCompare(b.sku));
    const total = items.reduce((n, i) => n + i.issuedValue, 0);
    let cum = 0;
    return items.map((i) => {
      const share = total > 0 ? i.issuedValue / total : 0;
      const before = cum;
      cum += share;
      // التصنيف بموقع بداية الصنف في المنحنى التراكمي (أول صنف دائماً A إن كان له صرف)
      const klass: AbcRow["klass"] = i.issuedValue === 0 ? "C" : before < 0.8 ? "A" : before < 0.95 ? "B" : "C";
      return { ...i, share, cumulative: cum, klass };
    });
  });
}

// ═══════════════ الصلاحية ═══════════════

export interface ExpiryRow {
  sku: string;
  name: string;
  path: string;
  lotCode: string | null;
  expiresOn: string;
  quantity: number;
  daysLeft: number;
}

export async function getExpiringStock(db: Database, tenantId: string, withinDays = 365): Promise<ExpiryRow[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ sku: string; name: string; path: string; lot_code: string | null; expires_on: string; quantity: string; days_left: number }>(
      `SELECT v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, l.path, s.lot_code,
              s.expires_on::text AS expires_on, s.quantity::text AS quantity, (s.expires_on - current_date)::int AS days_left
         FROM stock_items s
         JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
         JOIN product_variants v ON v.tenant_id = s.tenant_id AND v.id = s.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE NOT l.is_virtual AND s.quantity > 0 AND s.expires_on IS NOT NULL
          AND s.expires_on <= current_date + $1::int
        ORDER BY s.expires_on, l.path`,
      [withinDays],
    );
    return rows.map((r) => ({ sku: r.sku, name: r.name, path: r.path, lotCode: r.lot_code, expiresOn: r.expires_on, quantity: num(r.quantity), daysLeft: Number(r.days_left) }));
  });
}

// ═══════════════ سجل التدقيق ═══════════════

export interface AuditEvent {
  id: string;
  occurredAt: Date;
  actor: string | null;
  entity: string;
  entityId: string | null;
  action: "insert" | "update" | "delete";
  /** اسم الصنف الذي يخصه السجل، إن وُجد. */
  item: string | null;
  summary: Record<string, unknown>;
}

export async function listAuditEvents(
  db: Database,
  tenantId: string,
  opts: { limit?: number; since?: Date } = {},
): Promise<AuditEvent[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; occurred_at: Date; actor: string | null; entity: string; entity_id: string | null; action: AuditEvent["action"]; summary: Record<string, unknown>; item: string | null }>(
      `SELECT a.id, a.occurred_at, a.actor, a.entity, a.entity_id, a.action, a.summary,
              btrim(t.name || ' ' || coalesce(v.name, '')) AS item
         FROM audit_events a
         LEFT JOIN product_variants v ON v.tenant_id = a.tenant_id
               AND v.id = CASE WHEN a.entity = 'product_variants' THEN a.entity_id ELSE nullif(a.summary ->> 'variant_id', '')::uuid END
         LEFT JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE ($1::timestamptz IS NULL OR a.occurred_at > $1)
        ORDER BY a.occurred_at DESC LIMIT $2`,
      [opts.since?.toISOString() ?? null, Math.min(Math.max(opts.limit ?? 80, 1), 500)],
    );
    return rows.map((r) => ({
      id: r.id,
      occurredAt: toDate(r.occurred_at),
      actor: r.actor,
      entity: r.entity,
      entityId: r.entity_id,
      action: r.action,
      item: r.item,
      summary: typeof r.summary === "string" ? (JSON.parse(r.summary) as Record<string, unknown>) : r.summary,
    }));
  });
}
