// تخطيط "رصيف المستودع" — منطق نقي يحوّل أرقام الدفتر الحقيقية إلى هندسة (انظر DESIGN.md).
// كل قطعة لها تخطيطان: عريض (w) وضيق (n) بنسب مئوية من المسرح؛ CSS يختار، والمتصفح يحرّك فقط.

export type DockKind = "supplier" | "customer" | "adjustment" | "production";

export interface LaneFlow {
  kind: DockKind;
  /** حركات من هذا الموقع الافتراضي إلى رفوف المستودع خلال الفترة. */
  inbound: number;
  /** حركات من رفوف المستودع إلى هذا الموقع الافتراضي. */
  outbound: number;
}

export interface RackInfo {
  code: string;
  path: string;
  /** عدد الأصناف (بطاقات) برصيد موجب في هذا الموقع. */
  items: number;
}

export interface DockData {
  days: number;
  lanes: LaneFlow[];
  racks: RackInfo[];
  racksTotal: number;
  internalTransfers: number;
  totalMovements: number;
  discrepancies: number;
  itemsOnHand: number;
}

/** صندوق بالنسبة المئوية: x/w من عرض المسرح، y/h من ارتفاعه. x يُقاس من بداية السطر (اليمين في RTL). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Axis = "inline" | "block";

export interface Placement {
  box: Box;
  axis: Axis;
  /** جهة الرصيف على محور الممر: البداية أو النهاية. */
  dockAt: "start" | "end";
}

export interface TokenSet {
  /** الطرود المرسومة (≤ العدد الحقيقي، محدودة بطول الممر في هذا التخطيط حتى لا تتداخل). */
  tokens: number;
  /** طور كل طرد عند البداية (0..1). */
  phases: number[];
}

export interface StreamLayout {
  direction: "in" | "out";
  /** العدد الحقيقي للحركات. */
  count: number;
  durationMs: number;
  wide: TokenSet;
  narrow: TokenSet;
}

export interface LaneLayout {
  kind: DockKind;
  label: string;
  hint: string;
  href: string;
  dock: { wide: Box; narrow: Box };
  track: { wide: Placement; narrow: Placement };
  /** سماكة الخط بالبكسل (لوغاريتمية من النشاط). */
  thickness: number;
  streams: StreamLayout[];
  inbound: number;
  outbound: number;
}

export interface RackLayout {
  code: string;
  path: string;
  items: number;
  /** امتلاء الرف 0..1 (لوغاريتمي من عدد الأصناف). */
  fill: number;
}

export interface DockLayout {
  hub: { wide: Box; narrow: Box };
  lanes: LaneLayout[];
  racks: RackLayout[];
  /** حجم الطرد كنسبة من عرض المسرح (لكل تخطيط). */
  token: { wide: number; narrow: number };
  /** نسبة الارتفاع إلى العرض لكل تخطيط (تطابق aspect-ratio في CSS). */
  aspect: { wide: number; narrow: number };
}

export const ASPECT = { wide: 50 / 100, narrow: 118 / 100 } as const;
export const TOKEN = { wide: 1.15, narrow: 2.4 } as const;
export const MAX_TOKENS = 8;
/** أقل مسافة بين طردين متتاليين = 1.4 × حجم الطرد. */
export const MIN_GAP_FACTOR = 1.4;

const HUB = {
  wide: { x: 37, y: 30, w: 26, h: 40 },
  narrow: { x: 28, y: 33, w: 44, h: 34 },
} as const;

/** الأرصفة والممرات: الممر يصل حافة الرصيف بحافة المستودع تماماً. */
const GEOMETRY: Record<DockKind, { dock: { wide: Box; narrow: Box }; track: { wide: Placement; narrow: Placement } }> = {
  supplier: {
    dock: { wide: { x: 1, y: 36, w: 17, h: 28 }, narrow: { x: 24, y: 1, w: 52, h: 12 } },
    track: {
      wide: { box: { x: 18, y: 42, w: 19, h: 16 }, axis: "inline", dockAt: "start" },
      narrow: { box: { x: 40, y: 13, w: 20, h: 20 }, axis: "block", dockAt: "start" },
    },
  },
  customer: {
    dock: { wide: { x: 82, y: 36, w: 17, h: 28 }, narrow: { x: 24, y: 87, w: 52, h: 12 } },
    track: {
      wide: { box: { x: 63, y: 42, w: 19, h: 16 }, axis: "inline", dockAt: "end" },
      narrow: { box: { x: 40, y: 67, w: 20, h: 20 }, axis: "block", dockAt: "end" },
    },
  },
  adjustment: {
    dock: { wide: { x: 40, y: 2, w: 20, h: 13 }, narrow: { x: 1, y: 42, w: 16, h: 16 } },
    track: {
      wide: { box: { x: 46, y: 15, w: 8, h: 15 }, axis: "block", dockAt: "start" },
      narrow: { box: { x: 17, y: 46, w: 11, h: 8 }, axis: "inline", dockAt: "start" },
    },
  },
  production: {
    dock: { wide: { x: 40, y: 85, w: 20, h: 13 }, narrow: { x: 83, y: 42, w: 16, h: 16 } },
    track: {
      wide: { box: { x: 46, y: 70, w: 8, h: 15 }, axis: "block", dockAt: "end" },
      narrow: { box: { x: 72, y: 46, w: 11, h: 8 }, axis: "inline", dockAt: "end" },
    },
  },
};

