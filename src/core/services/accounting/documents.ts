// المستندات: الفواتير الأربع وسندات القبض والصرف، وكشف حساب الطرف وأعمار الذمم.
// الحساب والترحيل كله في قاعدة البيانات (app.acc_post_invoice / app.acc_post_voucher)؛ هنا تحقق الشكل والقراءة.
import { DomainError } from "../../db/errors";
import { assertUuid, withTenant } from "../../db/tenant-context";
import type { Database, SqlClient } from "../../db/types";
import { formatMoney, parseDecimal, parseMoney } from "../../accounting/money";
import { coverOversale, settleOversale } from "../oversale";
import { assertIsoDate, toDate } from "./shared";

export type InvoiceKind = "sale" | "sale_return" | "purchase" | "purchase_return";
export type PaymentMode = "cash" | "credit";
type Amount = string | number;

export const INVOICE_KIND_LABELS: Readonly<Record<InvoiceKind, string>> = {
  sale: "فاتورة بيع",
  sale_return: "مرتجع بيع",
  purchase: "فاتورة شراء",
  purchase_return: "مرتجع شراء",
};

export interface InvoiceLineInput {
  variantId?: string;
  quantity: Amount;
  unitPrice?: Amount;
  discount?: Amount;
  taxRuleId?: string;
  lotCode?: string;
  serialNumber?: string;
  /** للمرتجع: السطر الأصلي (السعر والضريبة والتكلفة تُؤخذ منه). */
  originalLineId?: string;
}

export interface InvoiceInput {
  kind: InvoiceKind;
  date?: string;
  paymentMode: PaymentMode;
  partyId?: string;
  /** صندوق أو بنك (للنقدي). */
  cashAccountId?: string;
  /** الموقع الذي تخرج منه البضاعة أو تدخل إليه. */
  locationId?: string;
  originalInvoiceId?: string;
  /** شراء لبضاعة استُلمت بأمر استلام: بلا حركات مخزون جديدة. */
  receivingOrderId?: string;
  /** خصم على مستوى الفاتورة (يُوزَّع على السطور). */
  discount?: Amount;
  reference?: string;
  notes?: string;
  idempotencyKey?: string;
  lines: readonly InvoiceLineInput[];
}

export interface InvoiceLine {
  id: string;
  lineNo: number;
  variantId: string;
  sku: string;
  /** اسم الصنف كما يقرؤه الزبون (الصنف + النسخة). */
  name: string;
  quantity: string;
  unitPrice: string;
  taxRate: string;
  priceIncludesTax: boolean;
  grossAmount: string;
  discount: string;
  netAmount: string;
  taxAmount: string;
  lineTotal: string;
  originalLineId: string | null;
}

export interface Invoice {
  id: string;
  kind: InvoiceKind;
  displayNumber: string;
  date: string;
  dueDate: string | null;
  paymentMode: PaymentMode;
  partyId: string | null;
  partyName: string | null;
  cashAccountId: string | null;
  locationId: string | null;
  originalInvoiceId: string | null;
  grossTotal: string;
  discountTotal: string;
  netTotal: string;
  taxTotal: string;
  total: string;
  /** المتبقي على الفاتورة الآجلة (صفر للنقدية). */
  openAmount: string;
  journalEntryId: string | null;
  postedAt: Date;
  lines: InvoiceLine[];
}

function optUuid(v: string | undefined, label: string): string | null {
  if (v === undefined || v === "") return null;
  assertUuid(v, label);
  return v;
}

function money(v: Amount | undefined, label: string): string | null {
  if (v === undefined || v === "") return null;
  parseDecimal(v, 4, label);
  return typeof v === "number" ? String(v) : v.trim();
}

