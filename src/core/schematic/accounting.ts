// طبقات مخطط المال في لوحة الحسابات — دالة نقية من الأرصدة نفسها.
import type { SchematicLayer } from "@/components/schematic/Exploded";
import { logHeight } from "./iso";

export interface MoneyInput {
  currency: string;
  decimals: number;
  boxes: readonly { name: string; currency: string | null; isActive: boolean; foreignBalance: string | null; baseBalance: string }[];
  cash: number;
  receivable: number;
  payable: number;
  netProfit: number;
  netSales: number;
  expenses: number;
}

export function moneyLayers(i: MoneyInput): SchematicLayer[] {
  const fmt = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: i.decimals, notation: Math.abs(n) >= 10_000_000 ? "compact" : "standard" }).format(n);
  const boxes = i.boxes.filter((b) => b.isActive).slice(0, 4);
  const maxBox = Math.max(...boxes.map((b) => Math.abs(Number(b.baseBalance))), 1);
  const foreign = boxes.filter((b) => b.currency && Number(b.foreignBalance) !== 0);
  const maxDebt = Math.max(Math.abs(i.receivable), Math.abs(i.payable), 1);
  const maxMonth = Math.max(i.netSales, i.expenses, 1);
  return [
    {
      id: "cash",
      title: "الصناديق والبنوك",
      figure: fmt(i.cash),
      note: foreign.length ? foreign.map((b) => `${fmt(Number(b.foreignBalance))} ${b.currency}`).join(" · ") : i.currency,
      href: "/accounting/treasury",
      shapes: boxes.length
        ? boxes.map((b) => ({ kind: "coins", count: Math.max(1, Math.round((Math.abs(Number(b.baseBalance)) / maxBox) * 8)), tag: b.name }))
        : [{ kind: "box", h: 0 }],
    },
    {
      id: "debts",
      title: "الذمم",
      figure: fmt(i.receivable),
      note: `لنا على الزبائن · علينا للموردين ${fmt(i.payable)}`,
      href: "/accounting/parties",
      shapes: [
        { kind: "box", h: logHeight(Math.abs(i.receivable), maxDebt, 52), tag: "لنا", accent: true },
        { kind: "box", h: logHeight(Math.abs(i.payable), maxDebt, 52), tag: "علينا" },
      ],
    },
    {
      id: "month",
      title: "دفتر الشهر",
      figure: fmt(i.netProfit),
      note: `${i.netProfit < 0 ? "خسارة" : "ربح"} هذا الشهر · مبيعات ${fmt(i.netSales)}`,
      href: "/accounting/reports",
      shapes: [
        { kind: "line", weight: i.netSales / maxMonth, accent: true },
        { kind: "line", weight: i.expenses / maxMonth },
        { kind: "line", weight: Math.abs(i.netProfit) / maxMonth, accent: i.netProfit >= 0 },
      ],
    },
  ];
}
