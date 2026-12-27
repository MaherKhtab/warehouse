// القوائم والتقارير المجمّعة (المرحلة 4): قائمة الدخل، الميزانية، حركة الصندوق، ربحية الأصناف،
// قيمة المخزون لكل فرع، والأصناف بلا تكلفة. قراءة فقط تحت RLS؛ المبالغ نصوص numeric وتجميعها بـ bigint.
import { DomainError } from "../../db/errors";
import { withTenant } from "../../db/tenant-context";
import type { Database } from "../../db/types";
import { formatMoney, parseMoney, sumMoney } from "../../accounting/money";
import type { AccountType } from "../../accounting/types";
import { assertIsoDate } from "./shared";

export interface StatementRow {
  accountId: string;
  code: string;
  name: string;
  systemKey: string | null;
  /** بالإشارة الطبيعية للقسم: موجب = إيراد/مصروف/أصل/التزام طبيعي؛ الحسابات المقابلة (كالمردودات) تظهر سالبة. */
  amount: string;
}

function range(from?: string, to?: string): { from: string | null; to: string | null } {
  const f = from ? assertIsoDate(from, "تاريخ البداية") : null;
  const t = to ? assertIsoDate(to, "تاريخ النهاية") : null;
  if (f && t && f > t) throw new DomainError("VALIDATION", "تاريخ البداية بعد تاريخ النهاية");
  return { from: f, to: t };
}

const sum = (rows: readonly StatementRow[]) => sumMoney(rows.map((r) => parseMoney(r.amount)));

const strip = (r: StatementRow & { type: AccountType }): StatementRow => ({
  accountId: r.accountId,
  code: r.code,
  name: r.name,
  systemKey: r.systemKey,
  amount: r.amount,
});

/** أرصدة الحسابات الفرعية من نوع معيّن خلال فترة، بإشارة النوع (أصل/مصروف: مدين − دائن؛ غيرها: دائن − مدين). */
async function balancesByType(
  db: Database,
  tenantId: string,
  types: readonly AccountType[],
  from: string | null,
  to: string | null,
  /** قائمة الدخل تستبعد قيود الإقفال السنوي (وعكسها) فتبقى أرباح السنة ظاهرة بعد إقفالها. */
  excludeClosing = false,
): Promise<(StatementRow & { type: AccountType })[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; code: string; name: string; system_key: string | null; account_type: AccountType; amount: string }>(
      `SELECT a.id, a.code, a.name, a.system_key, a.account_type,
              (CASE WHEN a.account_type IN ('asset', 'expense') THEN 1 ELSE -1 END * sum(l.debit - l.credit))::text AS amount
         FROM acc_journal_lines l
         JOIN acc_journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
         JOIN acc_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id
        WHERE a.account_type = ANY ($1::text[])
          AND ($2::date IS NULL OR e.entry_date >= $2::date) AND ($3::date IS NULL OR e.entry_date <= $3::date)
          AND NOT ($4 AND (e.source_type = 'closing' OR (e.source_type = 'reversal' AND EXISTS (
                SELECT 1 FROM acc_journal_entries c WHERE c.tenant_id = e.tenant_id AND c.id = e.reverses_entry_id AND c.source_type = 'closing'))))
        GROUP BY a.tenant_id, a.id
       HAVING sum(l.debit - l.credit) <> 0
        ORDER BY a.path`,
      [types, from, to, excludeClosing],
    );
    return rows.map((r) => ({
      accountId: r.id, code: r.code, name: r.name, systemKey: r.system_key, type: r.account_type,
      amount: formatMoney(parseMoney(r.amount)),
    }));
  });
}

export interface IncomeStatement {
  from: string | null;
  to: string | null;
  income: StatementRow[];
  expenses: StatementRow[];
  /** صافي المبيعات = المبيعات − المردودات − الخصم المسموح به. */
  netSales: string;
  costOfSales: string;
  grossProfit: string;
  totalIncome: string;
  totalExpenses: string;
  netProfit: string;
}

const SALES_KEYS = new Set(["sales", "sales_returns", "sales_discount"]);