/** يرحّل فاتورة كاملة (مدير فأعلى): حركات المخزون + قيد التكلفة + القيد المالي، ذرياً. */
export async function postInvoice(db: Database, tenantId: string, input: InvoiceInput): Promise<Invoice> {
  if (!["sale", "sale_return", "purchase", "purchase_return"].includes(input.kind)) {
    throw new DomainError("VALIDATION", "نوع الفاتورة غير معروف");
  }
  if (input.paymentMode !== "cash" && input.paymentMode !== "credit") throw new DomainError("VALIDATION", "طريقة الدفع: نقدي أو آجل");
  if (input.lines.length === 0) throw new DomainError("VALIDATION", "أضف صنفاً واحداً على الأقل");
  if (input.lines.length > 300) throw new DomainError("VALIDATION", "الفاتورة تتجاوز 300 سطر");
  const lines = input.lines.map((l, i) => {
    const n = i + 1;
    const quantity = money(l.quantity, `السطر ${n}: الكمية`);
    if (!quantity || parseMoney(quantity) <= parseMoney(0)) throw new DomainError("VALIDATION", `السطر ${n}: الكمية يجب أن تكون موجبة`);
    const originalLineId = optUuid(l.originalLineId, `السطر ${n}: السطر الأصلي`);
    if (!originalLineId) {
      if (!l.variantId) throw new DomainError("VALIDATION", `السطر ${n}: اختر الصنف`);
      if (l.unitPrice === undefined || l.unitPrice === "") throw new DomainError("VALIDATION", `السطر ${n}: أدخل السعر`);
    }
    return {
      variant_id: optUuid(l.variantId, `السطر ${n}: الصنف`),
      quantity,
      unit_price: money(l.unitPrice, `السطر ${n}: السعر`),
      discount: money(l.discount, `السطر ${n}: الخصم`),
      tax_rule_id: optUuid(l.taxRuleId, `السطر ${n}: الضريبة`),
      lot_code: l.lotCode?.trim() || null,
      serial_number: l.serialNumber?.trim() || null,
      original_line_id: originalLineId,
    };
  });
  const doc = {
    kind: input.kind,
    date: input.date ? assertIsoDate(input.date) : null,
    payment_mode: input.paymentMode,
    party_id: optUuid(input.partyId, "الطرف"),
    cash_account_id: optUuid(input.cashAccountId, "الصندوق"),
    location_id: optUuid(input.locationId, "الموقع"),
    original_invoice_id: optUuid(input.originalInvoiceId, "الفاتورة الأصلية"),
    receiving_order_id: optUuid(input.receivingOrderId, "أمر الاستلام"),
    discount: money(input.discount, "خصم الفاتورة"),
    reference: input.reference?.trim() || null,
    notes: input.notes?.trim() || null,
    idempotency_key: input.idempotencyKey ?? null,
    lines,
  };
  return withTenant(db, tenantId, async (tx) => {
    // إعادة إرسال لفاتورة سُجّلت: لا حركات إضافية حولها
    const repeat = doc.idempotency_key !== null && (await tx.query("SELECT 1 FROM acc_invoices WHERE idempotency_key = $1", [doc.idempotency_key])).rows.length > 0;
    const quantities = new Map<string, number>();
    for (const l of lines) if (l.variant_id) quantities.set(l.variant_id, (quantities.get(l.variant_id) ?? 0) + Number(l.quantity));
    if (doc.kind === "sale" && doc.location_id && !repeat) {
      await gatherStock(tx, tenantId, doc.location_id, quantities);
      await coverOversale(tx, tenantId, doc.location_id, quantities);
    }
    const { rows } = await tx.query<{ id: string }>("SELECT app.acc_post_invoice($1::jsonb) AS id", [JSON.stringify(doc)]);
    if (doc.kind === "purchase" && doc.location_id && !doc.receiving_order_id && !repeat) await settleOversale(tx, tenantId, doc.location_id, quantities);
    const invoice = await readInvoice(tx, rows[0]!.id);
    if (!invoice) throw new DomainError("NOT_FOUND", "تعذر ترحيل الفاتورة");
    return invoice;
  });
}

/**
 * البضاعة على أكثر من رف في المكان نفسه: يُنقل النقص إلى موقع البيع بحركة نقل ظاهرة في الدفتر، ضمن معاملة الفاتورة نفسها.
 * بدونها يُرفض البيع «الرصيد غير كافٍ» والصنف على الرف المجاور. لا يشمل المتتبَّع بتشغيلة أو رقم، ولا فرعاً آخر.
 */
