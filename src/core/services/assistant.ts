// المساعد الصوتي والبحث الشامل: يبحث في الأصناف (والمحاسبة إن كانت مفتوحة ومسموحة) ويجيب عن أسئلة قصيرة:
// «رصيد أبو أحمد»، «مبيعات اليوم»، «كم في الصندوق»، «كم بقي من طقم الكاسات». قراءة فقط تحت RLS.
import { withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { normalizeArabic } from "../../lib/voice/interpret";
import { unitName } from "./accounting/pos";

export interface AssistantItem {
  id: string;
  sku: string;
  name: string;
  price: string;
  onHand: string;
  unit: string;
}

export interface AssistantParty {
  id: string;
  name: string;
  kind: "customer" | "supplier" | "both";
  phone: string | null;
  /** موجب = عليه لنا، سالب = له علينا. */
  balance: string;
}

export interface AssistantInvoice {
  id: string;
  number: string;
  party: string | null;
  date: string;
  total: string;
}

export interface AssistantAnswer {
  /** جملة تُعرض وتُقرأ صوتياً. */
  text: string;
  href?: string;
}

export interface AssistantResult {
  answer: AssistantAnswer | null;
  items: AssistantItem[];
  parties: AssistantParty[];
  invoices: AssistantInvoice[];
}

const BALANCE_WORDS = ["رصيد", "حساب", "كم عليه", "كم له", "كم علي", "ديون", "دين", "ذمه"].map(normalizeArabic);
const SALES_WORDS = ["مبيعات", "مبيع", "بعنا", "بيعنا", "دخل اليوم", "غله", "غلة"].map(normalizeArabic);
const CASH_WORDS = ["الصندوق", "صندوق", "النقد", "الكاش", "كاش"].map(normalizeArabic);
const STOCK_WORDS = ["كم بقي", "كم باقي", "كم عندي", "كم في المخزن", "المتوفر", "متوفر", "مخزون"].map(normalizeArabic);
const STOP = new Set(["رصيد", "حساب", "كم", "عليه", "له", "علي", "ديون", "دين", "ذمه", "عند", "عندي", "بقي", "باقي", "من", "في", "المخزن", "متوفر", "المتوفر", "مخزون", "شو", "ايش", "اعطيني", "ابحث", "عن", "افتح", "اعرض"].map(normalizeArabic));

function terms(q: string): string[] {
  return normalizeArabic(q)
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(" ")
    .filter((t) => t.length >= 2 && !STOP.has(t));
}

const fmt = (v: string | number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(v));

/** مطابقة مرنة: كل كلمة بحث تظهر في الاسم بعد التوحيد (يسقط «ال» التعريف). */
function likePatterns(q: string): string[] {
  return terms(q).map((t) => `%${t.startsWith("ال") && t.length > 4 ? t.slice(2) : t}%`);
}

async function searchItems(tx: SqlClient, patterns: readonly string[], raw: string): Promise<AssistantItem[]> {
  const { rows } = await tx.query<{ id: string; sku: string; name: string; price: string; on_hand: string; unit: string; sector: string }>(
    `SELECT v.id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, coalesce(v.price, t.base_price)::text AS price,
            coalesce((SELECT sum(s.quantity) FROM stock_items s JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
                       WHERE s.variant_id = v.id AND NOT l.is_virtual), 0)::text AS on_hand, t.unit, t.sector
       FROM product_variants v JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
      WHERE v.status = 'active'
        AND (lower(v.sku) = lower($2) OR v.barcode = $2
             OR (cardinality($1::text[]) > 0 AND (SELECT bool_and(app.ar_norm(t.name || ' ' || coalesce(v.name, '') || ' ' || v.sku) LIKE p) FROM unnest($1::text[]) p)))
      ORDER BY (lower(v.sku) = lower($2) OR v.barcode = $2) DESC, name
      LIMIT 8`,
    [patterns, raw.trim()],
  );
  return rows.map((r) => ({ id: r.id, sku: r.sku, name: r.name, price: r.price, onHand: r.on_hand, unit: unitName(r.sector, r.unit) }));
}

async function searchParties(tx: SqlClient, patterns: readonly string[]): Promise<AssistantParty[]> {
  if (patterns.length === 0) return [];
  const { rows } = await tx.query<{ id: string; name: string; kind: AssistantParty["kind"]; phone: string | null; balance: string }>(
    `SELECT p.id, p.name, p.kind, p.phone,
            coalesce((SELECT sum(l.debit - l.credit) FROM acc_journal_lines l
                       JOIN acc_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id AND a.system_key IN ('receivable', 'payable')
                      WHERE l.party_id = p.id), 0)::text AS balance
       FROM acc_parties p
      WHERE p.is_active AND (SELECT bool_and(app.ar_norm(p.name || ' ' || p.code || ' ' || coalesce(p.phone, '')) LIKE x) FROM unnest($1::text[]) x)
      ORDER BY p.name LIMIT 6`,
    [patterns],
  );
  return rows;
}

async function searchInvoices(tx: SqlClient, raw: string): Promise<AssistantInvoice[]> {
  const m = /([A-Za-z]{1,2})\s*-?\s*(\d+)/.exec(raw);
  if (!m) return [];
  const { rows } = await tx.query<{ id: string; display_number: string; party: string | null; invoice_date: string; total: string }>(
    `SELECT i.id, i.display_number, p.name AS party, i.invoice_date::text AS invoice_date, i.total::text AS total
       FROM acc_invoices i LEFT JOIN acc_parties p ON p.tenant_id = i.tenant_id AND p.id = i.party_id
      WHERE upper(i.display_number) = upper($1) LIMIT 3`,
    [`${m[1]}-${m[2]}`],
  );
  return rows.map((r) => ({ id: r.id, number: r.display_number, party: r.party, date: r.invoice_date, total: r.total }));
}

/**
 * يبحث ويجيب. accounting = الميزة مفتوحة والمستخدم مدير فأعلى (الأرصدة والمبيعات حساسة).
 * day = اليوم المحلي للمتجر (YYYY-MM-DD).
 */
export async function assistantQuery(
  db: Database,
  tenantId: string,
  query: string,
  opts: { accounting: boolean; day: string; currency: string },
): Promise<AssistantResult> {
  const q = query.trim().slice(0, 200);
  if (!q) return { answer: null, items: [], parties: [], invoices: [] };
  const norm = normalizeArabic(q);
  const has = (words: readonly string[]) => words.some((w) => norm.includes(w));
  const patterns = likePatterns(q);

  return withTenant(db, tenantId, async (tx) => {
    const [items, parties, invoices] = await Promise.all([
      searchItems(tx, patterns, q),
      opts.accounting ? searchParties(tx, patterns) : Promise.resolve([]),
      opts.accounting ? searchInvoices(tx, q) : Promise.resolve([]),
    ]);
    let answer: AssistantAnswer | null = null;

    if (opts.accounting && has(SALES_WORDS)) {
      const { rows } = await tx.query<{ n: number; total: string }>(
        `SELECT count(*)::int AS n, coalesce(sum(total), 0)::text AS total FROM acc_invoices WHERE kind = 'sale' AND invoice_date = $1::date`,
        [opts.day],
      );
      answer = { text: `مبيعات اليوم ${fmt(rows[0]!.total)} ${opts.currency} في ${rows[0]!.n} فاتورة`, href: "/accounting/invoices?kind=sale" };
    } else if (opts.accounting && has(CASH_WORDS)) {
      const { rows } = await tx.query<{ v: string }>(
        `SELECT coalesce(sum(l.debit - l.credit), 0)::text AS v FROM acc_journal_lines l
           JOIN acc_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id WHERE a.cash_kind IS NOT NULL`,
      );
      answer = { text: `في الصناديق والبنوك ${fmt(rows[0]!.v)} ${opts.currency}`, href: "/accounting/treasury" };
    } else if (opts.accounting && has(BALANCE_WORDS) && parties[0]) {
      const p = parties[0];
      const b = Number(p.balance);
      answer = {
        text: b === 0 ? `حساب ${p.name} مسدَّد` : b > 0 ? `على ${p.name} ${fmt(b)} ${opts.currency}` : `لـ${p.name} علينا ${fmt(-b)} ${opts.currency}`,
        href: `/accounting/parties/${p.id}`,
      };
    } else if (has(STOCK_WORDS) && items[0]) {
      const i = items[0];
      answer = { text: `المتوفر من ${i.name}: ${fmt(i.onHand)} ${i.unit}`, href: `/catalog?q=${encodeURIComponent(i.sku)}` };
    }
    return { answer, items, parties, invoices };
  });
}