export async function incomeStatement(db: Database, tenantId: string, opts: { from?: string; to?: string } = {}): Promise<IncomeStatement> {
  const { from, to } = range(opts.from, opts.to);
  const rows = await balancesByType(db, tenantId, ["income", "expense"], from, to, true);
  const income = rows.filter((r) => r.type === "income").map(strip);
  const expenses = rows.filter((r) => r.type === "expense").map(strip);
  const netSales = sum(income.filter((r) => r.systemKey && SALES_KEYS.has(r.systemKey)));
  const cogs = sum(expenses.filter((r) => r.systemKey === "cogs"));
  const totalIncome = sum(income);
  const totalExpenses = sum(expenses);
  return {
    from,
    to,
    income,
    expenses,
    netSales: formatMoney(netSales),
    costOfSales: formatMoney(cogs),
    grossProfit: formatMoney(netSales - cogs),
    totalIncome: formatMoney(totalIncome),
    totalExpenses: formatMoney(totalExpenses),
    netProfit: formatMoney(totalIncome - totalExpenses),
  };
}

export interface BalanceSheet {
  asOf: string;
  assets: StatementRow[];
  liabilities: StatementRow[];
  equity: StatementRow[];
  /** أرباح الفترة غير المقفلة (الإيرادات − المصروفات حتى التاريخ) — جزء من حقوق الملكية. */
  currentEarnings: string;
  totalAssets: string;
  totalLiabilitiesAndEquity: string;
  balanced: boolean;
}

export async function balanceSheet(db: Database, tenantId: string, asOf: string): Promise<BalanceSheet> {
  assertIsoDate(asOf);
  const rows = await balancesByType(db, tenantId, ["asset", "liability", "equity", "income", "expense"], null, asOf);
  const pick = (t: AccountType) => rows.filter((r) => r.type === t).map(strip);
  const assets = pick("asset");
  const liabilities = pick("liability");
  const equity = pick("equity");
  const earnings = sum(pick("income")) - sum(pick("expense"));
  const totalAssets = sum(assets);
  const totalLe = sum(liabilities) + sum(equity) + earnings;
  return {
    asOf,
    assets,
    liabilities,
    equity,
    currentEarnings: formatMoney(earnings),
    totalAssets: formatMoney(totalAssets),
    totalLiabilitiesAndEquity: formatMoney(totalLe),
    balanced: totalAssets === totalLe,
  };
}

export interface CashAccountMovement {
  accountId: string;
  code: string;
  name: string;
  kind: "cash" | "bank";
  opening: string;
  received: string;
  paid: string;
  closing: string;
}

/** حركة الصناديق والبنوك: افتتاحي، مقبوضات، مدفوعات، ختامي لكل حساب نقدي. */
export async function cashMovement(db: Database, tenantId: string, opts: { from?: string; to?: string } = {}): Promise<CashAccountMovement[]> {
  const { from, to } = range(opts.from, opts.to);
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; code: string; name: string; cash_kind: "cash" | "bank"; opening: string; received: string; paid: string }>(
      `SELECT a.id, a.code, a.name, a.cash_kind,
              coalesce(sum(l.debit - l.credit) FILTER (WHERE $1::date IS NOT NULL AND e.entry_date < $1::date), 0)::text AS opening,
              coalesce(sum(l.debit)  FILTER (WHERE ($1::date IS NULL OR e.entry_date >= $1::date) AND ($2::date IS NULL OR e.entry_date <= $2::date)), 0)::text AS received,
              coalesce(sum(l.credit) FILTER (WHERE ($1::date IS NULL OR e.entry_date >= $1::date) AND ($2::date IS NULL OR e.entry_date <= $2::date)), 0)::text AS paid
         FROM acc_accounts a
         LEFT JOIN acc_journal_lines l ON l.tenant_id = a.tenant_id AND l.account_id = a.id
         LEFT JOIN acc_journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
        WHERE a.cash_kind IS NOT NULL
        GROUP BY a.tenant_id, a.id
        ORDER BY a.path`,
      [from, to],
    );
    return rows.map((r) => {
      const opening = parseMoney(r.opening);
      const received = parseMoney(r.received);
      const paid = parseMoney(r.paid);
      return {
        accountId: r.id, code: r.code, name: r.name, kind: r.cash_kind,
        opening: formatMoney(opening), received: formatMoney(received), paid: formatMoney(paid),
        closing: formatMoney(opening + received - paid),
      };
    });
  });
}

