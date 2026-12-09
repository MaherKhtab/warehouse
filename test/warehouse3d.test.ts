import { describe, expect, it } from "vitest";
import { DEMO_DOCK } from "@/core/dashboard/demo-dock";
import type { DockData } from "@/core/dashboard/dock-layout";
import { buildSceneModel, FLOOR, BAY, BAY_CAPACITY, routeLength, type Route } from "@/components/warehouse3d/scene-model";

const figures = (d: DockData) => ({
  days: d.days,
  totalMovements: d.totalMovements,
  internalTransfers: d.internalTransfers,
  itemsOnHand: d.itemsOnHand,
  racksTotal: d.racksTotal,
  discrepancies: d.discrepancies,
});

/** نقاط على طول المسار كل 10 سم. */
function walk(route: Route): [number, number][] {
  const closed = route.kind === "loop";
  const pts = route.pts;
  const out: [number, number][] = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.1));
    for (let s = 0; s <= steps; s++) out.push([ax + ((bx - ax) * s) / steps, az + ((bz - az) * s) / steps]);
  }
  return out;
}

describe("المستودع الحي ثلاثي الأبعاد", () => {
  const model = buildSceneModel(DEMO_DOCK, figures(DEMO_DOCK), true);

  it("كل رقم في اللافتات والبطاقات من الدفتر كما هو", () => {
    const supplier = DEMO_DOCK.lanes.find((l) => l.kind === "supplier")?.inbound ?? 0;
    const customer = DEMO_DOCK.lanes.find((l) => l.kind === "customer")?.outbound ?? 0;
    expect(model.anchors.find((a) => a.id === "gate:in")?.value).toBe(supplier);
    expect(model.anchors.find((a) => a.id === "gate:out")?.value).toBe(customer);
    for (const r of model.racks) {
      const src = DEMO_DOCK.racks.find((x) => x.code === r.code);
      expect(r.items).toBe(src?.items);
      expect(model.anchors.find((a) => a.id === r.id)?.value).toBe(src?.items);
    }
    expect(model.belts.in.parcels).toBe(Math.min(supplier, 8));
    expect(model.belts.out.parcels).toBe(Math.min(customer, 8));
  });

  it("المنصات ضمن سعة المنطقة، والمنطقة الفارغة بلا منصات، والأكثر أصنافاً لا يقل عن غيره", () => {
    for (const r of model.racks) {
      expect(r.cartons).toBeGreaterThanOrEqual(0);
      expect(r.cartons).toBeLessThanOrEqual(BAY_CAPACITY);
      if (r.items === 0) expect(r.cartons).toBe(0);
      else expect(r.cartons).toBeGreaterThan(0);
    }
    const sorted = [...model.racks].sort((a, b) => a.items - b.items);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i].cartons).toBeGreaterThanOrEqual(sorted[i - 1].cartons);
  });

  it("لكل عنصر قابل للضغط بطاقة معلومات", () => {
    for (const id of [...model.anchors.map((a) => a.id), ...model.workers.map((w) => w.id), ...model.forklifts.map((f) => f.id)]) {
      expect(model.info[id], id).toBeDefined();
    }
  });

  it("مسارات العمال والرافعات لا تخترق مناطق التخزين ولا تخرج عن الأرض", () => {
    const routes = [...model.workers.map((w) => ({ id: w.id, route: w.route, r: 0.35 })), ...model.forklifts.map((f) => ({ id: f.id, route: f.route, r: 0.9 }))];
    for (const { id, route, r } of routes) {
      expect(routeLength(route.pts, route.kind === "loop"), id).toBeGreaterThan(0);
      for (const [x, z] of walk(route)) {
        expect(Math.abs(x), id).toBeLessThanOrEqual(FLOOR.x);
        expect(Math.abs(z), id).toBeLessThanOrEqual(FLOOR.z);
        for (const rack of model.racks) {
          const inside = Math.abs(x - rack.x) < BAY.length / 2 + r && Math.abs(z - rack.z) < BAY.depth / 2 + r;
          expect(inside, `${id} يخترق ${rack.code} عند ${x.toFixed(1)},${z.toFixed(1)}`).toBe(false);
        }
      }
    }
  });

  it("بلا نشاط حقيقي يقف العامل ولا تتدفق جزيئات ولا طرود", () => {
    const quiet: DockData = { ...DEMO_DOCK, lanes: DEMO_DOCK.lanes.map((l) => ({ ...l, inbound: 0, outbound: 0 })) };
    const m = buildSceneModel(quiet, figures(quiet), false);
    expect(m.flows).toHaveLength(0);
    expect(m.belts.in.parcels + m.belts.out.parcels).toBe(0);
    expect(m.workers.find((w) => w.role === "receive")?.active).toBe(false);
    expect(m.workers.find((w) => w.role === "pick")?.active).toBe(false);
  });

  it("مستودع بلا رفوف لا ينهار", () => {
    const empty: DockData = { ...DEMO_DOCK, racks: [] };
    const m = buildSceneModel(empty, figures(empty), false);
    expect(m.racks).toHaveLength(0);
    expect(m.flows).toHaveLength(0);
  });
});
