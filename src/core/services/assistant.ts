// المساعد: يجيب عن أسئلة صاحب المحل بلهجته، قراءة فقط تحت RLS المتجر.
//   المال: «قديش بعنا مبارح»، «كم ربحنا هالشهر»، «شو في بالصندوق»، «رصيد أبو أحمد»، «مين أكتر واحد عليه»، «كم علينا».
//   البضاعة: «كم بقي من الكاسات»، «وين الخوذ الصفرا»، «قديش سعر الغلاية»، «شو لازم نطلب»، «شو أكتر شي انباع».
//   ومعهما: سعر الصرف، الشيكات، الأقساط، وآخر فاتورة لزبون.
// الأسماء تُطابق بمحرّك البحث نفسه (lib/search): لهجة وجموع وأخطاء إملائية. وعند الالتباس يُعرض أكثر من اسم ولا يُخمَّن في مال الناس.
import { count } from "../../lib/arabic";
import { SearchIndex } from "../../lib/search/engine";
import { understandQuery } from "../../lib/search/query";
import { normalizeArabic } from "../../lib/search/text";
import { periodIn, type Period } from "../../lib/voice/period";
import { currencyUnit } from "../accounting/currency";
import { withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import type { ItemFacts } from "../item-facts";
import { loadItemFacts } from "./item-facts";
import { chequeSummary } from "./accounting/cheques";
import { dueInstallments } from "./accounting/installments";
import { unitName } from "./accounting/pos";
import { incomeStatement, itemProfitability } from "./accounting/statements";
import { listCashAccounts } from "./accounting/treasury";
import { currentUsdRate } from "./usd-pricing";

export interface AssistantItem {
  id: string;
  templateId: string;
  sku: string;
  barcode: string | null;
  name: string;
  category: string | null;
  brand: string | null;
  price: string;
  priceUsd: string | null;
  onHand: string;
  /** بلغ حد إعادة الطلب ولم ينفد. */
  low: boolean;
  unit: string;
  /** غائب في نسخة محفوظة على الجهاز من إصدار سابق. */
  facts?: ItemFacts;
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
  /** تفصيل يُعرض تحت الجواب. */
  rows?: { label: string; value: string; href?: string }[];
}

export interface AssistantResult {
  answer: AssistantAnswer | null;
  items: AssistantItem[];
  parties: AssistantParty[];
  invoices: AssistantInvoice[];
}

export interface AssistantOptions {
  /** الميزة مفتوحة والمستخدم مدير فأعلى (الأرصدة والمبيعات والأرباح حساسة). */
  accounting: boolean;
  /** اليوم المحلي للمتجر YYYY-MM-DD. */
  day: string;
  currency: string;
}

const fmt = (v: string | number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(v));
const words = (s: string) => new RegExp(`(?:^| )(?:${s.split("|").map((w) => normalizeArabic(w)).join("|")})(?= |$)`);

const ASK = {
  profit: words("ربح|ربحنا|ربحت|الربح|ارباح|الارباح|ارباحنا|ربحي|صافي|خسارة|خسرنا"),
  expenses: words("مصاريف|المصاريف|مصروف|المصروف|مصروفات|المصروفات|صرفنا|مصاريفنا"),
  best: /(?:اكتر|اكثر|افضل|احسن) (?:شي |صنف |الاصناف |اصناف |منتج )?(?:عم |كان )?(?:مبيعا?|انباع|ينباع|بينباع|بنبيعه|طلبا?|مطلوب|حركه)|الاكثر مبيعا?|الاكتر مبيعا?/,
  sales: words("مبيعات|المبيعات|مبيع|مبيعاتنا|بعنا|بعت|بيعنا|غلة|الغلة|الغله|انباع|بيع"),
  cash: words("الصندوق|صندوق|بالصندوق|الكاش|كاش|النقد|الخزنة|الدرج|معنا مصاري|المصاري"),
  debtors: /مين (?:الي |يلي |اللي )?(?:عليه|عليهم|مديون|بده|لازم يدفع|بدنا منه|الي عنده)|(?:اكتر|اكثر) (?:واحد|زبون|حدا) (?:عليه|مديون)|ديون (?:ال)?(?:زباين|زبائن|عملاء|ناس)|(?:كم|قديش|شقد) (?:النا|الي|لنا|لي) (?:عند الناس|عند الزباين|برا|ديون)?$/,
  creditors: /(?:كم|قديش|شقد|شو) علينا|علينا (?:كم|ديون|للموردين)|ديون (?:ال)?موردين|(?:لمين|مين) (?:لازم ندفع|بدنا ندفع|اله معنا)/,
  balance: words("رصيد|حساب|كشف|عليه|عليها|بده|الو|اله|دين|ديون|ذمة|باقي عليه|كم علي|كم على"),
  where: words("وين|اين|فين|بأي رف|باي رف|مكان|موقع|محل"),
  price: words("سعر|السعر|سعره|سعرها|بكم|حقه|حقها|تمن|ثمن|قديش|شقد|بقديش"),
  stock: words("كم بقي|كم باقي|كم عندي|كم عنا|كم ضل|قديش بقي|قديش باقي|قديش ضل|قديش عنا|باقي|بقي|ضل|المتوفر|متوفر|مخزون|كمية|الكمية|رصيد"),
  lowList: /(?:شو|ايش|ما) (?:لازم|بدنا|ناقص|ناقصنا|ناقصني|بيلزمنا|ينقصنا|خلص|خلصان)|(?:لازم|بدنا) (?:نطلب|نشتري|نوصي)|(?:اصناف|شي|شو) (?:خلصان|خلصت|ناقص|ناقصه)|قرب (?:يخلص|تخلص)|تحت الحد/,
  rate: /سعر (?:ال)?(?:صرف|دولار)|(?:قديش|بكم|بقديش|كم|شقد) (?:ال)?(?:دولار|صرف)(?: اليوم)?$|^(?:ال)?دولار(?: اليوم)?$/,
  cheques: words("شيك|شيكات|الشيكات|شيكاتنا"),
  installments: words("قسط|اقساط|الاقساط|متاخرات|المتاخرات|متاخرين"),
  lastInvoice: /(?:اخر|احدث) (?:فاتوره|فواتير|بيعه|عمليه)/,
} as const;

/** كلام السؤال نفسه، لا اسم الصنف أو الشخص. */
const QUESTION = new Set(
  ("كم قديش شقد شو ايش ما مين وين اين فين بكم بقديش سعر السعر سعره سعرها حق حقه حقها تمن ثمن رصيد حساب كشف عليه عليها علينا بده بدها اله الها الو لنا النا الي دين ديون ذمة باقي بقي ضل عندي عنا عند لعند لحساب " +
    "المتوفر متوفر مخزون كمية الكمية موجود اخر احدث فاتورة فواتير شيك شيكات قسط اقساط متاخرات لازم ندفع يدفع اليوم مبارح امبارح امس هلق اعطيني عطيني قلي خبرني بدي اعرف ممكن لو سمحت من على علي في عن مع يا هو هي صار لسا لسه بعد كل صندوق الصندوق مبيعات ربح")
    .split(" ")
    .map(normalizeArabic),
);

/** اسم من يُسأل عنه بعد حذف كلام السؤال: «كم باقي على أبو أحمد» ← «ابو احمد». */
function subject(question: string): string {
  const { text } = understandQuery(question);
  return text
    .split(" ")
    .filter((w) => w && !QUESTION.has(w) && !(w.startsWith("ل") && QUESTION.has(w.slice(1))))
    .join(" ")
    .trim();
}

/** كل أصناف المتجر النشطة بما يلزم البحث والمرشّحات. */
export async function assistantItems(db: Database, tenantId: string): Promise<AssistantItem[]> {
  return withTenant(db, tenantId, (tx) => loadItems(tx, tenantId));
}

async function loadItems(tx: SqlClient, tenantId: string): Promise<AssistantItem[]> {
  const { rows } = await tx.query<{
    id: string; template_id: string; sku: string; barcode: string | null; name: string; category: string | null; brand: string | null; price: string;
    price_usd: string | null; on_hand: string; reorder_point: string | null; unit: string; sector: string;
  }>(
    `WITH stock AS (
       SELECT s.variant_id, sum(s.quantity) AS qty FROM stock_items s
         JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
        WHERE NOT l.is_virtual GROUP BY s.variant_id
     )
     SELECT v.id, t.id AS template_id, v.sku, v.barcode, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, t.category,
            coalesce(t.brand, t.attributes ->> 'brand') AS brand, trim_scale(coalesce(v.price, t.base_price))::text AS price,
            trim_scale(v.price_usd)::text AS price_usd, trim_scale(coalesce(k.qty, 0))::text AS on_hand, v.reorder_point::text AS reorder_point, t.unit, t.sector
       FROM product_variants v
       JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
       LEFT JOIN stock k ON k.variant_id = v.id
      WHERE v.status = 'active' AND t.status = 'active'
      ORDER BY t.name, v.sku`,
  );
  const facts = await loadItemFacts(tx, tenantId);
  return rows.map((r) => ({
    id: r.id, templateId: r.template_id, sku: r.sku, barcode: r.barcode, name: r.name, category: r.category, brand: r.brand, price: r.price, priceUsd: r.price_usd, onHand: r.on_hand,
    low: Number(r.on_hand) > 0 && r.reorder_point !== null && Number(r.on_hand) <= Number(r.reorder_point), unit: unitName(r.sector, r.unit), facts: facts(r.template_id),
  }));
}

export const itemIndex = (items: readonly AssistantItem[]) => new SearchIndex(items, (i) => ({ name: i.name, codes: [i.sku, i.barcode, ...(i.facts?.codes ?? [])], extra: [i.category, i.brand, i.facts?.words] }));

async function loadParties(tx: SqlClient): Promise<AssistantParty[]> {
  const { rows } = await tx.query<AssistantParty & { code: string }>(
    `SELECT p.id, p.name, p.kind, p.phone, p.code,
            coalesce((SELECT sum(l.debit - l.credit) FROM acc_journal_lines l
                       JOIN acc_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id AND a.system_key IN ('receivable', 'payable')
                      WHERE l.party_id = p.id), 0)::text AS balance
       FROM acc_parties p WHERE p.is_active ORDER BY p.name`,
  );
  return rows;
}

const INVOICE = `SELECT i.id, i.display_number AS number, p.name AS party, i.invoice_date::text AS date, i.total::text AS total
                   FROM acc_invoices i LEFT JOIN acc_parties p ON p.tenant_id = i.tenant_id AND p.id = i.party_id`;

async function findInvoices(tx: SqlClient, raw: string): Promise<AssistantInvoice[]> {
  const m = /([A-Za-z]{1,2})\s*-?\s*(\d+)/.exec(raw);
  const spoken = /(?:فاتور[ةه]|فواتير) (?:رقم )?(\d+)/.exec(normalizeArabic(raw))?.[1];
  if (!m && !spoken) return [];
  const { rows } = await tx.query<AssistantInvoice>(`${INVOICE} WHERE upper(i.display_number) = ANY ($1::text[]) ORDER BY i.invoice_date DESC LIMIT 4`, [
    m ? [`${m[1]}-${m[2]}`.toUpperCase()] : [`S-${spoken}`, `P-${spoken}`],
  ]);
  return rows;
}

const balanceText = (p: AssistantParty, unit: string) => {
  const b = Number(p.balance);
  return b === 0 ? `حساب ${p.name} مسدَّد` : b > 0 ? `على ${p.name} ${fmt(b)} ${unit}` : `لـ${p.name} علينا ${fmt(-b)} ${unit}`;
};

/** يبحث ويجيب. ما لا يحق للمستخدم رؤيته لا يُستعلم عنه أصلاً. */
export async function assistantQuery(db: Database, tenantId: string, query: string, opts: AssistantOptions): Promise<AssistantResult> {
  const q = query.trim().slice(0, 200);
  const empty: AssistantResult = { answer: null, items: [], parties: [], invoices: [] };
  if (!q) return empty;
  const norm = normalizeArabic(q).replace(/[؟?!.,،]/g, " ").replace(/\s+/g, " ").trim();
  const unit = currencyUnit(opts.currency);
  const about = subject(q);
  const period = periodIn(q, opts.day);

  const { items, parties, invoices, places } = await withTenant(db, tenantId, async (tx) => {
    const all = await loadItems(tx, tenantId);
    const found = itemIndex(all).search(about || q, 8);
    const people = opts.accounting ? await loadParties(tx) : [];
    const who = opts.accounting && about ? new SearchIndex(people, (p) => ({ name: p.name, codes: [p.phone] })).search(about, 6) : [];
    const wantsPlace = found.length > 0 && (ASK.where.test(norm) || ASK.stock.test(norm));
    const spots = wantsPlace
      ? (
          await tx.query<{ name: string; path: string; qty: string }>(
            `SELECT l.name, l.path, sum(s.quantity)::text AS qty FROM stock_items s JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
              WHERE s.variant_id = $1 AND NOT l.is_virtual AND s.quantity > 0 GROUP BY l.name, l.path ORDER BY sum(s.quantity) DESC LIMIT 8`,
            [found[0]!.item.id],
          )
        ).rows
      : [];
    return { items: found, parties: { all: people, who }, invoices: opts.accounting ? await findInvoices(tx, q) : [], places: spots };
  });

  const result: AssistantResult = { answer: null, items: items.map((h) => h.item), parties: parties.who.map((h) => h.item), invoices };
  const item = items[0]?.item;
  const person = parties.who[0];
  // اسم الشخص يغلب اسم الصنف حين يطابق أكثر («حساب أبو أحمد للأدوات»)
  const personal = person !== undefined && (!items[0] || person.score >= items[0].score);

  result.answer = opts.accounting ? await moneyAnswer() : null;
  result.answer ??= await stockAnswer();
  return result;

  async function moneyAnswer(): Promise<AssistantAnswer | null> {
    const p: Period = period ?? { from: opts.day, to: opts.day, label: "اليوم" };
    if (ASK.rate.test(norm)) {
      const rate = await withTenant(db, tenantId, currentUsdRate);
      return rate ? { text: `الدولار بـ${fmt(rate.rate)} ${unit}`, href: "/catalog/pricing" } : { text: "لم يُحدَّد سعر صرف للدولار بعد", href: "/catalog/pricing" };
    }
    if (ASK.best.test(norm)) {
      const range = period ?? monthOf(opts.day);
      const top = (await itemProfitability(db, tenantId, { from: range.from, to: range.to })).filter((r) => Number(r.quantity) > 0).sort((a, b) => Number(b.quantity) - Number(a.quantity)).slice(0, 5);
      if (!top.length) return { text: `لا مبيعات بفواتير ${range.label}`, href: "/accounting/reports" };
      return { text: `الأكثر مبيعاً ${range.label}: ${top[0]!.name}، ${fmt(top[0]!.quantity)} قطعة`, href: "/accounting/reports", rows: top.map((r) => ({ label: r.name, value: fmt(r.quantity), href: `/catalog?q=${encodeURIComponent(r.sku)}` })) };
    }
    if (ASK.profit.test(norm)) {
      const range = period ?? monthOf(opts.day);
      const s = await incomeStatement(db, tenantId, { from: range.from, to: range.to });
      const net = Number(s.netProfit);
      return {
        text: `${net < 0 ? "خسارة" : "صافي الربح"} ${range.label} ${fmt(Math.abs(net))} ${unit}`,
        href: `/accounting/reports?from=${range.from}&to=${range.to}`,
        rows: [
          { label: "صافي المبيعات", value: fmt(s.netSales) },
          { label: "تكلفة البضاعة", value: fmt(s.costOfSales) },
          { label: "المصاريف", value: fmt(Number(s.totalExpenses) - Number(s.costOfSales)) },
        ],
      };
    }
    if (ASK.expenses.test(norm)) {
      const range = period ?? monthOf(opts.day);
      const s = await incomeStatement(db, tenantId, { from: range.from, to: range.to });
      const rows = s.expenses.filter((r) => r.systemKey !== "cogs" && Number(r.amount) !== 0).sort((a, b) => Number(b.amount) - Number(a.amount));
      return { text: `المصاريف ${range.label} ${fmt(Number(s.totalExpenses) - Number(s.costOfSales))} ${unit}`, href: `/accounting/reports?from=${range.from}&to=${range.to}`, rows: rows.slice(0, 5).map((r) => ({ label: r.name, value: fmt(r.amount) })) };
    }
    if (ASK.lastInvoice.test(norm)) {
      const { rows } = await withTenant(db, tenantId, (tx) =>
        tx.query<AssistantInvoice>(`${INVOICE} WHERE i.kind = 'sale' AND ($1::uuid IS NULL OR i.party_id = $1) ORDER BY i.posted_at DESC LIMIT 1`, [about && person ? person.item.id : null]),
      );
      const last = rows[0];
      if (!last) return { text: about && person ? `لا فواتير لـ${person.item.name}` : "لا فواتير بعد", href: "/accounting/invoices" };
      result.invoices = [last];
      return { text: `آخر فاتورة ${last.number}${last.party ? ` لـ${last.party}` : ""} بتاريخ ${last.date} بمبلغ ${fmt(last.total)} ${unit}`, href: `/accounting/invoices/${last.id}` };
    }
    if (ASK.debtors.test(norm)) {
      const owing = parties.all.filter((x) => Number(x.balance) > 0).sort((a, b) => Number(b.balance) - Number(a.balance));
      if (!owing.length) return { text: "لا ديون على الزبائن", href: "/accounting/parties" };
      const total = owing.reduce((s, x) => s + Number(x.balance), 0);
      return { text: `لنا عند الناس ${fmt(total)} ${unit}، وأكثرهم ${owing[0]!.name} ${fmt(owing[0]!.balance)}`, href: "/accounting/parties", rows: owing.slice(0, 6).map((x) => ({ label: x.name, value: fmt(x.balance), href: `/accounting/parties/${x.id}` })) };
    }
    if (ASK.creditors.test(norm) && !personal) {
      const owed = parties.all.filter((x) => Number(x.balance) < 0).sort((a, b) => Number(a.balance) - Number(b.balance));
      if (!owed.length) return { text: "لا ديون علينا للموردين", href: "/accounting/parties" };
      const total = owed.reduce((s, x) => s - Number(x.balance), 0);
      return { text: `علينا للموردين ${fmt(total)} ${unit}، وأكثرهم ${owed[0]!.name} ${fmt(-Number(owed[0]!.balance))}`, href: "/accounting/parties", rows: owed.slice(0, 6).map((x) => ({ label: x.name, value: fmt(-Number(x.balance)), href: `/accounting/parties/${x.id}` })) };
    }
    if (ASK.cheques.test(norm)) {
      const s = await chequeSummary(db, tenantId, opts.day);
      return {
        text: s.overdue ? `شيكات تجاوزت استحقاقها: ${count(s.overdue, "cheque")}` : s.dueThisWeek ? `شيكات تستحق خلال أسبوع: ${count(s.dueThisWeek, "cheque")}` : "لا شيكات مستحقة هذا الأسبوع",
        href: "/accounting/cheques",
        rows: [
          { label: "في الحافظة", value: `${fmt(s.inPortfolio.amount)} (${s.inPortfolio.count})` },
          { label: "صادرة بانتظار الصرف", value: `${fmt(s.outIssued.amount)} (${s.outIssued.count})` },
        ],
      };
    }
    if (ASK.installments.test(norm)) {
      const due = await dueInstallments(db, tenantId, opts.day, 7);
      const late = due.filter((x) => x.state === "overdue");
      const list = late.length ? late : due;
      if (!list.length) return { text: "لا أقساط متأخرة ولا مستحقة هذا الأسبوع", href: "/accounting/installments" };
      const total = list.reduce((s, x) => s + Number(x.remaining), 0);
      return { text: `${late.length ? "أقساط متأخرة" : "أقساط تستحق هذا الأسبوع"}: ${count(list.length, "installment")} بمبلغ ${fmt(total)} ${unit}`, href: "/accounting/installments", rows: list.slice(0, 6).map((x) => ({ label: `${x.partyName} · ${x.dueDate}`, value: fmt(x.remaining), href: `/accounting/invoices/${x.invoiceId}` })) };
    }
    if (ASK.cash.test(norm) && !ASK.sales.test(norm)) {
      const boxes = (await listCashAccounts(db, tenantId)).filter((b) => b.isActive);
      const total = boxes.reduce((s, b) => s + Number(b.baseBalance), 0);
      return { text: `في الصناديق والبنوك ${fmt(total)} ${unit}`, href: "/accounting/treasury", rows: boxes.map((b) => ({ label: b.name, value: b.currency ? `${fmt(b.foreignBalance ?? 0)} ${currencyUnit(b.currency)}` : fmt(b.baseBalance) })) };
    }
    if (ASK.sales.test(norm) && !(item && ASK.price.test(norm))) {
      const { rows } = await withTenant(db, tenantId, (tx) =>
        tx.query<{ n: number; total: string; back: string }>(
          `SELECT count(*) FILTER (WHERE kind = 'sale')::int AS n, coalesce(sum(total) FILTER (WHERE kind = 'sale'), 0)::text AS total, coalesce(sum(total) FILTER (WHERE kind = 'sale_return'), 0)::text AS back
             FROM acc_invoices WHERE invoice_date BETWEEN $1::date AND $2::date`,
          [p.from, p.to],
        ),
      );
      const r = rows[0]!;
      return {
        text: r.n ? `مبيعات ${p.label} ${fmt(r.total)} ${unit} (${count(r.n, "invoice")})` : `لا مبيعات ${p.label}`,
        href: "/accounting/invoices?kind=sale",
        ...(Number(r.back) ? { rows: [{ label: "مرتجعات", value: fmt(r.back) }] } : {}),
      };
    }
    if (personal && about && (ASK.balance.test(norm) || ASK.creditors.test(norm) || person.score >= 0.85)) {
      // اسمان متقاربان («أبو أحمد للأدوات» و«أبو أحمد الحلبي»): نعرضهما ولا نختار
      const close = parties.who.filter((h) => person.score - h.score < 0.05);
      if (close.length > 1) return { text: `أكثر من اسم يطابق «${about}»: أيهم تقصد؟`, rows: close.map((h) => ({ label: h.item.name, value: fmt(Math.abs(Number(h.item.balance))), href: `/accounting/parties/${h.item.id}` })) };
      return { text: balanceText(person.item, unit), href: `/accounting/parties/${person.item.id}` };
    }
    return null;
  }

  async function stockAnswer(): Promise<AssistantAnswer | null> {
    if (ASK.lowList.test(norm) && !(item && items[0]!.score > 0.8)) {
      const all = await assistantItems(db, tenantId);
      const out = all.filter((i) => Number(i.onHand) <= 0);
      const low = all.filter((i) => i.low);
      const list = [...out, ...low];
      if (!list.length) return { text: "لا شيء ناقص: كل الأصناف فوق حدها", href: "/reports" };
      return {
        text: [out.length ? `نفد: ${count(out.length, "item")}` : "", low.length ? `قارب النفاد: ${count(low.length, "item")}` : ""].filter(Boolean).join("، و"),
        href: "/reports",
        rows: list.slice(0, 8).map((i) => ({ label: i.name, value: Number(i.onHand) <= 0 ? "نفد" : `${fmt(i.onHand)} ${i.unit}`, href: `/catalog/${i.templateId}` })),
      };
    }
    if (!item) return null;
    const href = `/catalog/${item.templateId}`;
    if (ASK.where.test(norm)) {
      if (!places.length) return { text: `${item.name}: لا رصيد منه في أي مكان`, href };
      return { text: `${item.name} في ${places[0]!.name}${places.length > 1 ? `، ومعه ${count(places.length - 1, "location")}` : ""}`, href, rows: places.map((x) => ({ label: `${x.name} (${x.path})`, value: `${fmt(x.qty)} ${item.unit}` })) };
    }
    if (ASK.price.test(norm) && !ASK.stock.test(norm)) return { text: `سعر ${item.name} ${fmt(item.price)} ${unit}${item.priceUsd ? `، أي ${fmt(item.priceUsd)} دولار` : ""}`, href };
    if (ASK.stock.test(norm)) {
      return { text: `المتوفر من ${item.name}: ${fmt(item.onHand)} ${item.unit}`, href, ...(places.length > 1 ? { rows: places.map((x) => ({ label: x.name, value: fmt(x.qty) })) } : {}) };
    }
    return null;
  }
}

const monthOf = (day: string): Period => ({ from: `${day.slice(0, 8)}01`, to: day, label: "هذا الشهر" });
