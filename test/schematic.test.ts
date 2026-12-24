// هندسة المخطط المفكَّك: الإسقاط والشبكة والارتفاعات — صحيحة رقمياً في كل الأحجام.
import { describe, expect, it } from "vitest";
import { box, gridCells, logHeight, project, sceneBounds } from "../src/core/schematic/iso";

describe("isometric projection", () => {
  it("keeps verticals vertical and mirrors x and y symmetrically", () => {
    expect(project(10, 0, 0).x).toBeCloseTo(-project(0, 10, 0).x, 5);
    expect(project(3, 4, 7).x).toBe(project(3, 4, 0).x);
    expect(project(0, 0, 5).y).toBe(-5);
    expect(box(0, 0, 0, 2, 2, 2).top.split(" ")).toHaveLength(4);
  });

  it("grid cells stay inside the plate and never overlap, for any count", () => {
    for (let n = 1; n <= 24; n++) {
      const cells = gridCells(n, 100, 70, 3);
      expect(cells).toHaveLength(n);
      for (const [i, a] of cells.entries()) {
        expect(a.x).toBeGreaterThanOrEqual(0);
        expect(a.y).toBeGreaterThanOrEqual(0);
        expect(a.x + a.w).toBeLessThanOrEqual(100.01);
        expect(a.y + a.d).toBeLessThanOrEqual(70.01);
        for (const b of cells.slice(i + 1)) {
          const apart = a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.d <= b.y + 0.01 || b.y + b.d <= a.y + 0.01;
          expect(apart, `n=${n}`).toBe(true);
        }
      }
    }
  });

  it("heights are logarithmic, zero stays zero and the biggest reaches the top", () => {
    expect(logHeight(0, 100, 40)).toBe(0);
    expect(logHeight(100, 100, 40)).toBe(40);
    expect(logHeight(10, 1_000_000, 40)).toBeGreaterThan(4);
    expect(logHeight(5, 0, 40)).toBe(0);
  });

  it("the scene box contains every layer", () => {
    const b = sceneBounds(100, 70, 3, 80, 30, 6);
    const top = project(0, 0, 2 * 80 + 30);
    expect(b.minY).toBe(top.y);
    expect(b.minY + b.height).toBeGreaterThanOrEqual(project(100, 70, -6).y);
  });
});