async function gatherStock(tx: SqlClient, tenantId: string, locationId: string, need: ReadonlyMap<string, number>): Promise<void> {
  for (const [variant, wanted] of need) {
    const { rows } = await tx.query<{ location_id: string; quantity: string }>(
      `SELECT s.location_id, s.quantity::text AS quantity
         FROM stock_items s
         JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id AND NOT l.is_virtual AND NOT l.on_hold
         JOIN stock_locations here ON here.tenant_id = s.tenant_id AND here.id = $2
         JOIN product_variants v ON v.tenant_id = s.tenant_id AND v.id = s.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id AND NOT t.track_lot AND NOT t.track_serial
        WHERE s.variant_id = $1 AND s.quantity > 0 AND split_part(l.path, '/', 1) = split_part(here.path, '/', 1)
        ORDER BY s.quantity DESC`,
      [variant, locationId],
    );
    const have = Number(rows.find((r) => r.location_id === locationId)?.quantity ?? 0);
    let short = Math.round((wanted - have) * 1e4) / 1e4;
    const others = rows.filter((r) => r.location_id !== locationId);
    if (short <= 0 || others.reduce((s, r) => s + Number(r.quantity), 0) < short) continue; // يكفي، أو لا يكفي أصلاً: القرار لقاعدة البيانات
    for (const o of others) {
      if (short <= 0) break;
      const take = Math.min(short, Number(o.quantity));
      await tx.query(
        `INSERT INTO stock_movements (tenant_id, movement_type, variant_id, from_location_id, to_location_id, quantity, note)
         VALUES ($1, 'transfer', $2, $3, $4, $5::numeric, 'نقل تلقائي إلى موقع البيع')`,
        [tenantId, variant, o.location_id, locationId, take.toFixed(4)],
      );
      short = Math.round((short - take) * 1e4) / 1e4;
    }
  }
}

async function readInvoice(tx: SqlClient, id: string): Promise<Invoice | null> {
  const { rows } = await tx.query<{
    id: string; kind: InvoiceKind; display_number: string; invoice_date: string; due_date: string | null; payment_mode: PaymentMode;
    party_id: string | null; party_name: string | null; cash_account_id: string | null; location_id: string | null;
    original_invoice_id: string | null; gross_total: string; discount_total: string; net_total: string; tax_total: string;
    total: string; open_amount: string; entry_id: string | null; posted_at: Date | string;
  }>(
    `SELECT i.id, i.kind, i.display_number, i.invoice_date::text AS invoice_date, i.due_date::text AS due_date, i.payment_mode,
            i.party_id, p.name AS party_name, i.cash_account_id, i.location_id, i.original_invoice_id,
            i.gross_total::text AS gross_total, i.discount_total::text AS discount_total, i.net_total::text AS net_total,
            i.tax_total::text AS tax_total, i.total::text AS total, app.acc_invoice_open_amount(i.id)::text AS open_amount,
            (SELECT e.id FROM acc_journal_entries e WHERE e.source_type = 'invoice' AND e.source_id = i.id) AS entry_id, i.posted_at
       FROM acc_invoices i LEFT JOIN acc_parties p ON p.tenant_id = i.tenant_id AND p.id = i.party_id
      WHERE i.id = $1`,
    [id],
  );
  const r = rows[0];
  if (!r) return null;
  const lines = await tx.query<{
    id: string; line_no: number; variant_id: string; sku: string; name: string; quantity: string; unit_price: string; tax_rate: string;
    price_includes_tax: boolean; gross_amount: string; discount: string; net_amount: string; tax_amount: string;
    line_total: string; original_line_id: string | null;
  }>(
    `SELECT l.id, l.line_no, l.variant_id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, l.quantity::text AS quantity, l.unit_price::text AS unit_price,
            l.tax_rate::text AS tax_rate, l.price_includes_tax, l.gross_amount::text AS gross_amount,
            (l.line_discount + l.invoice_discount)::text AS discount, l.net_amount::text AS net_amount,
            l.tax_amount::text AS tax_amount, l.line_total::text AS line_total, l.original_line_id
       FROM acc_invoice_lines l JOIN product_variants v ON v.tenant_id = l.tenant_id AND v.id = l.variant_id
       JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
      WHERE l.invoice_id = $1 ORDER BY l.line_no`,
    [id],
  );
  return {
    id: r.id,
    kind: r.kind,
    displayNumber: r.display_number,
    date: r.invoice_date,
    dueDate: r.due_date,
    paymentMode: r.payment_mode,
    partyId: r.party_id,
    partyName: r.party_name,
    cashAccountId: r.cash_account_id,
    locationId: r.location_id,
    originalInvoiceId: r.original_invoice_id,
    grossTotal: r.gross_total,
    discountTotal: r.discount_total,
    netTotal: r.net_total,
    taxTotal: r.tax_total,
    total: r.total,
    openAmount: r.open_amount,
    journalEntryId: r.entry_id,
    postedAt: toDate(r.posted_at),
    lines: lines.rows.map((l) => ({
      id: l.id,
      lineNo: Number(l.line_no),
      variantId: l.variant_id,
      sku: l.sku,
      name: l.name,
      quantity: l.quantity,
      unitPrice: l.unit_price,
      taxRate: l.tax_rate,
      priceIncludesTax: l.price_includes_tax,
      grossAmount: l.gross_amount,
      discount: l.discount,
      netAmount: l.net_amount,
      taxAmount: l.tax_amount,
      lineTotal: l.line_total,
      originalLineId: l.original_line_id,
    })),
  };
}

