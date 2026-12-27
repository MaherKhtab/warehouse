// عروض الأسعار: مسودة تُعدَّل وتُطبع وتُرسل، ثم تتحول إلى فاتورة بيع بضغطة (app.acc_convert_quote).
// المجاميع تُحسب في قاعدة البيانات بقواعد فاتورة البيع نفسها، فيطابق العرضُ الفاتورةَ بعد التحويل.
import { DomainError } from "../../db/errors";
import { assertUuid, withTenant } from "../../db/tenant-context";
import type { Database, SqlClient } from "../../db/types";
import type { PaymentMode } from "./documents";
import { assertIsoDate, moneyText, optionalText, optionalUuid, positiveMoney, toDate, type Amount } from "./shared";

export type QuoteStatus = "draft" | "sent" | "accepted" | "cancelled";

export const QUOTE_STATUS_LABELS: Readonly<Record<QuoteStatus, string>> = {
  draft: "مسودة",
  sent: "مُرسل للعميل",
  accepted: "تحوّل إلى فاتورة",
  cancelled: "ملغى",
};

export interface QuoteLineInput {
  variantId: string;
  quantity: Amount;
  unitPrice: Amount;
  discount?: Amount;
  taxRuleId?: string;
}

export interface QuoteInput {
  /** للتعديل؛ فارغ = عرض جديد. */
  id?: string;
  date?: string;
  validUntil?: string;
  partyId?: string;
  customerName?: string;
  customerPhone?: string;
  locationId?: string;
  discount?: Amount;
  notes?: string;
  lines: readonly QuoteLineInput[];
}

export interface QuoteLine {
  lineNo: number;
  variantId: string;
  sku: string;
  label: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  taxRuleId: string | null;
  lineTotal: string;
}

export interface Quote {
  id: string;
  displayNumber: string;
  date: string;
  validUntil: string | null;
  partyId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  locationId: string | null;
  discount: string;
  notes: string | null;
  status: QuoteStatus;
  invoiceId: string | null;
  grossTotal: string;
  discountTotal: string;
  netTotal: string;
  taxTotal: string;
  total: string;
  updatedAt: Date;
  lines: QuoteLine[];
}

async function readQuote(tx: SqlClient, id: string): Promise<Quote | null> {
  const { rows } = await tx.query<{
    id: string; display_number: string; quote_date: string; valid_until: string | null; party_id: string | null;
    party_name: string | null; party_phone: string | null; customer_name: string | null; customer_phone: string | null;
    location_id: string | null; discount: string; notes: string | null; status: QuoteStatus; invoice_id: string | null;
    gross_total: string; discount_total: string; net_total: string; tax_total: string; total: string; updated_at: Date | string;
  }>(
    `SELECT q.id, q.display_number, q.quote_date::text AS quote_date, q.valid_until::text AS valid_until, q.party_id,
            p.name AS party_name, p.phone AS party_phone, q.customer_name, q.customer_phone, q.location_id,
            q.discount::text AS discount, q.notes, q.status, q.invoice_id, q.gross_total::text AS gross_total,
            q.discount_total::text AS discount_total, q.net_total::text AS net_total, q.tax_total::text AS tax_total,
            q.total::text AS total, q.updated_at
       FROM acc_quotes q LEFT JOIN acc_parties p ON p.tenant_id = q.tenant_id AND p.id = q.party_id
      WHERE q.id = $1`,
    [id],
  );
  const r = rows[0];
  if (!r) return null;
  const { rows: lines } = await tx.query<{
    line_no: number; variant_id: string; sku: string; label: string; quantity: string; unit_price: string; discount: string;
    tax_rule_id: string | null; line_total: string;
  }>(
    `SELECT l.line_no, l.variant_id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS label,
            trim_scale(l.quantity)::text AS quantity, l.unit_price::text AS unit_price, l.discount::text AS discount,
            l.tax_rule_id, l.line_total::text AS line_total
       FROM acc_quote_lines l
       JOIN product_variants v ON v.tenant_id = l.tenant_id AND v.id = l.variant_id
       LEFT JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
      WHERE l.quote_id = $1 ORDER BY l.line_no`,
    [id],
  );
  return {
    id: r.id, displayNumber: r.display_number, date: r.quote_date, validUntil: r.valid_until, partyId: r.party_id,
    customerName: r.party_name ?? r.customer_name, customerPhone: r.customer_phone ?? r.party_phone, locationId: r.location_id,
    discount: r.discount, notes: r.notes, status: r.status, invoiceId: r.invoice_id, grossTotal: r.gross_total,
    discountTotal: r.discount_total, netTotal: r.net_total, taxTotal: r.tax_total, total: r.total, updatedAt: toDate(r.updated_at),
    lines: lines.map((l) => ({
      lineNo: Number(l.line_no), variantId: l.variant_id, sku: l.sku, label: l.label, quantity: l.quantity,
      unitPrice: l.unit_price, discount: l.discount, taxRuleId: l.tax_rule_id, lineTotal: l.line_total,
    })),
  };
}

