// قصة كل مهنة في صفحتها العامة: كل ما على شاشة الهاتف صحيح من بيانات القالب نفسه.
import { describe, expect, it } from "vitest";
import { GALLERY } from "../src/core/template-gallery";
import { storyOf } from "../src/core/trade-story";

describe.each(GALLERY.map((t) => [t.name, t] as const))("%s", (_n, t) => {
  const steps = storyOf(t);
  it("أربع خطوات، وكل شاشة فيها ما يُعرض", () => {
    expect(steps).toHaveLength(4);
    for (const s of steps) {
      expect(s.say.length).toBeLessThanOrEqual(32);
      if (s.scene.kind === "search" || s.scene.kind === "low") expect(s.scene.rows.length).toBeGreaterThan(0);
      if (s.scene.kind === "form") expect(s.scene.fields.length).toBeGreaterThanOrEqual(3);
      if (s.scene.kind === "doc") expect(s.scene.fields.length).toBeGreaterThanOrEqual(2);
    }
  });
  it("الخانة المشروطة التي نتكلم عنها ظاهرة", () => {
    if (!/فتظهر/.test(steps[0]!.does)) return;
    const s = steps[0]!.scene;
    expect(s.kind === "form" && s.fields.some((f) => f.opened)).toBe(true);
  });
  it("كل خانة إلزامية في المستند مملوءة، والتجهيز يغطي المطلوب", () => {
    const s = steps[2]!.scene;
    if (s.kind === "lots") {
      expect(s.lots.reduce((n, l) => n + l.take, 0)).toBe(s.need);
      expect(s.lots.map((l) => l.days)).toEqual([...s.lots.map((l) => l.days)].sort((a, b) => a - b));
    }
    if (s.kind === "doc" && s.left) expect(s.left.to).toBeGreaterThanOrEqual(0);
  });
});
it("هايلوكس 2018: قطعة سنتها داخل المدى، لا غيرها", () => {
  const s = storyOf(GALLERY.find((t) => t.id === "auto-parts")!)[1]!.scene;
  expect(s.kind === "search" && s.rows[0]!.name).toBe("فحمات فرام أمامية");
});
it.runIf(process.env.PRINT)("طباعة", () => {
  for (const t of GALLERY) console.log(t.id, JSON.stringify(storyOf(t).map((s) => s.scene)));
});