export async function getInvoice(db: Database, tenantId: string, id: string): Promise<Invoice | null> {
  assertUuid(id, "invoiceId");
  return withTenant(db, tenantId, (tx) => readInvoice(tx, id));
}

export interface InvoiceSummary {
  id: string;
  kind: InvoiceKind;
  displayNumber: string;
  date: string;
  dueDate: string | null;
  paymentMode: PaymentMode;
  partyId: string | null;
  partyName: string | null;
  total: string;
  openAmount: string;
}

export async function listInvoices(
  db: Database,
  tenantId: string,
  filter: { kind?: InvoiceKind; partyId?: string; openOnly?: boolean; limit?: number } = {},
): Promise<InvoiceSummary[]> {
  if (filter.partyId !== undefined) assertUuid(filter.partyId, "partyId");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; kind: InvoiceKind; display_number: string; invoice_date: string; due_date: string | null;
      payment_mode: PaymentMode; party_id: string | null; party_name: string | null; total: string; open_amount: string;
    }>(
      `SELECT * FROM (
         SELECT i.id, i.kind, i.display_number, i.invoice_date::text AS invoice_date, i.due_date::text AS due_date, i.payment_mode,
                i.party_id, p.name AS party_name, i.total::text AS total, app.acc_invoice_open_amount(i.id) AS open_num,
                app.acc_invoice_open_amount(i.id)::text AS open_amount, i.number
           FROM acc_invoices i LEFT JOIN acc_parties p ON p.tenant_id = i.tenant_id AND p.id = i.party_id
          WHERE ($1::text IS NULL OR i.kind = $1) AND ($2::uuid IS NULL OR i.party_id = $2)
       ) x
       WHERE NOT $3 OR x.open_num > 0
       ORDER BY x.invoice_date DESC, x.number DESC
       LIMIT $4`,
      [filter.kind ?? null, filter.partyId ?? null, filter.openOnly === true, Math.min(Math.max(filter.limit ?? 100, 1), 500)],
    );
    return rows.map((r) => ({
      id: r.id, kind: r.kind, displayNumber: r.display_number, date: r.invoice_date, dueDate: r.due_date,
      paymentMode: r.payment_mode, partyId: r.party_id, partyName: r.party_name, total: r.total, openAmount: r.open_amount,
    }));
  });
}

// ── السندات ──

export type VoucherKind = "receipt" | "payment";

export interface VoucherInput {
  kind: VoucherKind;
  date?: string;
  /** طرف (عميل/مورد) أو حساب مقابل (مصروف، إيراد، رأس مال…)، أحدهما. */
  partyId?: string;
  counterAccountId?: string;
  cashAccountId: string;
  /** بعملة الصندوق: للصندوق الأجنبي المبلغ بالدولار مثلاً، ومعه سعر الصرف. */
  amount: Amount;
  /** سعر صرف عملة الصندوق الأجنبي إلى العملة الأساسية (مطلوب له فقط). */
  exchangeRate?: Amount;
  reference?: string;
  memo?: string;
  idempotencyKey?: string;
  /** بالعملة الأساسية. */
  allocations?: readonly { invoiceId: string; amount?: Amount }[];
}

