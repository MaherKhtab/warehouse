// لقطة "رصيف المستودع" للمستودع التجريبي، لعرضها في الصفحة العامة لزائر بلا حساب.
// ليست أرقاماً مختلقة: هي ناتج getDockData على مستودع أُنشئ بـ seedDemoWarehouse حرفياً،
// والاختبار test/demo-dock.test.ts يفشل إن تغيرت البيانات التجريبية دون تحديث هذه اللقطة.
import type { DockData } from "./dock-layout";

export const DEMO_DOCK: DockData = {
  days: 30,
  lanes: [
    { kind: "adjustment", inbound: 0, outbound: 1 },
    { kind: "customer", inbound: 0, outbound: 15 },
    { kind: "production", inbound: 1, outbound: 2 },
    { kind: "supplier", inbound: 19, outbound: 0 },
  ],
  racks: [
    { code: "RCV", path: "MAIN/RCV", items: 13 },
    { code: "A2", path: "MAIN/A/A2", items: 8 },
    { code: "A1", path: "MAIN/A/A1", items: 6 },
    { code: "A1-01", path: "MAIN/A/A1/A1-01", items: 2 },
    { code: "Z1", path: "MAIN/Z/Z1", items: 1 },
    { code: "BR", path: "BR", items: 0 },
    { code: "B1", path: "BR/B1", items: 0 },
    { code: "MAIN", path: "MAIN", items: 0 },
  ],
  racksTotal: 14,
  internalTransfers: 16,
  totalMovements: 55,
  discrepancies: 0,
  itemsOnHand: 16,
};

/** لقطة متجر «منزلي» التجريبي (seedDemoHomeware) — يحرسها test/demo-dock-homeware.test.ts. */
export const DEMO_DOCK_HOMEWARE: DockData = {
  days: 30,
  lanes: [
    { kind: "adjustment", inbound: 0, outbound: 1 },
    { kind: "customer", inbound: 0, outbound: 17 },
    { kind: "production", inbound: 4, outbound: 4 },
    { kind: "supplier", inbound: 32, outbound: 0 },
  ],
  racks: [
    { code: "ST1", path: "MAIN/STORE/ST1", items: 9 },
    { code: "APPL", path: "MAIN/SHOW/APPL", items: 7 },
    { code: "DISH", path: "MAIN/SHOW/DISH", items: 6 },
    { code: "CUT", path: "MAIN/SHOW/CUT", items: 5 },
    { code: "DECO", path: "MAIN/SHOW/DECO", items: 4 },
    { code: "POTS", path: "MAIN/SHOW/POTS", items: 4 },
    { code: "QC", path: "MAIN/QC", items: 1 },
    { code: "RCV", path: "MAIN/RCV", items: 1 },
  ],
  racksTotal: 13,
  internalTransfers: 29,
  totalMovements: 89,
  discrepancies: 0,
  itemsOnHand: 25,
};
