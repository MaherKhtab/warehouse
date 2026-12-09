// فوترة مزودي الخدمات اللوجستية (3PL): عملاء يملكون أصنافاً في المستودع، أسعار لكل عميل،
// ورسوم تُحسب من الدفتر نفسه (لا أرقام يدوية): أيام-وحدة التخزين، سطور الاستلام، سطور التجهيز، والكراتين.
// الكشف المُصدَر لقطة للإلحاق فقط (billing_statements لا تُعدَّل ولا تُحذف).
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import type { Quantity } from "./inventory";

const num = (v: string | number | null | undefined) => Number(v ?? 0);
const toDate = (v: Date | string) => (v instanceof Date ? v : new Date(v));
const money = (n: number) => Math.round(n * 100) / 100;

export interface Client {
  id: string;
  code: string;
  name: string;
  products: number;
  rates: BillingRates | null;
}

export interface BillingRates {
  storageUnitDay: number;
  perReceiptLine: number;
  perPickLine: number;
  perPackage: number;
  currency: string;
}

export async function createClient(db: Database, tenantId: string, input: { code: string; name: string }): Promise<{ id: string }> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO clients (tenant_id, code, name) VALUES ($1, upper($2), $3) RETURNING id`,
      [tenantId, input.code.trim(), input.name.trim()],
    );
    return { id: (rows[0] as { id: string }).id };
  });
}

export async function assignTemplateToClient(db: Database, tenantId: string, templateId: string, clientId: string | null): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query(`UPDATE product_templates SET client_id = $2 WHERE id = $1 RETURNING id`, [templateId, clientId]);
    if (rows.length === 0) throw new DomainError("NOT_FOUND", "المنتج غير موجود");
  });
}

export async function setBillingRates(
  db: Database,
  tenantId: string,
  clientId: string,
  r: { storageUnitDay: Quantity; perReceiptLine: Quantity; perPickLine: Quantity; perPackage: Quantity; currency?: string },
): Promise<void> {
  await withTenant(db, tenantId, (tx) =>
    tx.query(
      `INSERT INTO billing_rates (tenant_id, client_id, storage_unit_day, per_receipt_line, per_pick_line, per_package, currency)
       VALUES ($1, $2, $3::numeric, $4::numeric, $5::numeric, $6::numeric, $7)
       ON CONFLICT (tenant_id, client_id) DO UPDATE SET storage_unit_day = EXCLUDED.storage_unit_day,
         per_receipt_line = EXCLUDED.per_receipt_line, per_pick_line = EXCLUDED.per_pick_line,
         per_package = EXCLUDED.per_package, currency = EXCLUDED.currency, updated_at = now()`,
      [tenantId, clientId, String(r.storageUnitDay), String(r.perReceiptLine), String(r.perPickLine), String(r.perPackage), (r.currency ?? "SAR").toUpperCase()],
    ),
  );
}

export async function listClients(db: Database, tenantId: string): Promise<Client[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; code: string; name: string; products: string; storage_unit_day: string | null; per_receipt_line: string | null;
      per_pick_line: string | null; per_package: string | null; currency: string | null;
    }>(
      `SELECT c.id, c.code, c.name,
              (SELECT count(*) FROM product_templates t WHERE t.client_id = c.id)::text AS products,
              r.storage_unit_day::text AS storage_unit_day, r.per_receipt_line::text AS per_receipt_line,
              r.per_pick_line::text AS per_pick_line, r.per_package::text AS per_package, r.currency
         FROM clients c LEFT JOIN billing_rates r ON r.tenant_id = c.tenant_id AND r.client_id = c.id
        WHERE c.is_active ORDER BY c.code`,
    );
    return rows.map((r) => ({
      id: r.id, code: r.code, name: r.name, products: num(r.products),
      rates: r.currency === null ? null : {
        storageUnitDay: num(r.storage_unit_day), perReceiptLine: num(r.per_receipt_line), perPickLine: num(r.per_pick_line),
        perPackage: num(r.per_package), currency: r.currency,
      },
    }));
  });
}

export interface ChargeLine {
  code: "storage" | "receipts" | "picks" | "packages";
  label: string;
  quantity: number;
  unit: string;
  rate: number;
  amount: number;
}

export interface ChargeSheet {
  clientId: string;
  periodStart: string;
  periodEnd: string;
  currency: string;
  lines: ChargeLine[];
  total: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function computeCharges(tx: SqlClient, clientId: string, from: string, to: string): Promise<ChargeSheet> {
  const rates = await tx.query<{ storage_unit_day: string; per_receipt_line: string; per_pick_line: string; per_package: string; currency: string }>(
    `SELECT storage_unit_day::text AS storage_unit_day, per_receipt_line::text AS per_receipt_line, per_pick_line::text AS per_pick_line,
            per_package::text AS per_package, currency FROM billing_rates WHERE client_id = $1`,
    [clientId],
  );
  const r = rates.rows[0];
  if (!r) throw new DomainError("VALIDATION", "حدد أسعار العميل أولاً");
  // أيام-وحدة التخزين: رصيد نهاية كل يوم في المواقع الفعلية (من الدفتر) مجموعاً على أيام الفترة
  const { rows } = await tx.query<{ unit_days: string; receipts: string; picks: string; packages: string }>(
    `WITH owned AS (
       SELECT v.id FROM product_variants v JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id WHERE t.client_id = $1),
     deltas AS (
       SELECT m.occurred_at,
              (CASE WHEN NOT tl.is_virtual THEN m.quantity ELSE 0 END) - (CASE WHEN NOT fl.is_virtual THEN m.quantity ELSE 0 END) AS delta
         FROM stock_movements m
         JOIN stock_locations fl ON fl.tenant_id = m.tenant_id AND fl.id = m.from_location_id
         JOIN stock_locations tl ON tl.tenant_id = m.tenant_id AND tl.id = m.to_location_id
        WHERE m.variant_id IN (SELECT id FROM owned) AND m.occurred_at < $3::date),
     days AS (SELECT d::date AS day FROM generate_series($2::date, $3::date - 1, interval '1 day') AS d)
     SELECT
       coalesce((SELECT sum(greatest((SELECT coalesce(sum(delta), 0) FROM deltas WHERE occurred_at < days.day + 1), 0)) FROM days), 0)::text AS unit_days,
       (SELECT count(*) FROM stock_movements m WHERE m.movement_type = 'receipt' AND m.variant_id IN (SELECT id FROM owned)
          AND m.occurred_at >= $2::date AND m.occurred_at < $3::date)::text AS receipts,
       (SELECT count(*) FROM pick_lines pl WHERE pl.variant_id IN (SELECT id FROM owned)
          AND pl.picked_at >= $2::date AND pl.picked_at < $3::date)::text AS picks,
       (SELECT count(DISTINCT k.id) FROM packages k JOIN package_lines l ON l.tenant_id = k.tenant_id AND l.package_id = k.id
         WHERE l.variant_id IN (SELECT id FROM owned) AND k.sealed_at >= $2::date AND k.sealed_at < $3::date)::text AS packages`,
    [clientId, from, to],
  );
  const q = rows[0] as { unit_days: string; receipts: string; picks: string; packages: string };
  const line = (code: ChargeLine["code"], label: string, quantity: number, unit: string, rate: number): ChargeLine => ({
    code, label, quantity, unit, rate, amount: money(quantity * rate),
  });
  const lines = [
    line("storage", "التخزين", num(q.unit_days), "وحدة × يوم", num(r.storage_unit_day)),
    line("receipts", "الاستلام", num(q.receipts), "سطر", num(r.per_receipt_line)),
    line("picks", "التجهيز", num(q.picks), "سطر", num(r.per_pick_line)),
    line("packages", "التغليف", num(q.packages), "كرتونة", num(r.per_package)),
  ];
  return { clientId, periodStart: from, periodEnd: to, currency: r.currency, lines, total: money(lines.reduce((s, l) => s + l.amount, 0)) };
}

/** معاينة رسوم فترة [from, to) — لا تكتب شيئاً. */
export async function previewCharges(db: Database, tenantId: string, clientId: string, from: string, to: string): Promise<ChargeSheet> {
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || to <= from) throw new DomainError("VALIDATION", "فترة الفوترة غير صالحة");
  return withTenant(db, tenantId, (tx) => computeCharges(tx, clientId, from, to));
}

/** إصدار كشف: لقطة ثابتة للإلحاق فقط، مرة واحدة لكل عميل وفترة. */
export async function issueStatement(db: Database, tenantId: string, clientId: string, from: string, to: string): Promise<{ id: string; total: number }> {
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || to <= from) throw new DomainError("VALIDATION", "فترة الفوترة غير صالحة");
  return withTenant(db, tenantId, async (tx) => {
    const sheet = await computeCharges(tx, clientId, from, to);
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO billing_statements (tenant_id, client_id, period_start, period_end, lines, total, currency)
       VALUES ($1, $2, $3::date, $4::date, $5::jsonb, $6::numeric, $7) RETURNING id`,
      [tenantId, clientId, from, to, JSON.stringify(sheet.lines), String(sheet.total), sheet.currency],
    );
    return { id: (rows[0] as { id: string }).id, total: sheet.total };
  });
}

export interface Statement {
  id: string;
  clientCode: string;
  clientName: string;
  periodStart: string;
  periodEnd: string;
  total: number;
  currency: string;
  lines: ChargeLine[];
  issuedAt: Date;
}

export async function listStatements(db: Database, tenantId: string): Promise<Statement[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; code: string; name: string; period_start: string; period_end: string; total: string; currency: string; lines: ChargeLine[]; issued_at: Date }>(
      `SELECT s.id, c.code, c.name, s.period_start::text AS period_start, s.period_end::text AS period_end, s.total::text AS total,
              s.currency, s.lines, s.issued_at
         FROM billing_statements s JOIN clients c ON c.tenant_id = s.tenant_id AND c.id = s.client_id
        ORDER BY s.issued_at DESC LIMIT 100`,
    );
    return rows.map((r) => ({
      id: r.id, clientCode: r.code, clientName: r.name, periodStart: r.period_start, periodEnd: r.period_end,
      total: num(r.total), currency: r.currency, lines: r.lines, issuedAt: toDate(r.issued_at),
    }));
  });
}