export interface Voucher {
  id: string;
  kind: VoucherKind;
  displayNumber: string;
  date: string;
  partyId: string | null;
  counterAccountId: string | null;
  cashAccountId: string;
  /** بالعملة الأساسية. */
  amount: string;
  /** للصندوق الأجنبي: عملته ومبلغه وسعر الصرف. */
  currency: string | null;
  amountCurrency: string | null;
  exchangeRate: string | null;
  allocated: string;
  memo: string | null;
  journalEntryId: string | null;
}

export async function postVoucher(db: Database, tenantId: string, input: VoucherInput): Promise<Voucher> {
  if (input.kind !== "receipt" && input.kind !== "payment") throw new DomainError("VALIDATION", "نوع السند: قبض أو صرف");
  const partyId = optUuid(input.partyId, "الطرف");
  const counterId = optUuid(input.counterAccountId, "الحساب المقابل");
  if ((partyId === null) === (counterId === null)) throw new DomainError("VALIDATION", "اختر عميلاً/مورداً أو حساباً مقابلاً (أحدهما)");
  const amount = money(input.amount, "مبلغ السند");
  if (!amount || parseMoney(amount) <= parseMoney(0)) throw new DomainError("VALIDATION", "مبلغ السند يجب أن يكون موجباً");
  const rate = input.exchangeRate === undefined || input.exchangeRate === "" ? null : String(input.exchangeRate).trim();
  if (rate !== null && !/^\d+(\.\d{1,10})?$/.test(rate)) throw new DomainError("VALIDATION", "سعر الصرف رقم موجب (حتى 10 خانات عشرية)");
  const doc = {
    kind: input.kind,
    date: input.date ? assertIsoDate(input.date) : null,
    party_id: partyId,
    counter_account_id: counterId,
    cash_account_id: optUuid(input.cashAccountId, "الصندوق"),
    amount,
    exchange_rate: rate,
    reference: input.reference?.trim() || null,
    memo: input.memo?.trim() || null,
    idempotency_key: input.idempotencyKey ?? null,
    allocations: (input.allocations ?? []).map((a, i) => ({
      invoice_id: optUuid(a.invoiceId, `التخصيص ${i + 1}: الفاتورة`),
      // فارغ = الأقل من باقي السند والمتبقي على الفاتورة (يُحسب في قاعدة البيانات)
      amount: a.amount === undefined || a.amount === "" ? null : money(a.amount, `التخصيص ${i + 1}: المبلغ`),
    })),
  };
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>("SELECT app.acc_post_voucher($1::jsonb) AS id", [JSON.stringify(doc)]);
    return (await readVoucher(tx, rows[0]!.id))!;
  });
}

async function readVoucher(tx: SqlClient, id: string): Promise<Voucher | null> {
  const { rows } = await tx.query<{
    id: string; kind: VoucherKind; display_number: string; voucher_date: string; party_id: string | null;
    counter_account_id: string | null; cash_account_id: string; amount: string; allocated: string; memo: string | null; entry_id: string | null;
    currency: string | null; amount_currency: string | null; exchange_rate: string | null;
  }>(
    `SELECT v.id, v.kind, v.display_number, v.voucher_date::text AS voucher_date, v.party_id, v.counter_account_id,
            v.cash_account_id, v.amount::text AS amount, v.currency, v.amount_currency::text AS amount_currency,
            trim_scale(v.exchange_rate)::text AS exchange_rate,
            coalesce((SELECT sum(a.amount) FROM acc_voucher_allocations a WHERE a.tenant_id = v.tenant_id AND a.voucher_id = v.id), 0)::text AS allocated,
            v.memo, (SELECT e.id FROM acc_journal_entries e WHERE e.source_type = 'voucher' AND e.source_id = v.id) AS entry_id
       FROM acc_vouchers v WHERE v.id = $1`,
    [id],
  );
  const r = rows[0];
  return r
    ? {
        id: r.id, kind: r.kind, displayNumber: r.display_number, date: r.voucher_date, partyId: r.party_id,
        counterAccountId: r.counter_account_id, cashAccountId: r.cash_account_id, amount: r.amount,
        currency: r.currency, amountCurrency: r.amount_currency, exchangeRate: r.exchange_rate,
        allocated: r.allocated, memo: r.memo, journalEntryId: r.entry_id,
      }
    : null;
}