export interface ItemProfit {
  variantId: string;
  sku: string;
  name: string;
  quantity: string;
  netSales: string;
  costOfSales: string;
  grossProfit: string;
  /** نسبة الربح من صافي المبيعات (null بلا مبيعات). */
  marginPercent: string | null;
}

/** ربحية الأصناف من الفواتير: صافي المبيعات (بعد المرتجعات) مقابل تكلفتها الفعلية من محرك التقييم. */
export async function itemProfitability(db: Database, tenantId: string, opts: { from?: string; to?: string } = {}): Promise<ItemProfit[]> {
  const { from, to } = range(opts.from, opts.to);
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ variant_id: string; sku: string; name: string; qty: string; sales: string; cost: string }>(
      `SELECT l.variant_id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name,
              sum(CASE WHEN i.kind = 'sale' THEN l.quantity ELSE -l.quantity END)::text AS qty,
              sum(CASE WHEN i.kind = 'sale' THEN l.net_amount ELSE -l.net_amount END)::text AS sales,
              sum(CASE WHEN i.kind = 'sale' THEN coalesce(s.amount, 0) ELSE -coalesce(s.amount, 0) END)::text AS cost
         FROM acc_invoice_lines l
         JOIN acc_invoices i ON i.tenant_id = l.tenant_id AND i.id = l.invoice_id
         JOIN product_variants v ON v.tenant_id = l.tenant_id AND v.id = l.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
         LEFT JOIN stock_movements m ON m.tenant_id = l.tenant_id AND m.idempotency_key = 'acc-inv:' || l.id
         LEFT JOIN acc_stock_valuations s ON s.tenant_id = m.tenant_id AND s.movement_id = m.id
        WHERE i.kind IN ('sale', 'sale_return')
          AND ($1::date IS NULL OR i.invoice_date >= $1::date) AND ($2::date IS NULL OR i.invoice_date <= $2::date)
        GROUP BY l.variant_id, v.sku, t.name, v.name
        ORDER BY sum(CASE WHEN i.kind = 'sale' THEN l.net_amount ELSE -l.net_amount END) DESC`,
      [from, to],
    );
    return rows.map((r) => {
      const sales = parseMoney(r.sales);
      const cost = parseMoney(r.cost);
      const profit = sales - cost;
      const zero = parseMoney(0);
      // النسبة المئوية بمقياس 4: (الربح ÷ المبيعات) × 100 × 10^4، ثم تُعرض بخانتين
      const margin = sales === zero ? null : formatMoney((profit * BigInt(1_000_000)) / sales, 2);
      return {
        variantId: r.variant_id, sku: r.sku, name: r.name, quantity: formatMoney(parseMoney(r.qty)),
        netSales: formatMoney(sales), costOfSales: formatMoney(cost), grossProfit: formatMoney(profit),
        marginPercent: margin,
      };
    });
  });
}

export interface BranchInventory {
  /** الموقع الجذري للفرع (null = بلا فرع: بضاعة في الطريق أو تسويات عامة). */
  branchId: string | null;
  branchName: string | null;
  value: string;
}

/** قيمة المخزون لكل فرع من بُعد الفرع في أسطر حسابات المخزون. */
export async function inventoryByBranch(db: Database, tenantId: string, asOf?: string): Promise<BranchInventory[]> {
  const to = asOf ? assertIsoDate(asOf) : null;
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ branch_id: string | null; name: string | null; value: string }>(
      `SELECT l.location_id AS branch_id, sl.name, sum(l.debit - l.credit)::text AS value
         FROM acc_journal_lines l
         JOIN acc_journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
         JOIN acc_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id
         LEFT JOIN stock_locations sl ON sl.tenant_id = l.tenant_id AND sl.id = l.location_id
        WHERE (a.system_key IN ('inventory', 'inventory_transit')
               OR a.id IN (SELECT m.account_id FROM acc_location_accounts m
                             JOIN stock_locations ml ON ml.tenant_id = m.tenant_id AND ml.id = m.location_id WHERE NOT ml.is_virtual))
          AND ($1::date IS NULL OR e.entry_date <= $1::date)
        GROUP BY l.location_id, sl.name
       HAVING sum(l.debit - l.credit) <> 0
        ORDER BY sl.name NULLS LAST`,
      [to],
    );
    return rows.map((r) => ({ branchId: r.branch_id, branchName: r.name, value: formatMoney(parseMoney(r.value)) }));
  });
}

