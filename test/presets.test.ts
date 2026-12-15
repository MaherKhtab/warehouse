// اختبارات نقية لإعدادات القطاعات (بدون قاعدة بيانات).
import { describe, expect, it } from "vitest";
import {
  PRESETS,
  SECTOR_IDS,
  buildVariantMatrix,
  getActiveFields,
  getHiddenFields,
  resolveTemplateFlags,
  validateAttributes,
} from "../src/core/presets";

describe("preset definitions", () => {
  it.each(SECTOR_IDS)("%s preset is internally consistent", (id) => {
    const p = PRESETS[id];
    const keys = p.fields.map((f) => `${f.level}:${f.key}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(p.units.some((u) => u.id === p.defaultUnit)).toBe(true);
    for (const axis of p.variantAxes) {
      expect(getActiveFields(p, "variant").some((f) => f.key === axis), axis).toBe(true);
    }
    for (const f of p.fields.filter((x) => x.type === "enum")) expect(f.options?.length).toBeGreaterThan(0);
  });

  it("hides feature fields per sector", () => {
    const hiddenKeys = (id: keyof typeof PRESETS) => getHiddenFields(PRESETS[id]).map((f) => f.key);
    expect(hiddenKeys("clothes")).toEqual(["warranty_months", "shelf_life_days", "shipping_dimensions", "shipping_weight_kg"]);
    expect(hiddenKeys("tools")).toEqual(["shelf_life_days", "shipping_dimensions", "shipping_weight_kg"]);
    expect(hiddenKeys("homeware")).toEqual([]);
  });
});

describe("validateAttributes", () => {
  it("coerces numeric strings and trims text", () => {
    const r = validateAttributes(PRESETS.tools, "template", { voltage: "18", model_number: "  X-1 " });
    expect(r).toEqual({ ok: true, value: { voltage: 18, model_number: "X-1" } });
  });

  it("reports every issue in Arabic", () => {
    const r = validateAttributes(PRESETS.clothes, "variant", { size: "HUGE", foo: 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.issues.map((i) => i.key).sort()).toEqual(["color", "foo", "size"]);
    }
  });

  it("validates dimensions and integer ranges", () => {
    expect(validateAttributes(PRESETS.homeware, "variant", { color: "x", dimensions: { length: 1, width: 0, height: 1 } }).ok).toBe(false);
    expect(validateAttributes(PRESETS.tools, "template", { warranty_months: 1.5 }).ok).toBe(false);
    expect(validateAttributes(PRESETS.tools, "template", { warranty_months: 500 }).ok).toBe(false);
  });

  it("rejects non-object input", () => {
    expect(validateAttributes(PRESETS.tools, "template", [1, 2]).ok).toBe(false);
  });
});

describe("resolveTemplateFlags", () => {
  it("derives fractional from unit and sector", () => {
    expect(resolveTemplateFlags(PRESETS.tools, { unit: "meter" })).toMatchObject({ ok: true, flags: { allowFractional: true } });
    expect(resolveTemplateFlags(PRESETS.tools, { unit: "piece" })).toMatchObject({ ok: true, flags: { allowFractional: false } });
    expect(resolveTemplateFlags(PRESETS.tools, { unit: "meter", trackSerial: true }).ok).toBe(false);
    expect(resolveTemplateFlags(PRESETS.clothes, { unit: "piece", trackSerial: true }).ok).toBe(false);
    // الكهربائيات الصغيرة في القطع المنزلية: كل جهاز برقمه التسلسلي
    expect(resolveTemplateFlags(PRESETS.homeware, { unit: "piece", trackSerial: true }).ok).toBe(true);
  });
});

describe("buildVariantMatrix", () => {
  it("dedupes values and uses index codes for non-latin values", () => {
    const m = buildVariantMatrix(PRESETS.homeware, "cup", { color: ["أبيض", "أبيض", " ", "Gold"] });
    expect(m).toEqual([
      { sku: "CUP-C1", attributes: { color: "أبيض" } },
      { sku: "CUP-GOLD", attributes: { color: "Gold" } },
    ]);
  });

  it("requires every axis", () => {
    expect(() => buildVariantMatrix(PRESETS.clothes, "x", { size: ["M"] })).toThrow();
  });
});