export async function getVoucher(db: Database, tenantId: string, id: string): Promise<Voucher | null> {
  assertUuid(id, "voucherId");
  return withTenant(db, tenantId, (tx) => readVoucher(tx, id));
}

// ── كشف الحساب وأعمار الذمم ──

export interface StatementLine {
  date: string;
  entryId: string;
  source: string;
  reference: string | null;
  memo: string | null;
  debit: string;
  credit: string;
  /** الرصيد الجاري: موجب = على الطرف (مدين)، سالب = له (دائن). */
  balance: string;
}

export interface PartyStatement {
  partyId: string;
  from: string | null;
  to: string | null;
  openingBalance: string;
  lines: StatementLine[];
  closingBalance: string;
}

/** كشف حساب عميل أو مورد من حسابَي الذمم، برصيد جارٍ. */
export async function partyStatement(
  db: Database,
  tenantId: string,
  partyId: string,
  range: { from?: string; to?: string } = {},
): Promise<PartyStatement> {
  assertUuid(partyId, "partyId");
  const from = range.from ? assertIsoDate(range.from) : null;
  const to = range.to ? assertIsoDate(range.to) : null;
  return withTenant(db, tenantId, async (tx) => {
    const scope = `FROM acc_journal_lines l
      JOIN acc_journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
      JOIN acc_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id AND a.system_key IN ('receivable', 'payable')
     WHERE l.party_id = $1`;
    const opening = await tx.query<{ v: string }>(
      `SELECT coalesce(sum(l.debit - l.credit), 0)::text AS v ${scope} AND $2::date IS NOT NULL AND e.entry_date < $2::date`,
      [partyId, from],
    );
    const openingValue = opening.rows[0]?.v ?? "0";
    const { rows } = await tx.query<{
      entry_date: string; entry_id: string; source_type: string; reference: string | null; memo: string | null;
      debit: string; credit: string; balance: string;
    }>(
      `SELECT e.entry_date::text AS entry_date, e.id AS entry_id, e.source_type, e.reference, e.memo,
              l.debit::text AS debit, l.credit::text AS credit,
              ($4::numeric + sum(l.debit - l.credit) OVER (ORDER BY e.entry_date, e.number, l.line_no ROWS UNBOUNDED PRECEDING))::text AS balance
         ${scope} AND ($2::date IS NULL OR e.entry_date >= $2::date) AND ($3::date IS NULL OR e.entry_date <= $3::date)
        ORDER BY e.entry_date, e.number, l.line_no`,
      [partyId, from, to, openingValue],
    );
    const lines = rows.map((r) => ({
      date: r.entry_date, entryId: r.entry_id, source: r.source_type, reference: r.reference, memo: r.memo,
      debit: r.debit, credit: r.credit, balance: formatMoney(parseMoney(r.balance)),
    }));
    return {
      partyId,
      from,
      to,
      openingBalance: formatMoney(parseMoney(openingValue)),
      lines,
      closingBalance: lines.length ? lines[lines.length - 1]!.balance : formatMoney(parseMoney(openingValue)),
    };
  });
}

export interface AgingRow {
  partyId: string;
  partyName: string;
  current: string;
  days1to30: string;
  days31to60: string;
  days61to90: string;
  over90: string;
  total: string;
}

