// طبقات مخطط لوحة التحكم (المستودع ومنزلي) من بيانات الدفتر نفسه — دالة نقية.
import type { SchematicLayer } from "@/components/schematic/Exploded";
import type { DockData } from "../dashboard/dock-layout";
import { logHeight } from "./iso";

export function stockLayers(d: DockData, lowStock: number, place: string): SchematicLayer[] {
  const racks = d.racks.slice(0, 12);
  const maxItems = Math.max(...racks.map((r) => r.items), 1);
  const lane = (k: string) => d.lanes.find((l) => l.kind === k);
  const flows = [
    { tag: "وارد", n: lane("supplier")?.inbound ?? 0 },
    { tag: "صادر", n: lane("customer")?.outbound ?? 0 },
    { tag: "نقل", n: d.internalTransfers },
    { tag: "تسوية", n: (lane("adjustment")?.inbound ?? 0) + (lane("adjustment")?.outbound ?? 0) },
  ];
  const maxFlow = Math.max(...flows.map((f) => f.n), 1);
  return [
    {
      id: "goods",
      title: `مواقع ${place}`,
      figure: String(d.itemsOnHand),
      note: lowStock ? `صنفاً برصيد · ${lowStock} تحت حد الطلب` : "صنفاً برصيد · كل الأرصدة فوق حدها",
      href: "/stock",
      shapes: racks.length
        ? racks.map((r) => ({ kind: "box", h: logHeight(r.items, maxItems, 56), tag: r.code, accent: r.items === maxItems && r.items > 0 }))
        : [{ kind: "box", h: 0 }],
    },
    {
      id: "flow",
      title: "الحركة",
      figure: String(d.totalMovements),
      note: `خلال ${d.days} يوماً: ${flows.map((f) => `${f.tag} ${f.n}`).join(" · ")}`,
      href: "/reports",
      shapes: flows.map((f) => ({ kind: "box", h: logHeight(f.n, maxFlow, 56), tag: f.tag })),
    },
    {
      id: "ledger",
      title: "الدفتر",
      figure: d.discrepancies ? String(d.discrepancies) : "متوازن",
      note: d.discrepancies ? "فروق تحتاج مراجعة" : "لا فرق بين الأرصدة والدفتر",
      href: "/stock",
      shapes: flows.map((f) => ({ kind: "line", weight: f.n / maxFlow, accent: true })),
    },
  ];
}
