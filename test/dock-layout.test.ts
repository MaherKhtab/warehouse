// فحص هندسي رقمي لرصيف المستودع: لا تداخل بين القطع، الممرات تصل الرصيف بالمستودع تماماً،
// ولا يتلامس طردان في أي لحظة من الدورة. "الهندسة صادقة" قبل أي رسم.
import { describe, expect, it } from "vitest";
import {
  ASPECT,
  DOCK_ORDER,
  MAX_TOKENS,
  MIN_GAP_FACTOR,
  TOKEN,
  capacity,
  laneDuration,
  laneThickness,
  layoutDock,
  rackFill,
  tokenFraction,
  trackLength,
  type Box,
  type DockData,
} from "../src/core/dashboard/dock-layout";

const LAYOUTS = ["wide", "narrow"] as const;
const EPS = 1e-9;

const busy: DockData = {
  days: 30,
  lanes: [
    { kind: "supplier", inbound: 400, outbound: 12 },
    { kind: "customer", inbound: 25, outbound: 900 },
    { kind: "adjustment", inbound: 7, outbound: 9 },
    { kind: "production", inbound: 40, outbound: 120 },
  ],
  racks: [
    { code: "A", path: "WH1/A", items: 120 },
    { code: "B", path: "WH1/B", items: 3 },
    { code: "C", path: "WH1/C", items: 0 },
  ],
  racksTotal: 3,
  internalTransfers: 10,
  totalMovements: 1513,
  discrepancies: 0,
  itemsOnHand: 123,
};

/** الصندوق بوحدات "عرض المسرح" حتى تُقارن المحاور بإنصاف. */
function toUnits(b: Box, layout: "wide" | "narrow") {
  const a = ASPECT[layout];
  return { x0: b.x, x1: b.x + b.w, y0: b.y * a, y1: (b.y + b.h) * a };
}

function overlapArea(a: Box, b: Box, layout: "wide" | "narrow"): number {
  const p = toUnits(a, layout);
  const q = toUnits(b, layout);
  const w = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0);
  const h = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
  return w > EPS && h > EPS ? w * h : 0;
}

