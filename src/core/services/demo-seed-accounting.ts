// بيانات «كايروس للمحاسبة» التجريبية: المحل والأصناف (من بيانات المستودع)، ثم حياة حسابات حقيقية لخمسة أشهر —
// زبائن وموردون، مبيعات نقدية وآجلة، مشتريات، سندات قبض، جدول أقساط، شيك في الحافظة، وصندوق دولار —
// فيرى صاحب المحل الأرباح والصندوق والتذكيرات من أول نقرة. كل شيء عبر الخدمات نفسها (قيود متوازنة).
import { withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import { listAccounts } from "./accounting/accounts";
import { registerCheque } from "./accounting/cheques";
import { postInvoice, postVoucher } from "./accounting/documents";
import { createInstallmentPlan } from "./accounting/installments";
import { createParty, getParty } from "./accounting/parties";
import { createCashAccount, postCashTransfer } from "./accounting/treasury";
import { setUsdRate } from "./usd-pricing";
import { seedDemoWarehouse, type DemoSeedResult } from "./demo-seed";

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** يوم 28 من شهر سابق (يوم موجود في كل شهر). */
const monthEnd = (back: number) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 28)).toISOString().slice(0, 10);
};

/**
 * stock: من أين تأتي البضاعة (الافتراضي مستودع عام، وقالب المهنة ببضاعته). scale: مضاعف الغلّة والمصاريف الشهرية، ليناسب
 * مستوى أسعار البضاعة. enough: أقل كمية في مكان واحد تكفي للفواتير التجريبية.
 */