/** أعمار الذمم المفتوحة حسب تاريخ الاستحقاق (عملاء للبيع، موردون للشراء). */
export async function agingReport(db: Database, tenantId: string, kind: "receivable" | "payable", asOf: string): Promise<AgingRow[]> {
  assertIsoDate(asOf);
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      party_id: string; party_name: string; current: string; d30: string; d60: string; d90: string; over: string; total: string;
    }>(
      `WITH open AS (
         SELECT i.party_id, app.acc_invoice_open_amount(i.id) AS amt, $2::date - coalesce(i.due_date, i.invoice_date) AS late
           FROM acc_invoices i
          WHERE i.payment_mode = 'credit' AND i.kind = $1 AND i.invoice_date <= $2::date
       )
       SELECT o.party_id, p.name AS party_name,
              coalesce(sum(amt) FILTER (WHERE late <= 0), 0)::text AS current,
              coalesce(sum(amt) FILTER (WHERE late BETWEEN 1 AND 30), 0)::text AS d30,
              coalesce(sum(amt) FILTER (WHERE late BETWEEN 31 AND 60), 0)::text AS d60,
              coalesce(sum(amt) FILTER (WHERE late BETWEEN 61 AND 90), 0)::text AS d90,
              coalesce(sum(amt) FILTER (WHERE late > 90), 0)::text AS over,
              sum(amt)::text AS total
         FROM open o JOIN acc_parties p ON p.tenant_id = app.current_tenant_id() AND p.id = o.party_id
        WHERE o.amt > 0
        GROUP BY o.party_id, p.name
        ORDER BY sum(amt) DESC`,
      [kind === "receivable" ? "sale" : "purchase", asOf],
    );
    return rows.map((r) => ({
      partyId: r.party_id, partyName: r.party_name, current: r.current, days1to30: r.d30, days31to60: r.d60,
      days61to90: r.d90, over90: r.over, total: r.total,
    }));
  });
}

export interface VoucherSummary {
  id: string;
  kind: VoucherKind;
  displayNumber: string;
  date: string;
  /** اسم الطرف أو الحساب المقابل. */
  counterparty: string;
  cashAccountName: string;
  amount: string;
  currency: string | null;
  amountCurrency: string | null;
  memo: string | null;
}

export async function listVouchers(db: Database, tenantId: string, filter: { partyId?: string; limit?: number } = {}): Promise<VoucherSummary[]> {
  if (filter.partyId !== undefined) assertUuid(filter.partyId, "partyId");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; kind: VoucherKind; display_number: string; voucher_date: string; counterparty: string; cash_name: string; amount: string; memo: string | null;
      currency: string | null; amount_currency: string | null;
    }>(
      `SELECT v.id, v.kind, v.display_number, v.voucher_date::text AS voucher_date,
              coalesce(p.name, ca.name) AS counterparty, cash.name AS cash_name, v.amount::text AS amount, v.memo,
              v.currency, v.amount_currency::text AS amount_currency
         FROM acc_vouchers v
         LEFT JOIN acc_parties p ON p.tenant_id = v.tenant_id AND p.id = v.party_id
         LEFT JOIN acc_accounts ca ON ca.tenant_id = v.tenant_id AND ca.id = v.counter_account_id
         JOIN acc_accounts cash ON cash.tenant_id = v.tenant_id AND cash.id = v.cash_account_id
        WHERE $1::uuid IS NULL OR v.party_id = $1
        ORDER BY v.voucher_date DESC, v.posted_at DESC
        LIMIT $2`,
      [filter.partyId ?? null, Math.min(Math.max(filter.limit ?? 100, 1), 500)],
    );
    return rows.map((r) => ({
      id: r.id, kind: r.kind, displayNumber: r.display_number, date: r.voucher_date, counterparty: r.counterparty,
      cashAccountName: r.cash_name, amount: r.amount, currency: r.currency, amountCurrency: r.amount_currency, memo: r.memo,
    }));
  });
}

/** آخر سعر شراء لكل صنف: يُقترح في فاتورة الشراء الجديدة فلا يُكتب من الذاكرة. */
export async function lastPurchasePrices(db: Database, tenantId: string): Promise<Map<string, string>> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ variant_id: string; unit_price: string }>(
      `SELECT DISTINCT ON (l.variant_id) l.variant_id, trim_scale(l.unit_price)::text AS unit_price
         FROM acc_invoice_lines l JOIN acc_invoices i ON i.tenant_id = l.tenant_id AND i.id = l.invoice_id
        WHERE i.kind = 'purchase'
        ORDER BY l.variant_id, i.posted_at DESC`,
    );
    return new Map(rows.map((r) => [r.variant_id, r.unit_price]));
  });
}
