import { describe, expect, it } from "vitest";
import { at, buildPaths, share, type FlowModel } from "../src/core/flow/geometry";

const model = (i: number[], o: number[]): FlowModel => ({
  inputs: i.map((value, k) => ({ label: `i${k}`, value })),
  outputs: o.map((value, k) => ({ label: `o${k}`, value })),
  center: { value: "1", label: "x" },
  bars: [1],
});

describe("live flow geometry", () => {
  it("incoming lanes run right to centre, outgoing centre to left, and stay inside the stage", () => {
    for (const [W, H] of [[340, 289], [900, 484]] as const) {
      const paths = buildPaths(model([5, 0, 900], [3, 12]), W, H, W * 0.2, 90);
      for (const p of paths) {
        const [a] = at(p.points, 0);
        const [b] = at(p.points, 1);
        expect(a).toBeGreaterThan(b); // يمين ← يسار دائماً
        expect(p.incoming ? b : W - a).toBeGreaterThan(W / 2 - 1);
        for (let t = 0; t <= 1; t += 0.05) {
          const [x, y] = at(p.points, t);
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(W);
          expect(y - p.width / 2).toBeGreaterThanOrEqual(0);
          expect(y + p.width / 2).toBeLessThanOrEqual(H);
        }
      }
    }
  });

  it("a lane with nothing on it has no moving dots, and scale is logarithmic", () => {
    const [, zero, big] = buildPaths(model([5, 0, 900], []), 900, 480, 160, 90);
    expect(zero!.dots).toBe(0);
    expect(big!.dots).toBe(11);
    expect(share(9, 99999)).toBeGreaterThan(0.15);
    expect(share(0, 0)).toBe(0);
  });
});