export interface UncostedItem {
  variantId: string;
  sku: string;
  name: string;
  quantity: string;
}

/** أصناف في المخزون بلا قيمة (لا تكلفة في الحركة ولا في الكتالوج) — تُصحَّح بإدخال تكلفتها. */
export async function uncostedItems(db: Database, tenantId: string): Promise<UncostedItem[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ variant_id: string; sku: string; name: string; quantity: string }>(
      `SELECT c.variant_id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, c.quantity::text AS quantity
         FROM acc_item_costs c JOIN product_variants v ON v.tenant_id = c.tenant_id AND v.id = c.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
        WHERE c.quantity > 0 AND c.value <= 0
        ORDER BY v.sku`,
    );
    return rows.map((r) => ({ variantId: r.variant_id, sku: r.sku, name: r.name, quantity: r.quantity }));
  });
}

export interface MonthPerformance {
  /** YYYY-MM */
  month: string;
  /** صافي المبيعات (المبيعات − المردودات − الخصم المسموح به). */
  sales: string;
  /** كل الإيرادات. */
  income: string;
  /** كل المصروفات (ومنها تكلفة البضاعة). */
  expenses: string;
  profit: string;
}

/** أداء آخر N شهراً (للوحة والمجسّم ثلاثي الأبعاد): الأشهر الفارغة تظهر أصفاراً. يستبعد قيود الإقفال السنوي. */
export async function monthlyPerformance(db: Database, tenantId: string, months = 12, until?: string): Promise<MonthPerformance[]> {
  const n = Math.min(Math.max(Math.trunc(months), 1), 36);
  const end = until ? assertIsoDate(until) : new Date().toISOString().slice(0, 10);
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ month: string; sales: string; income: string; expenses: string }>(
      `WITH m AS (
         SELECT generate_series(date_trunc('month', $1::date) - make_interval(months => $2 - 1), date_trunc('month', $1::date), interval '1 month')::date AS start
       ),
       v AS (
         SELECT e.period_start AS start,
                coalesce(sum(l.credit - l.debit) FILTER (WHERE a.system_key IN ('sales', 'sales_returns', 'sales_discount')), 0) AS sales,
                coalesce(sum(l.credit - l.debit) FILTER (WHERE a.account_type = 'income'), 0) AS income,
                coalesce(sum(l.debit - l.credit) FILTER (WHERE a.account_type = 'expense'), 0) AS expenses
           FROM acc_journal_lines l
           JOIN acc_journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
           JOIN acc_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id
          WHERE a.account_type IN ('income', 'expense')
            AND e.period_start >= (SELECT min(start) FROM m) AND e.entry_date <= $1::date
            AND e.source_type <> 'closing'
            AND NOT (e.source_type = 'reversal' AND EXISTS (SELECT 1 FROM acc_journal_entries c WHERE c.tenant_id = e.tenant_id AND c.id = e.reverses_entry_id AND c.source_type = 'closing'))
          GROUP BY e.period_start
       )
       SELECT to_char(m.start, 'YYYY-MM') AS month, coalesce(v.sales, 0)::text AS sales, coalesce(v.income, 0)::text AS income,
              coalesce(v.expenses, 0)::text AS expenses
         FROM m LEFT JOIN v ON v.start = m.start ORDER BY m.start`,
      [end, n],
    );
    return rows.map((r) => {
      const income = parseMoney(r.income);
      const expenses = parseMoney(r.expenses);
      return {
        month: r.month,
        sales: formatMoney(parseMoney(r.sales)),
        income: formatMoney(income),
        expenses: formatMoney(expenses),
        profit: formatMoney(income - expenses),
      };
    });
  });
}