export async function seedDemoAccounting(db: Database, tenantId: string, stock: typeof seedDemoWarehouse = seedDemoWarehouse, { scale = 1, enough = 12 } = {}): Promise<DemoSeedResult> {
  const base = await stock(db, tenantId);
  // كل خطوة اختيارية: إن تعذّر شيء (صلاحية أو مخزون) تبقى بقية البيانات صحيحة
  const safe = async <T>(fn: () => Promise<T>): Promise<T | null> => fn().catch(() => null);

  // لكل صنف: الموقع الذي فيه أكثر مخزونه (البيع يخرج منه)، بسعر بيع موجب وكمية تكفي
  const stocked = await withTenant(db, tenantId, async (tx) =>
    (
      await tx.query<{ variant_id: string; location_id: string; qty: string; price: string }>(
        // سعر البيع التجريبي فوق متوسط التكلفة بهامش واقعي (35%) حتى تظهر الأرباح
        `SELECT DISTINCT ON (s.variant_id) s.variant_id, s.location_id, s.quantity::text AS qty,
                greatest(coalesce(v.price, t.base_price), round(coalesce(c.value / nullif(c.quantity, 0), 0) * 1.35))::text AS price
           FROM stock_items s
           JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id AND NOT l.is_virtual AND NOT l.on_hold
           JOIN product_variants v ON v.tenant_id = s.tenant_id AND v.id = s.variant_id
           JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
           LEFT JOIN acc_item_costs c ON c.tenant_id = s.tenant_id AND c.variant_id = s.variant_id
          WHERE s.quantity >= $1::numeric AND s.serial_number IS NULL AND s.lot_code IS NULL AND NOT t.track_lot AND NOT t.track_serial
            AND coalesce(v.price, t.base_price) > 0
          ORDER BY s.variant_id, s.quantity DESC`,
        [enough],
      )
    ).rows,
  );
  const items = stocked.slice(0, 6).map((r) => ({ id: r.variant_id, locationId: r.location_id, price: r.price }));
  if (items.length === 0) return base;
  const cash = (await listAccounts(db, tenantId)).find((a) => a.systemKey === "cash")!.id;

  const customers = (
    await Promise.all(
      [
        ["C-100", "أبو أحمد للأدوات", "0933 100 200"],
        ["C-101", "محلات الياسمين", "0944 300 400"],
        ["C-102", "سوبر ماركت الشام", "0955 500 600"],
      ].map(([code, name, phone]) => safe(() => createParty(db, tenantId, { kind: "customer", code: code!, name: name!, phone, paymentTermsDays: 30 }))),
    )
  ).filter((p): p is NonNullable<typeof p> => p !== null);
  const supplier = await safe(() => createParty(db, tenantId, { kind: "supplier", code: "S-100", name: "معمل النور للزجاجيات", phone: "0966 700 800" }));

  const pick = (i: number) => items[i % items.length]!;
  const line = (i: number, qty: number) => ({ variantId: pick(i).id, quantity: qty, unitPrice: String(Math.round(Number(pick(i).price))) });
  // الفاتورة تخرج من موقع واحد: كل فاتورة تجريبية بأصناف موقع أول سطر فقط
  const sale = (date: string, lines: ReturnType<typeof line>[], partyId?: string) => {
    const loc = items.find((x) => x.id === lines[0]!.variantId)!.locationId;
    const same = lines.filter((l) => items.find((x) => x.id === l.variantId)!.locationId === loc);
    return safe(() =>
      postInvoice(db, tenantId, {
        kind: "sale", date, paymentMode: partyId ? "credit" : "cash", partyId, cashAccountId: partyId ? undefined : cash, locationId: loc, lines: same,
      }),
    );
  };

  // مبيعات خمسة أشهر (نقدي وآجل)
  for (let m = 4; m >= 0; m--) {
    const d = m * 30;
    await sale(day(-d - 3), [line(m, 2), line(m + 1, 1)]);
    await sale(day(-d - 1), [line(m + 2, 2)]);
    if (customers[m % customers.length]) await sale(day(-d - 2), [line(m + 3, 1), line(m, 1)], customers[m % customers.length]!.id);
  }

  // شراء آجل من المورد، ودفعة له
  if (supplier) {
    await safe(() =>
      postInvoice(db, tenantId, {
        kind: "purchase", date: day(-20), paymentMode: "credit", partyId: supplier.id, locationId: items[0]!.locationId,
        lines: [{ variantId: items[0]!.id, quantity: 10, unitPrice: String(Math.round(Number(items[0]!.price) * 0.6)) }],
      }),
    );
  }

  // فاتورة آجلة مقسّطة لعميل، بدفعة أولى
  const big = customers[0] ? await sale(day(-45), [line(0, 2), line(1, 2), line(2, 1)], customers[0].id) : null;
  if (big && customers[0]) {
    const first = Math.round(Number(big.total) * 0.25);
    await safe(() => postVoucher(db, tenantId, { kind: "receipt", partyId: customers[0]!.id, cashAccountId: cash, amount: String(first), date: day(-45), allocations: [{ invoiceId: big.id }] }));
    await safe(() => createInstallmentPlan(db, tenantId, { invoiceId: big.id, count: 4, firstDue: day(-15), frequency: "month" }, day(0)));
  }

  // سند قبض من عميل، وشيك مؤجل في الحافظة يستحق قريباً
  // المبالغ نسبة من دين العميل الفعلي، فلا ينقلب رصيده دائناً
  if (customers[1]) {
    const owed = Number((await getParty(db, tenantId, customers[1].id))?.balance ?? 0);
    if (owed > 10) {
      await safe(() => postVoucher(db, tenantId, { kind: "receipt", partyId: customers[1]!.id, cashAccountId: cash, amount: String(Math.round(owed * 0.3)), date: day(-10) }));
      await safe(() => registerCheque(db, tenantId, { direction: "in", chequeNumber: "784512", bankName: "التجاري السوري", partyId: customers[1]!.id, amount: String(Math.round(owed * 0.5)), issueDate: day(-5), dueDate: day(4) }));
    }
  }

  // غلّة نقدية ومصاريف تشغيل لكل شهر، كما يسجّلها محل حقيقي بسند واحد. وتغطي غلّة هذا الشهر تكلفة
  // حركات المستودع التجريبية (تُحمَّل بلا فواتير)، فيرى الزائر سنة منطقية: مبيعات فوق التكلفة وربح معقول.
  const accounts = await listAccounts(db, tenantId);
  const sales = accounts.find((a) => a.systemKey === "sales");
  const running = accounts.find((a) => a.systemKey === "general_expense");
  for (const [back, takings, costs] of [[4, 2900, 1700], [3, 3400, 1780], [2, 3100, 1740], [1, 4200, 1860], [0, 5600, 940]] as const) {
    const date = back ? monthEnd(back) : day(0);
    if (sales) await safe(() => postVoucher(db, tenantId, { kind: "receipt", counterAccountId: sales.id, cashAccountId: cash, amount: String(takings * scale), date, memo: "غلّة البيع النقدي" }));
    if (running) await safe(() => postVoucher(db, tenantId, { kind: "payment", counterAccountId: running.id, cashAccountId: cash, amount: String(costs * scale), date, memo: "إيجار وكهرباء وأجور" }));
  }

  // سعر صرف جاهز في خانة التسعير (نفس سعر شراء الدولار أدناه)
  await safe(() => setUsdRate(db, tenantId, { rate: 140, roundTo: 1 }));

  // صندوق دولار (للمالك): شراء دولارات من الصندوق
  const usd = await safe(() => createCashAccount(db, tenantId, { name: "صندوق الدولار", kind: "cash", currency: "USD" }));
  const cashNow = Number((await listAccounts(db, tenantId)).find((a) => a.id === cash)?.balance ?? 0);
  const dollars = Math.floor((cashNow * 0.3) / 140);
  if (usd && dollars >= 1) {
    await safe(() => postCashTransfer(db, tenantId, { fromAccountId: cash, toAccountId: usd.id, fromAmount: String(dollars * 140), toAmount: String(dollars), date: day(-7), memo: "شراء دولار" }));
  }

  return base;
}
