// تقييم المخزون: التكلفة المتوسطة لكل صنف، وأثر كل حركة، ومطابقة قيمة المخزون مع حسابات الدفتر.
// الكتابة كلها في قاعدة البيانات (مشغّل stock_movements_valuation)؛ هنا قراءة فقط تحت RLS.
import { assertUuid, withTenant } from "../../db/tenant-context";
import type { Database } from "../../db/types";
import { formatMoney, parseMoney } from "../../accounting/money";

export interface ItemCost {
  variantId: string;
  sku: string;
  quantity: string;
  value: string;
  /** القيمة ÷ الكمية (null حين لا كمية). */
  averageCost: string | null;
}

export async function listItemCosts(db: Database, tenantId: string): Promise<ItemCost[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ variant_id: string; sku: string; quantity: string; value: string; avg: string | null }>(
      `SELECT c.variant_id, v.sku, c.quantity::text AS quantity, c.value::text AS value,
              CASE WHEN c.quantity > 0 THEN round(c.value / c.quantity, 4)::text END AS avg
         FROM acc_item_costs c
         JOIN product_variants v ON v.tenant_id = c.tenant_id AND v.id = c.variant_id
        ORDER BY v.sku`,
    );
    return rows.map((r) => ({ variantId: r.variant_id, sku: r.sku, quantity: r.quantity, value: r.value, averageCost: r.avg }));
  });
}

export async function getItemCost(db: Database, tenantId: string, variantId: string): Promise<ItemCost | null> {
  assertUuid(variantId, "variantId");
  return (await listItemCosts(db, tenantId)).find((c) => c.variantId === variantId) ?? null;
}

export interface MovementValuation {
  movementId: string | null;
  variantId: string;
  quantityDelta: string;
  valueDelta: string;
  amount: string;
  unitCost: string | null;
  costSource: "movement" | "catalog" | "average" | "kit" | "reversal" | "opening" | "none";
  entryId: string | null;
}

/** أثر حركة واحدة على التكلفة وقيدها (null = لم تُقيَّم، كبضاعة عملاء 3PL). */
export async function getMovementValuation(db: Database, tenantId: string, movementId: string): Promise<MovementValuation | null> {
  assertUuid(movementId, "movementId");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      movement_id: string | null; variant_id: string; quantity_delta: string; value_delta: string; amount: string;
      unit_cost: string | null; cost_source: MovementValuation["costSource"]; entry_id: string | null;
    }>(
      `SELECT movement_id, variant_id, quantity_delta::text AS quantity_delta, value_delta::text AS value_delta,
              amount::text AS amount, unit_cost::text AS unit_cost, cost_source, entry_id
         FROM acc_stock_valuations WHERE movement_id = $1`,
      [movementId],
    );
    const r = rows[0];
    return r
      ? { movementId: r.movement_id, variantId: r.variant_id, quantityDelta: r.quantity_delta, valueDelta: r.value_delta,
          amount: r.amount, unitCost: r.unit_cost, costSource: r.cost_source, entryId: r.entry_id }
      : null;
  });
}

export interface InventoryReconciliation {
  /** مجموع قيم الأصناف (acc_item_costs). */
  itemsValue: string;
  /** رصيد حسابات المخزون في الدفتر (المخزون، بضاعة في الطريق، وأي حساب مربوط بموقع فعلي). */
  ledgerValue: string;
  /** أصناف تختلف قيمتها عن مجموع آثار حركاتها. */
  itemDiscrepancies: number;
  ok: boolean;
}

/** يجب أن تتطابق قيمة المخزون مع الدفتر دائماً: كل قيمة تدخل أو تخرج تمر بقيد. */
export async function reconcileInventory(db: Database, tenantId: string): Promise<InventoryReconciliation> {
  return withTenant(db, tenantId, async (tx) => {
    const items = await tx.query<{ v: string }>("SELECT coalesce(sum(value), 0)::text AS v FROM acc_item_costs");
    const ledger = await tx.query<{ v: string }>(
      `SELECT coalesce(sum(b.debit_total - b.credit_total), 0)::text AS v
         FROM acc_account_balances b
        WHERE b.account_id IN (
          SELECT id FROM acc_accounts WHERE system_key IN ('inventory', 'inventory_transit')
          UNION
          SELECT m.account_id FROM acc_location_accounts m
            JOIN stock_locations l ON l.tenant_id = m.tenant_id AND l.id = m.location_id
           WHERE NOT l.is_virtual)`,
    );
    const drift = await tx.query<{ n: number }>(
      `WITH s AS (
         SELECT variant_id, sum(quantity_delta) AS q, sum(value_delta) AS v FROM acc_stock_valuations GROUP BY variant_id
       )
       SELECT count(*)::int AS n FROM acc_item_costs c
         LEFT JOIN s ON s.variant_id = c.variant_id
        WHERE c.quantity <> coalesce(s.q, 0) OR c.value <> coalesce(s.v, 0)`,
    );
    const itemsValue = formatMoney(parseMoney(items.rows[0]?.v ?? "0"));
    const ledgerValue = formatMoney(parseMoney(ledger.rows[0]?.v ?? "0"));
    const itemDiscrepancies = Number(drift.rows[0]?.n ?? 0);
    return { itemsValue, ledgerValue, itemDiscrepancies, ok: itemsValue === ledgerValue && itemDiscrepancies === 0 };
  });
}