const TEXT: Record<DockKind, { label: string; hint: string; href: string }> = {
  supplier: { label: "الموردون", hint: "استلام ومرتجعات للمورد", href: "/stock" },
  customer: { label: "العملاء", hint: "صرف ومرتجعات العملاء", href: "/stock" },
  adjustment: { label: "الجرد", hint: "فروقات الجرد والتسويات", href: "/stock" },
  production: { label: "التجميع", hint: "تجميع وتفكيك الأطقم", href: "/catalog" },
};

export const DOCK_ORDER: readonly DockKind[] = ["supplier", "customer", "adjustment", "production"];

/** طول الممر على محوره بوحدات "عرض المسرح" (لأن الارتفاع % من الارتفاع). */
export function trackLength(p: Placement, layout: "wide" | "narrow"): number {
  return p.axis === "inline" ? p.box.w : p.box.h * ASPECT[layout];
}

/** أكبر عدد طرود يتسع له الممر دون تداخل في أي لحظة من الدورة. */
export function capacity(p: Placement, layout: "wide" | "narrow"): number {
  const size = TOKEN[layout];
  const travel = trackLength(p, layout) - size;
  return Math.max(1, Math.floor(travel / (MIN_GAP_FACTOR * size)));
}

export function laneThickness(count: number): number {
  return Math.min(9, Math.max(2, 2 + 2.5 * Math.log10(count + 1)));
}

/** مدة رحلة الطرد: الممر الأنشط يومياً أسرع. */
export function laneDuration(count: number, days: number): number {
  const perDay = count / Math.max(days, 1);
  return Math.round(Math.min(9000, Math.max(2600, 9000 - 2600 * Math.log10(perDay * 10 + 1))));
}

export function rackFill(items: number, maxItems: number): number {
  if (items <= 0) return 0;
  return Math.min(1, 0.18 + 0.82 * (Math.log10(items + 1) / Math.log10(Math.max(maxItems, 1) + 1)));
}

function tokenSet(count: number, cap: number): TokenSet {
  const tokens = Math.min(count, MAX_TOKENS, cap);
  return { tokens, phases: Array.from({ length: tokens }, (_, i) => i / tokens) };
}

function stream(
  direction: "in" | "out",
  count: number,
  caps: { wide: number; narrow: number },
  days: number,
): StreamLayout | null {
  if (count <= 0) return null;
  return {
    direction,
    count,
    durationMs: laneDuration(count, days),
    wide: tokenSet(count, caps.wide),
    narrow: tokenSet(count, caps.narrow),
  };
}

export function layoutDock(data: DockData): DockLayout {
  const lanes: LaneLayout[] = DOCK_ORDER.map((kind) => {
    const flow = data.lanes.find((l) => l.kind === kind) ?? { kind, inbound: 0, outbound: 0 };
    const g = GEOMETRY[kind];
    // سعة كل تخطيط من طول ممره الفعلي (لا تداخل في أي منهما)
    const cap = { wide: capacity(g.track.wide, "wide"), narrow: capacity(g.track.narrow, "narrow") };
    return {
      kind,
      ...TEXT[kind],
      dock: g.dock,
      track: g.track,
      thickness: laneThickness(flow.inbound + flow.outbound),
      streams: [stream("in", flow.inbound, cap, data.days), stream("out", flow.outbound, cap, data.days)].filter(
        (s): s is StreamLayout => s !== null,
      ),
      inbound: flow.inbound,
      outbound: flow.outbound,
    };
  });

  const maxItems = Math.max(0, ...data.racks.map((r) => r.items));
  return {
    hub: HUB,
    lanes,
    racks: data.racks.map((r) => ({ ...r, fill: rackFill(r.items, maxItems) })),
    token: TOKEN,
    aspect: ASPECT,
  };
}

/**
 * موضع الطرد على محوره (كسر 0..1 من بداية المحور) عند زمن نسبي τ من الدورة.
 * الوارد يسير من الرصيف إلى المستودع، والصادر بالعكس.
 */
export function tokenFraction(phase: number, tau: number, direction: "in" | "out", dockAt: "start" | "end"): number {
  const progress = (phase + tau) % 1; // 0 عند الرصيف (للوارد)
  const fromDock = direction === "in" ? progress : 1 - progress;
  return dockAt === "start" ? fromDock : 1 - fromDock;
}
