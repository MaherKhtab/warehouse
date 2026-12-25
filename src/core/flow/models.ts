// نماذج «التدفّق الحيّ» لكل موقع — دوال نقية من أرقام الدفتر نفسها (لا رقم مختلق).
import type { DockData } from "../dashboard/dock-layout";
import type { FlowLane, FlowModel } from "./geometry";

/** المسارات الفارغة تختفي، ويبقى المسار الأول دائماً ليُفهم الرسم في متجر جديد. */
const alive = (lanes: FlowLane[]) => lanes.filter((l, i) => i === 0 || l.value > 0);

/** البضاعة: كم حركة دخلت ومن أين، وكم خرجت وإلى أين، والأرصدة في الوسط. */
export function stockFlow(d: DockData, home: boolean, links = true): FlowModel {
  const lane = (k: string) => d.lanes.find((l) => l.kind === k) ?? { inbound: 0, outbound: 0 };
  const to = (href: string) => (links ? href : undefined);
  return {
    inputs: alive([
      { label: "الموردون", value: lane("supplier").inbound, href: to("/stock?kind=receipt#movement-form") },
      { label: "مرتجعات", value: lane("customer").inbound, href: to("/reports") },
      { label: home ? "أطقم" : "تجميع", value: lane("production").inbound, href: to("/reports") },
      { label: "زيادة جرد", value: lane("adjustment").inbound, href: to("/reports") },
    ]),
    outputs: alive([
      { label: home ? "الزبائن" : "العملاء", value: lane("customer").outbound, href: to("/stock?kind=issue#movement-form") },
      { label: "إلى المورد", value: lane("supplier").outbound, href: to("/reports") },
      { label: home ? "للأطقم" : "للتجميع", value: lane("production").outbound, href: to("/reports") },
      { label: "نقص جرد", value: lane("adjustment").outbound, href: to("/reports") },
    ]),
    center: { value: d.itemsOnHand.toLocaleString("en-US"), label: home ? "صنفاً في متجرك" : "صنفاً بالرصيد" },
    bars: d.racks.filter((r) => r.items > 0).slice(0, 12).map((r) => r.items),
  };
}

/** يعزل «1,623 SYP» داخل جملة عربية كي لا يختلط ترتيبها. */
export const isolate = (s: string) => `\u2066${s}\u2069`;

/** سطر تحت الرسم: الفترة والنقل الداخلي وحال الدفتر. */
export function stockStamp(d: DockData): string {
  const book = d.discrepancies ? `${d.discrepancies} فروق تحتاج مراجعة` : "الدفتر متوازن";
  return `عدد الحركات خلال ${d.days} يوماً · نقل داخلي ${d.internalTransfers} · ${book}`;
}

export interface MoneyInput {
  currency: string;
  decimals: number;
  cash: number;
  netSales: number;
  receivable: number;
  chequesIn: number;
  costOfSales: number;
  expenses: number;
  payable: number;
  /** مبيعات الأشهر، الأقدم أولاً. */
  months: readonly number[];
}

export function moneyFlow(i: MoneyInput): FlowModel {
  const fmt = (n: number) =>
    new Intl.NumberFormat("en-US", { maximumFractionDigits: Math.abs(n) >= 10_000_000 ? 1 : i.decimals, notation: Math.abs(n) >= 10_000_000 ? "compact" : "standard" }).format(n);
  const l = (label: string, n: number, href: string): FlowLane => ({ label, value: Math.max(n, 0), text: fmt(n), href });
  return {
    inputs: alive([
      l("مبيعات الشهر", i.netSales, "/accounting/invoices"),
      l("لنا على الزبائن", i.receivable, "/accounting/parties"),
      l("شيكات لنا", i.chequesIn, "/accounting/cheques"),
    ]),
    outputs: alive([
      l("مصاريف الشهر", i.expenses, "/accounting/vouchers"),
      l("تكلفة المبيع", i.costOfSales, "/accounting/reports"),
      l("علينا للموردين", i.payable, "/accounting/parties"),
    ]),
    center: { value: fmt(i.cash), label: `${i.currency} في الصناديق` },
    bars: i.months.map((m) => Math.max(m, 0)),
  };
}
