// التصدير المتقدم (Pro): الأرصدة وسجل الحركات إلى CSV يفتح مباشرة في Excel بالعربية (UTF-8 + BOM).
import { withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";

const BOM = "﻿";

/** حماية من حقن الصيغ في Excel (=، +، -، @) وتهريب الفواصل والاقتباس. */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: readonly string[], rows: readonly (readonly unknown[])[]): string {
  return BOM + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export async function exportStockCsv(db: Database, tenantId: string): Promise<string> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      path: string;
      sku: string;
      barcode: string | null;
      name: string;
      unit: string;
      lot_code: string | null;
      serial_number: string | null;
      expires_on: string | null;
      quantity: string;
    }>(
      `SELECT l.path, v.sku, v.barcode, t.name, t.unit, s.lot_code, s.serial_number,
              s.expires_on::text AS expires_on, s.quantity::text AS quantity
         FROM stock_items s
         JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
         JOIN product_variants v ON v.tenant_id = s.tenant_id AND v.id = s.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE NOT l.is_virtual AND s.quantity <> 0
        ORDER BY l.path, v.sku`,
    );
    return toCsv(
      ["الموقع", "رمز الصنف", "الباركود", "الصنف", "الوحدة", "التشغيلة", "الرقم التسلسلي", "الصلاحية", "الكمية"],
      rows.map((r) => [r.path, r.sku, r.barcode, r.name, r.unit, r.lot_code, r.serial_number, r.expires_on, r.quantity]),
    );
  });
}

const TYPE_LABELS: Readonly<Record<string, string>> = {
  receipt: "استلام",
  issue: "صرف",
  transfer: "نقل",
  adjustment: "تسوية",
  count: "جرد",
  return_in: "مرتجع وارد",
  return_out: "مرتجع صادر",
  reversal: "عكس",
  assembly: "تجميع طقم",
  disassembly: "تفكيك طقم",
};

export async function exportMovementsCsv(db: Database, tenantId: string): Promise<string> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      occurred_at: string;
      movement_type: string;
      sku: string;
      from_path: string;
      to_path: string;
      quantity: string;
      lot_code: string | null;
      serial_number: string | null;
      reference: string | null;
      actor: string | null;
    }>(
      `SELECT to_char(m.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') AS occurred_at, m.movement_type, v.sku,
              f.path AS from_path, t.path AS to_path, m.quantity::text AS quantity, m.lot_code, m.serial_number,
              m.reference, m.actor
         FROM stock_movements m
         JOIN product_variants v ON v.tenant_id = m.tenant_id AND v.id = m.variant_id
         JOIN stock_locations f ON f.tenant_id = m.tenant_id AND f.id = m.from_location_id
         JOIN stock_locations t ON t.tenant_id = m.tenant_id AND t.id = m.to_location_id
        ORDER BY m.recorded_at, m.id`,
    );
    return toCsv(
      ["الوقت (UTC)", "النوع", "رمز الصنف", "من", "إلى", "الكمية", "التشغيلة", "الرقم التسلسلي", "المرجع", "بواسطة"],
      rows.map((r) => [
        r.occurred_at,
        TYPE_LABELS[r.movement_type] ?? r.movement_type,
        r.sku,
        r.from_path,
        r.to_path,
        r.quantity,
        r.lot_code,
        r.serial_number,
        r.reference,
        r.actor,
      ]),
    );
  });
}