export async function saveQuote(db: Database, tenantId: string, input: QuoteInput): Promise<Quote> {
  if (!input.lines?.length) throw new DomainError("VALIDATION", "أضف صنفاً واحداً على الأقل");
  const doc = {
    id: optionalUuid(input.id, "العرض"),
    date: input.date ? assertIsoDate(input.date) : null,
    valid_until: input.validUntil ? assertIsoDate(input.validUntil, "تاريخ الصلاحية") : null,
    party_id: optionalUuid(input.partyId, "العميل"),
    customer_name: optionalText(input.customerName, 160, "اسم العميل"),
    customer_phone: optionalText(input.customerPhone, 40, "الهاتف"),
    location_id: optionalUuid(input.locationId, "الموقع"),
    discount: moneyText(input.discount, "الخصم") ?? "0",
    notes: optionalText(input.notes, 1000, "الملاحظات"),
    lines: input.lines.map((l, i) => ({
      variant_id: optionalUuid(l.variantId, `السطر ${i + 1}: الصنف`),
      quantity: positiveMoney(l.quantity, `السطر ${i + 1}: الكمية`),
      unit_price: moneyText(l.unitPrice, `السطر ${i + 1}: السعر`) ?? "0",
      discount: moneyText(l.discount, `السطر ${i + 1}: الخصم`) ?? "0",
      tax_rule_id: optionalUuid(l.taxRuleId, `السطر ${i + 1}: الضريبة`),
    })),
  };
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>("SELECT app.acc_save_quote($1::jsonb) AS id", [JSON.stringify(doc)]);
    return (await readQuote(tx, rows[0]!.id))!;
  });
}

export async function setQuoteStatus(db: Database, tenantId: string, id: string, status: "draft" | "sent" | "cancelled"): Promise<Quote> {
  assertUuid(id, "quoteId");
  return withTenant(db, tenantId, async (tx) => {
    await tx.query("SELECT app.acc_set_quote_status($1, $2)", [id, status]);
    return (await readQuote(tx, id))!;
  });
}

export interface ConvertQuoteInput {
  date?: string;
  paymentMode: PaymentMode;
  cashAccountId?: string;
  locationId?: string;
  /** لعرض بعميل غير مسجل يُحوَّل لبيع آجل. */
  partyId?: string;
}

/** يحوّل العرض إلى فاتورة بيع (ذرياً، ومرة واحدة). يعيد معرّف الفاتورة. */
export async function convertQuote(db: Database, tenantId: string, id: string, input: ConvertQuoteInput): Promise<string> {
  assertUuid(id, "quoteId");
  if (input.paymentMode !== "cash" && input.paymentMode !== "credit") throw new DomainError("VALIDATION", "طريقة الدفع: نقدي أو آجل");
  const doc = {
    date: input.date ? assertIsoDate(input.date) : null,
    payment_mode: input.paymentMode,
    cash_account_id: optionalUuid(input.cashAccountId, "الصندوق"),
    location_id: optionalUuid(input.locationId, "الموقع"),
    party_id: optionalUuid(input.partyId, "العميل"),
  };
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>("SELECT app.acc_convert_quote($1, $2::jsonb) AS id", [id, JSON.stringify(doc)]);
    return rows[0]!.id;
  });
}

export async function getQuote(db: Database, tenantId: string, id: string): Promise<Quote | null> {
  assertUuid(id, "quoteId");
  return withTenant(db, tenantId, (tx) => readQuote(tx, id));
}

export interface QuoteSummary {
  id: string;
  displayNumber: string;
  date: string;
  validUntil: string | null;
  customer: string;
  status: QuoteStatus;
  total: string;
  invoiceId: string | null;
}

export async function listQuotes(db: Database, tenantId: string, filter: { status?: QuoteStatus; limit?: number } = {}): Promise<QuoteSummary[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; display_number: string; quote_date: string; valid_until: string | null; customer: string; status: QuoteStatus;
      total: string; invoice_id: string | null;
    }>(
      `SELECT q.id, q.display_number, q.quote_date::text AS quote_date, q.valid_until::text AS valid_until,
              coalesce(p.name, q.customer_name, '—') AS customer, q.status, q.total::text AS total, q.invoice_id
         FROM acc_quotes q LEFT JOIN acc_parties p ON p.tenant_id = q.tenant_id AND p.id = q.party_id
        WHERE $1::text IS NULL OR q.status = $1
        ORDER BY q.quote_date DESC, q.number DESC
        LIMIT $2`,
      [filter.status ?? null, Math.min(Math.max(filter.limit ?? 100, 1), 500)],
    );
    return rows.map((r) => ({
      id: r.id, displayNumber: r.display_number, date: r.quote_date, validUntil: r.valid_until, customer: r.customer,
      status: r.status, total: r.total, invoiceId: r.invoice_id,
    }));
  });
}