describe("dock geometry", () => {
  const layout = layoutDock(busy);

  it.each(LAYOUTS)("pieces never overlap and stay inside the stage (%s)", (mode) => {
    const pieces: Box[] = [layout.hub[mode], ...layout.lanes.flatMap((l) => [l.dock[mode], l.track[mode].box])];
    for (const b of pieces) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(100 + EPS);
      expect(b.y + b.h).toBeLessThanOrEqual(100 + EPS);
    }
    let collisions = 0;
    for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) if (overlapArea(pieces[i]!, pieces[j]!, mode) > 0) collisions++;
    }
    expect(collisions).toBe(0);
  });

  it.each(LAYOUTS)("each lane touches its dock and the warehouse exactly (%s)", (mode) => {
    const hub = layout.hub[mode];
    for (const lane of layout.lanes) {
      const { box, axis, dockAt } = lane.track[mode];
      const dock = lane.dock[mode];
      const [tStart, tEnd, hStart, hEnd, dStart, dEnd] =
        axis === "inline"
          ? [box.x, box.x + box.w, hub.x, hub.x + hub.w, dock.x, dock.x + dock.w]
          : [box.y, box.y + box.h, hub.y, hub.y + hub.h, dock.y, dock.y + dock.h];
      if (dockAt === "start") {
        expect(Math.abs(tStart - dEnd), `${lane.kind} dock`).toBeLessThan(EPS);
        expect(Math.abs(tEnd - hStart), `${lane.kind} hub`).toBeLessThan(EPS);
      } else {
        expect(Math.abs(tStart - hEnd), `${lane.kind} hub`).toBeLessThan(EPS);
        expect(Math.abs(tEnd - dStart), `${lane.kind} dock`).toBeLessThan(EPS);
      }
      // الممر عمودياً على محوره داخل امتداد المستودع والرصيف
      const [cStart, cEnd, hcStart, hcEnd] =
        axis === "inline" ? [box.y, box.y + box.h, hub.y, hub.y + hub.h] : [box.x, box.x + box.w, hub.x, hub.x + hub.w];
      expect(cStart).toBeGreaterThanOrEqual(hcStart);
      expect(cEnd).toBeLessThanOrEqual(hcEnd);
    }
  });

  it.each(LAYOUTS)("no two parcels ever touch, and parcels stay on their lane, over a full cycle (%s)", (mode) => {
    const size = TOKEN[mode];
    const SAMPLES = 720;
    let violations = 0;
    let offTrack = 0;
    for (const lane of layout.lanes) {
      const placement = lane.track[mode];
      const travel = trackLength(placement, mode) - size;
      for (const s of lane.streams) {
        const set = s[mode];
        for (let k = 0; k < SAMPLES; k++) {
          const tau = k / SAMPLES;
          const pos = set.phases.map((ph) => tokenFraction(ph, tau, s.direction, placement.dockAt) * travel);
          for (const p of pos) if (p < -EPS || p > travel + EPS) offTrack++;
          for (let i = 0; i < pos.length; i++) {
            for (let j = i + 1; j < pos.length; j++) {
              if (Math.abs(pos[i]! - pos[j]!) < MIN_GAP_FACTOR * size - EPS) violations++;
            }
          }
        }
      }
    }
    expect(offTrack).toBe(0);
    expect(violations).toBe(0);
  });

  it("parcels move in the real direction: inbound toward the warehouse, outbound toward the dock", () => {
    for (const mode of LAYOUTS) {
      for (const lane of layout.lanes) {
        const { dockAt } = lane.track[mode];
        const a = tokenFraction(0, 0.1, "in", dockAt);
        const b = tokenFraction(0, 0.2, "in", dockAt);
        // الوارد يبتعد عن جهة الرصيف
        expect(dockAt === "start" ? b > a : b < a).toBe(true);
        const c = tokenFraction(0, 0.1, "out", dockAt);
        const d = tokenFraction(0, 0.2, "out", dockAt);
        expect(dockAt === "start" ? d < c : d > c).toBe(true);
      }
    }
  });
});

describe("data → geometry mapping (every visual quantity is real)", () => {
  it("parcels never exceed the real count, the lane capacity, or the cap", () => {
    const layout = layoutDock(busy);
    for (const lane of layout.lanes) {
      for (const s of lane.streams) {
        for (const mode of LAYOUTS) {
          expect(s[mode].tokens).toBeLessThanOrEqual(Math.min(s.count, MAX_TOKENS, capacity(lane.track[mode], mode)));
          expect(s[mode].tokens).toBeGreaterThanOrEqual(1);
        }
      }
      expect(lane.inbound + lane.outbound).toBe(
        (busy.lanes.find((l) => l.kind === lane.kind)?.inbound ?? 0) + (busy.lanes.find((l) => l.kind === lane.kind)?.outbound ?? 0),
      );
    }
  });

  it("a quiet store draws empty lanes, not fake activity", () => {
    const layout = layoutDock({ ...busy, lanes: [], racks: [], totalMovements: 0, itemsOnHand: 0 });
    expect(layout.lanes.map((l) => l.kind)).toEqual(DOCK_ORDER);
    expect(layout.lanes.every((l) => l.streams.length === 0)).toBe(true);
    expect(layout.racks).toEqual([]);
  });

  it("uses logarithmic scales, clamped", () => {
    expect(laneThickness(0)).toBe(2);
    expect(laneThickness(9)).toBeCloseTo(4.5);
    expect(laneThickness(1e9)).toBe(9);
    expect(laneDuration(0, 30)).toBe(9000);
    expect(laneDuration(300, 30)).toBeLessThan(laneDuration(30, 30)); // أنشط = أسرع
    expect(laneDuration(1e6, 30)).toBe(2600);
    expect(rackFill(0, 10)).toBe(0);
    expect(rackFill(10, 10)).toBeCloseTo(1);
    expect(rackFill(1, 1000)).toBeGreaterThan(0.18);
    expect(rackFill(1, 1000)).toBeLessThan(rackFill(100, 1000));
  });
});
