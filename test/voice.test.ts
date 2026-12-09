// تفسير الأوامر الصوتية العربية: الأعداد بالكلمات، الصنف، المواقع، ونوع الحركة.
import { describe, expect, it } from "vitest";
import { interpretVoice, normalizeArabic, parseArabicNumber } from "../src/lib/voice/interpret";

const variants = [
  { id: "v1", sku: "BOX-6040", label: "كرتون شحن مزدوج 60×40×40 سم" },
  { id: "v2", sku: "HLM-Y", label: "خوذة أمان أصفر" },
  { id: "v3", sku: "HLM-W", label: "خوذة أمان أبيض" },
  { id: "v4", sku: "FILM-23", label: "لفافة تغليف مطاطي (ستريتش)" },
  { id: "v5", sku: "GLV-L", label: "قفازات عمل مقاومة للقطع مقاس L" },
];
const locations = [
  { id: "l1", code: "RCV", path: "MAIN/RCV", name: "منطقة الاستلام" },
  { id: "l2", code: "A1", path: "MAIN/A/A1", name: "رف A1" },
  { id: "l3", code: "A2", path: "MAIN/A/A2", name: "رف A2" },
];
const data = { variants, locations };

describe("normalizeArabic", () => {
  it("unifies letters, strips diacritics and converts Arabic-Indic digits", () => {
    expect(normalizeArabic("إستلامٌ  خُوذة ١٢٫٥")).toBe("استلام خوذه 12.5");
  });
});

describe("parseArabicNumber", () => {
  it.each([
    ["خمسة", 5],
    ["عشرين", 20],
    ["خمسة وعشرين", 25],
    ["ثلاثة عشر", 13],
    ["مية وخمسين", 150],
    ["مئتين وعشرة", 210],
    ["ثلاثمائة واثنين", 302],
    ["ألف ومئتين", 1200],
    ["ثلاث آلاف", 3000],
    ["ألفين وخمسمية", 2500],
    ["عشرة ونص", 10.5],
    ["١٢", 12],
    ["42.25 كيلو", 42.25],
  ])("%s → %d", (text, expected) => {
    expect(parseArabicNumber(text)).toBe(expected);
  });
  it("returns null without a number", () => {
    expect(parseArabicNumber("خوذة صفراء")).toBeNull();
  });
});

describe("interpretVoice", () => {
  it("receipt with a word quantity, item by name, location by name", () => {
    const r = interpretVoice("استلام عشرين كرتون شحن في منطقة الاستلام", data);
    expect(r).toMatchObject({ kind: "receipt", quantity: 20, locationId: "l1" });
    expect(r.variant?.id).toBe("v1");
  });

  it("ignores numbers that belong to the item's name", () => {
    const r = interpretVoice("صرف خمسة كرتون 60 في رف A1", data);
    expect(r).toMatchObject({ kind: "issue", quantity: 5, locationId: "l2" });
    expect(r.variant?.id).toBe("v1");
  });

  it("transfer from → to", () => {
    const r = interpretVoice("نقل ثلاثة خوذة أصفر من منطقة الاستلام إلى رف A2", data);
    expect(r).toMatchObject({ kind: "transfer", quantity: 3, fromLocationId: "l1", toLocationId: "l3" });
    expect(r.variant?.id).toBe("v2");
  });

  it("matches a spoken SKU and a decimal quantity", () => {
    const r = interpretVoice("جرد FILM-23 الكمية 107.75", data);
    expect(r).toMatchObject({ kind: "count", quantity: 107.75 });
    expect(r.variant?.id).toBe("v4");
  });

  it("returns a partial intent when nothing matches", () => {
    const r = interpretVoice("مرحبا", data);
    expect(r.variant).toBeUndefined();
    expect(r.quantity).toBeUndefined();
  });
});

describe("landing voice showcase", () => {
  it("the sentence on the landing page parses correctly against the real demo catalog", async () => {
    const { demoShowcaseCatalog } = await import("../src/core/services/demo-seed");
    const { SHOWCASE_SENTENCE } = await import("../src/components/marketing/showcase-data");
    const r = interpretVoice(SHOWCASE_SENTENCE, demoShowcaseCatalog());
    expect(r).toMatchObject({ kind: "receipt", quantity: 25, locationId: "RCV" });
    expect(r.variant?.sku).toBe("TAPE-48");
  });
});
