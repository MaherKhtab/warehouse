// هندسة القرص: كل ميزة علامة واحدة، ولا تتداخل علامتان مهما كثرت، والعقرب يسلك أقصر طريق.
import { describe, expect, it } from "vitest";
import { DIAL, dialTicks, shortestTurn, visitOrder } from "../src/core/console/dial";
import { FEATURES } from "../src/core/features";

/** أقل مسافة بين مركزي علامتين متجاورتين عند الحافة الداخلية. */
function tightest(angles: readonly number[]): number {
  const s = [...angles].sort((a, b) => a - b);
  return Math.min(...s.map((a, i) => {
    const d = i === s.length - 1 ? (s[0] as number) + 360 - a : (s[i + 1] as number) - a;
    return 2 * DIAL.inner * Math.sin((Math.min(d, 180) * Math.PI) / 360);
  }));
}
const groupsOf = () => {
  const names = [...new Set(FEATURES.map((f) => f.group))];
  return names.map((g) => FEATURES.filter((f) => f.group === g).map((f) => f.id));
};

describe("dial geometry", () => {
  it("draws every real feature once, inside the circle", () => {
    const { ticks } = dialTicks(groupsOf());
    expect(ticks.map((t) => t.id).sort()).toEqual(FEATURES.map((f) => f.id).sort());
    expect(ticks.every((t) => t.angle > 0 && t.angle < 360)).toBe(true);
    expect(DIAL.outer + DIAL.reach).toBeLessThan(DIAL.size / 2);
  });

  it.each([[groupsOf()], [[["a"]]], [[Array.from({ length: 60 }, (_, i) => `c${i}`)]], [[Array.from({ length: 200 }, (_, i) => `x${i}`), ["y"], []]]])("never overlaps two ticks", (groups) => {
    const { ticks, width } = dialTicks(groups);
    expect(width).toBeGreaterThan(0);
    if (ticks.length > 1) expect(tightest(ticks.map((t) => t.angle))).toBeGreaterThan(width);
  });

  it("separates sections by more than the space inside them", () => {
    const { ticks } = dialTicks(groupsOf());
    const gaps = ticks.slice(1).map((t, i) => ({ d: t.angle - (ticks[i] as { angle: number }).angle, cross: t.group !== (ticks[i] as { group: number }).group }));
    const inside = Math.max(...gaps.filter((g) => !g.cross).map((g) => g.d));
    expect(gaps.filter((g) => g.cross).every((g) => g.d > inside + 5)).toBe(true);
  });

  it("turns the hand the short way and visits ticks in one direction", () => {
    expect(shortestTurn(350, 10)).toBe(370);
    expect(shortestTurn(10, 350)).toBe(-10);
    expect(visitOrder(90, [350, 100, 200])).toEqual([100, 200, 350]);
    expect(visitOrder(300, [10, 310])).toEqual([310, 10]);
  });
});
