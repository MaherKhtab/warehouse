// وحدات نقية للعمليات المؤسسية: مسح SSCC، توقيت المستودع، وهندسة الحلقة بالقيم الحدية.
import { describe, expect, it } from "vitest";
import { resolveScan } from "../src/core/barcode/scan";
import { arcCapacity, layoutTower, nodeSize, RING, STATION_ORDER, type StationKey } from "../src/core/dashboard/tower-layout";
import { buildSscc } from "../src/core/services/outbound";
import { tzOffsetMinutes, zonedDay, zonedMinutes, zonedToUtc } from "../src/core/time";

describe("SSCC scanning", () => {
  const sscc = buildSscc("0614141", 42, 1);
  const data = { variants: [], locations: [{ id: "lpn-1", code: sscc, path: `WH/A/${sscc}` }] };
  it("resolves (00) GS1-128 pallet labels, raw 00-prefixed scans and ]C1 prefixes to the container", () => {
    expect(resolveScan(`(00)${sscc}`, data)).toMatchObject({ type: "location", location: { id: "lpn-1" } });
    expect(resolveScan(`00${sscc}`, data)).toMatchObject({ type: "location" });
    expect(resolveScan(`]C100${sscc}`, data)).toMatchObject({ type: "location" });
    expect(resolveScan(sscc, data)).toMatchObject({ type: "location" });
    expect(resolveScan(`(00)${buildSscc("0614141", 43, 1)}`, data).type).toBe("unknown");
  });
});

describe("warehouse time zone", () => {
  it("converts local warehouse time to UTC and back (Riyadh = UTC+3, no DST)", () => {
    expect(tzOffsetMinutes(new Date("2026-06-01T00:00:00Z"), "Asia/Riyadh")).toBe(180);
    const utc = zonedToUtc("2026-12-02T09:30", "Asia/Riyadh");
    expect(utc?.toISOString()).toBe("2026-12-02T06:30:00.000Z");
    expect(zonedMinutes(utc!, "Asia/Riyadh")).toBe(9 * 60 + 30);
    expect(zonedDay(new Date("2026-12-02T22:30:00Z"), "Asia/Riyadh")).toBe("2026-12-03");
    expect(zonedToUtc("bad")).toBeNull();
  });
  it("handles DST zones on both sides of the switch", () => {
    expect(zonedToUtc("2026-07-01T12:00", "Europe/Berlin")?.toISOString()).toBe("2026-07-01T10:00:00.000Z");
    expect(zonedToUtc("2026-01-15T12:00", "Europe/Berlin")?.toISOString()).toBe("2026-01-15T11:00:00.000Z");
  });
});

describe("tower ring geometry", () => {
  it("is honest about sizes: empty stations are smallest, the largest queue is the largest node", () => {
    expect(nodeSize(0, 1000)).toBe(RING.minNode);
    expect(nodeSize(1000, 1000)).toBe(RING.maxNode);
    expect(nodeSize(10, 1000)).toBeLessThan(nodeSize(100, 1000));
  });
  it("draws no parcels on an arc without flow, and never more than the arc holds", () => {
    const flows = Object.fromEntries(STATION_ORDER.map((k, i) => [k, i === 0 ? 0 : 10_000])) as Record<StationKey, number>;
    const layout = layoutTower({ days: 7, stations: STATION_ORDER.map((key) => ({ key, value: 5 })), flows });
    expect(layout.arcs[0]?.phases).toEqual([]);
    for (const a of layout.arcs.slice(1)) {
      expect(a.phases.length).toBeLessThanOrEqual(Math.min(RING.maxParcels, arcCapacity(a.endAngle - a.startAngle)));
      expect(a.phases.length).toBeGreaterThan(0);
    }
    // محطة بطابور وبلا تدفق خارج منها = متوقفة
    expect(layout.stations[0]?.stalled).toBe(true);
    expect(layout.stations[1]?.stalled).toBe(false);
  });
});
