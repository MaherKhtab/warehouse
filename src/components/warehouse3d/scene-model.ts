// نموذج «المستودع الحي» ثلاثي الأبعاد (تخزين أرضي بلا رفوف) — منطق نقي بلا three.js، يحوّل أرقام الدفتر الحقيقية إلى مشهد.
// كل رقم يظهر في بطاقة أو لافتة يأتي من DockData كما هو (انظر DESIGN.md › المستودع الحي).
// الوحدة = متر. x يمين الشاشة (الاستلام شرقاً)، z نحو المشاهد، y للأعلى.
import { laneDuration, rackFill, type DockData } from "@/core/dashboard/dock-layout";

/** منطقة تخزين أرضية (تكديس كتلي بلا رفوف): 3 منصات بطول المنطقة، حتى 4 منصات فوق بعضها. */
export const BAY = { length: 4, depth: 1.1, levels: 4, levelH: 0.76, slots: 3 } as const;
export const BAY_CAPACITY = BAY.levels * BAY.slots;
export const MAX_BAYS = 8;
export const MAX_BELT_PARCELS = 8;

/** حدود أرض المستودع (داخل الجدران). */
export const FLOOR = { x: 14, z: 9 } as const;
/** بوابة الاستلام على الجدار الشرقي، وبوابة الصادر على الغربي. */
export const GATE_IN = { x: FLOOR.x, z: -5.5 } as const;
export const GATE_OUT = { x: -FLOOR.x, z: 5.5 } as const;
export const BELT_IN = { x0: 19.5, x1: 12.6, z: GATE_IN.z } as const;
export const BELT_OUT = { x0: -12.6, x1: -19.5, z: GATE_OUT.z } as const;

const COL_X = [7.5, 2.5, -2.5, -7.5] as const; // المنطقة الأولى قرب الاستلام
const ROW_Z = [-3.2, 3.2] as const;

export interface InfoRow {
  label: string;
  value: string;
  /** أرقام وقيم لاتينية تُعزل باتجاه LTR. */
  ltr?: boolean;
}

export interface SceneInfo {
  id: string;
  kind: "rack" | "worker" | "forklift" | "gate";
  title: string;
  subtitle: string;
  tone: "brand" | "in" | "out" | "neutral";
  rows: InfoRow[];
  href?: { to: string; label: string };
}

export interface SceneRack {
  id: string;
  code: string;
  x: number;
  z: number;
  items: number;
  /** منصات مرصوصة في المنطقة (لوغاريتمي من عدد الأصناف، 0..BAY_CAPACITY). */
  cartons: number;
}

export type Route =
  | { kind: "loop"; pts: [number, number][]; speed: number; phase: number }
  | { kind: "shuttle"; pts: [number, number][]; speed: number; dwell: number; phase: number };

export interface SceneWorker {
  id: string;
  role: "receive" | "putaway" | "pick" | "count" | "ship" | "lead";
  route: Route;
  /** بلا نشاط حقيقي في مساره يقف مكانه ولا يتحرك. */
  active: boolean;
  carries: boolean;
  scanner: boolean;
}

export interface SceneForklift {
  id: string;
  route: Route;
  active: boolean;
}

export interface SceneFlow {
  dir: "in" | "out";
  rackId: string;
}

export interface SceneModel {
  showcase: boolean;
  days: number;
  racks: SceneRack[];
  workers: SceneWorker[];
  forklifts: SceneForklift[];
  belts: { in: { parcels: number; speed: number }; out: { parcels: number; speed: number } };
  flows: SceneFlow[];
  flowSpeed: { in: number; out: number };
  info: Record<string, SceneInfo>;
  /** لافتات HTML المثبتة على المشهد (مناطق وبوابات): المعرف ونقطة الارتكاز. */
  anchors: { id: string; label: string; value: number; tone: SceneInfo["tone"]; at: [number, number, number] }[];
  summary: string;
}

export interface SceneFigures {
  days: number;
  totalMovements: number;
  internalTransfers: number;
  itemsOnHand: number;
  racksTotal: number;
  discrepancies: number;
}

const fmt = (n: number) => n.toLocaleString("en-US");

/** مستطيل بزوايا مستديرة كمسار مغلق (للرافعات حول مناطق التخزين). */
export function roundedLoop(hx: number, hz: number, r: number, perCorner = 6): [number, number][] {
  const pts: [number, number][] = [];
  const corners: [number, number, number][] = [
    [hx - r, hz - r, 0],
    [-(hx - r), hz - r, Math.PI / 2],
    [-(hx - r), -(hz - r), Math.PI],
    [hx - r, -(hz - r), (3 * Math.PI) / 2],
  ];
  for (const [cx, cz, a0] of corners) {
    for (let i = 0; i <= perCorner; i++) {
      const a = a0 + (i / perCorner) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
  }
  return pts;
}

/** طول مسار مضلع (مغلق أو مفتوح). */
export function routeLength(pts: [number, number][], closed: boolean): number {
  let len = 0;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    len += Math.hypot(bx - ax, bz - az);
  }
  return len;
}

export function buildSceneModel(data: DockData, figures: SceneFigures, showcase: boolean): SceneModel {
  const lane = (k: string) => data.lanes.find((l) => l.kind === k);
  const inbound = lane("supplier")?.inbound ?? 0;
  const outbound = lane("customer")?.outbound ?? 0;
  const prod = lane("production");
  const assembly = (prod?.inbound ?? 0) + (prod?.outbound ?? 0);
  const days = data.days;
  const link = (to: string, label: string) => (showcase ? { to: "/signup", label: "جرّبه على مستودعك" } : { to, label });

  const source = data.racks.slice(0, MAX_BAYS);
  const maxItems = Math.max(0, ...source.map((r) => r.items));
  const racks: SceneRack[] = source.map((r, i) => {
    const col = i % 4;
    const row = i < 4 ? 0 : 1;
    const cartons = r.items > 0 ? Math.max(1, Math.round(rackFill(r.items, maxItems) * BAY_CAPACITY)) : 0;
    return { id: `rack:${r.code}`, code: r.code, x: COL_X[col], z: ROW_Z[row], items: r.items, cartons };
  });

  const info: Record<string, SceneInfo> = {};
  for (const [i, r] of racks.entries()) {
    const src = source[i];
    info[r.id] = {
      id: r.id,
      kind: "rack",
      title: `المنطقة ${r.code}`,
      subtitle: r.items > 0 ? "منطقة تخزين على الأرض؛ كل منصة مرصوصة صنفٌ برصيد (مقياس لوغاريتمي)" : "فارغة الآن — لا أصناف برصيد في هذا الموقع",
      tone: "brand",
      rows: [
        { label: "المسار", value: src.path, ltr: true },
        { label: "أصناف بالرصيد", value: fmt(r.items), ltr: true },
        { label: "منصات مرصوصة", value: `${r.cartons} / ${BAY_CAPACITY}`, ltr: true },
      ],
      href: link("/locations", "افتح المواقع"),
    };
  }

  info["gate:in"] = {
    id: "gate:in",
    kind: "gate",
    title: "بوابة الاستلام",
    subtitle: "شاحنة المورد تفرّغ على السير، وكل طرد عليه حركة وارد حقيقية",
    tone: "in",
    rows: [
      { label: `وارد من الموردين (${days} يوماً)`, value: fmt(inbound), ltr: true },
      { label: "طرود على السير", value: fmt(Math.min(inbound, MAX_BELT_PARCELS)), ltr: true },
    ],
    href: link("/stock?kind=receipt", "سجّل استلاماً"),
  };
  info["gate:out"] = {
    id: "gate:out",
    kind: "gate",
    title: "بوابة الشحن",
    subtitle: "الطرود الخارجة إلى عربة العملاء، كل طرد حركة صادر",
    tone: "out",
    rows: [
      { label: `صادر إلى العملاء (${days} يوماً)`, value: fmt(outbound), ltr: true },
      { label: "طرود على السير", value: fmt(Math.min(outbound, MAX_BELT_PARCELS)), ltr: true },
    ],
    href: link("/stock?kind=issue", "سجّل صرفاً"),
  };

  const balanced = figures.discrepancies === 0;
  const workers: SceneWorker[] = [
    {
      id: "worker:receive",
      role: "receive",
      route: { kind: "shuttle", pts: [[12.6, -6.4], [9.6, -6.4], [9.6, -4.4]], speed: 1.15, dwell: 1.6, phase: 0 },
      active: inbound > 0,
      carries: true,
      scanner: false,
    },
    {
      id: "worker:putaway",
      role: "putaway",
      route: { kind: "shuttle", pts: [[9.2, -1.5], [-9.2, -1.5]], speed: 1.3, dwell: 2.2, phase: 0.3 },
      active: figures.internalTransfers > 0,
      carries: true,
      scanner: false,
    },
    {
      id: "worker:pick",
      role: "pick",
      route: { kind: "shuttle", pts: [[-9.2, 1.5], [9.2, 1.5]], speed: 1.25, dwell: 2.4, phase: 0.6 },
      active: outbound > 0,
      carries: false,
      scanner: true,
    },
    {
      id: "worker:count",
      role: "count",
      route: { kind: "shuttle", pts: [[3.6, -2.2], [1.4, -2.2]], speed: 0.6, dwell: 3.2, phase: 0.1 },
      active: true,
      carries: false,
      scanner: true,
    },
    {
      id: "worker:ship",
      role: "ship",
      route: { kind: "shuttle", pts: [[-12.6, 6.4], [-9.8, 6.4], [-9.8, 4.4]], speed: 1.1, dwell: 1.8, phase: 0.45 },
      active: outbound > 0,
      carries: true,
      scanner: false,
    },
    {
      id: "worker:lead",
      role: "lead",
      route: { kind: "loop", pts: roundedLoop(12.8, 7.8, 1.6), speed: 0.9, phase: 0.2 },
      active: true,
      carries: false,
      scanner: false,
    },
  ];

  const workerInfo: Record<SceneWorker["role"], Omit<SceneInfo, "id" | "kind">> = {
    receive: {
      title: "عامل الاستلام",
      subtitle: inbound > 0 ? "يفرّغ شاحنة المورد ويضع الطرود في منطقة الاستلام" : "ينتظر — لا وارد مسجّل خلال الفترة",
      tone: "in",
      rows: [{ label: `حركات وارد (${days} يوماً)`, value: fmt(inbound), ltr: true }],
      href: link("/inbound", "افتح الاستلام"),
    },
    putaway: {
      title: "عامل التسكين",
      subtitle: "ينقل البضاعة من الاستلام إلى منطقتها الصحيحة",
      tone: "brand",
      rows: [{ label: "نقل داخلي بين المواقع", value: fmt(figures.internalTransfers), ltr: true }],
      href: link("/tasks", "افتح المهام"),
    },
    pick: {
      title: "عامل التجهيز",
      subtitle: outbound > 0 ? "يمسح الأصناف من مناطق التخزين لطلبات العملاء" : "ينتظر — لا صادر مسجّل خلال الفترة",
      tone: "out",
      rows: [{ label: `حركات صادر (${days} يوماً)`, value: fmt(outbound), ltr: true }],
      href: link("/picking", "افتح التجهيز"),
    },
    count: {
      title: "عامل الجرد",
      subtitle: balanced ? "يعدّ المنصات — والدفتر متوازن" : "يعدّ المنصات — هناك فروقات تحتاج مراجعة",
      tone: balanced ? "brand" : "out",
      rows: [
        { label: "أصناف بالرصيد", value: fmt(figures.itemsOnHand), ltr: true },
        { label: "فروقات الجرد", value: fmt(figures.discrepancies), ltr: true },
      ],
      href: link("/counts", "افتح الجرد"),
    },
    ship: {
      title: "عامل الشحن",
      subtitle: "يحمّل الطرود الجاهزة في عربة العملاء",
      tone: "out",
      rows: [{ label: `طرود صادرة (${days} يوماً)`, value: fmt(outbound), ltr: true }],
      href: link("/shipping", "افتح الشحن"),
    },
    lead: {
      title: "مشرف المستودع",
      subtitle: "يجول على الممرات ويتابع الدفتر",
      tone: "neutral",
      rows: [
        { label: `كل الحركات (${days} يوماً)`, value: fmt(figures.totalMovements), ltr: true },
        { label: "مواقع فعلية", value: fmt(figures.racksTotal), ltr: true },
      ],
      href: link("/tower", "افتح برج المراقبة"),
    },
  };
  for (const w of workers) info[w.id] = { id: w.id, kind: "worker", ...workerInfo[w.role] };

  const loop = roundedLoop(11.6, 6.4, 2.2);
  const forklifts: SceneForklift[] = [
    { id: "forklift:1", route: { kind: "loop", pts: loop, speed: 2.1, phase: 0 }, active: figures.internalTransfers > 0 },
    { id: "forklift:2", route: { kind: "loop", pts: loop, speed: 2.1, phase: 0.5 }, active: figures.internalTransfers + assembly > 0 },
  ];
  info["forklift:1"] = {
    id: "forklift:1",
    kind: "forklift",
    title: "رافعة شوكية — التسكين",
    subtitle: "ترصّ المنصات في مناطق التخزين الأرضية",
    tone: "brand",
    rows: [{ label: "نقل داخلي بين المواقع", value: fmt(figures.internalTransfers), ltr: true }],
    href: link("/transfers", "افتح النقل"),
  };
  info["forklift:2"] = {
    id: "forklift:2",
    kind: "forklift",
    title: "رافعة شوكية — التجميع",
    subtitle: "تنقل مكوّنات الأطقم بين المناطق",
    tone: "brand",
    rows: [{ label: `حركات تجميع وتفكيك (${days} يوماً)`, value: fmt(assembly), ltr: true }],
    href: link("/catalog", "افتح الكتالوج"),
  };

  const stocked = racks.filter((r) => r.items > 0);
  const flows: SceneFlow[] = [
    ...(inbound > 0 ? stocked.map((r) => ({ dir: "in" as const, rackId: r.id })) : []),
    ...(outbound > 0 ? [...stocked].sort((a, b) => b.items - a.items).slice(0, 3).map((r) => ({ dir: "out" as const, rackId: r.id })) : []),
  ];

  const beltSpeed = (count: number) => (BELT_IN.x0 - BELT_IN.x1) / (laneDuration(count, days) / 1000);

  const anchors: SceneModel["anchors"] = [
    ...racks.map((r) => ({ id: r.id, label: r.code, value: r.items, tone: "brand" as const, at: [r.x, BAY.levels * BAY.levelH + 0.7, r.z] as [number, number, number] })),
    { id: "gate:in", label: "وارد", value: inbound, tone: "in", at: [GATE_IN.x, 4.4, GATE_IN.z] },
    { id: "gate:out", label: "صادر", value: outbound, tone: "out", at: [GATE_OUT.x, 4.4, GATE_OUT.z] },
  ];

  return {
    showcase,
    days,
    racks,
    workers,
    forklifts,
    belts: {
      in: { parcels: Math.min(inbound, MAX_BELT_PARCELS), speed: beltSpeed(inbound) },
      out: { parcels: Math.min(outbound, MAX_BELT_PARCELS), speed: beltSpeed(outbound) },
    },
    flows,
    flowSpeed: { in: 1000 / laneDuration(inbound, days), out: 1000 / laneDuration(outbound, days) },
    info,
    anchors,
    summary: `مستودع ثلاثي الأبعاد: ${racks.length} مناطق تخزين أرضية، ${workers.length} عمال ورافعتان، ${inbound} حركة وارد و${outbound} حركة صادر خلال ${days} يوماً.`,
  };
}
