// فهم طلب البحث كما يُقال في المحل: السعر والتوفر والترتيب والمتابعة والاختيار.
import { describe, expect, it } from "vitest";
import { applyFilter, chipsOf, isFollowUp, pickedNumber, refineQuery, spokenSummary, understandQuery, withoutChip } from "../src/lib/search/query";

const q = understandQuery;

describe("filters inside a spoken request", () => {
  it.each([
    ["بدي كاسات زرقا أرخص من خمسين ألف", "كاسات زرقا", { priceMax: 50000 }],
    ["طناجر أغلى من مية ألف ليرة", "طناجر", { priceMin: 100000 }],
    ["صحون بين عشرة وعشرين ألف", "صحون", { priceMin: 10000, priceMax: 20000 }],
    ["خلاطات تحت 20 دولار", "خلاطات", { priceMax: 20, usd: true }],
    ["شو خلصان عنا", "", { stock: "out" }],
    ["شو الأصناف يلي قربت تخلص", "", { stock: "low" }],
    ["كاسات مو موجودة", "كاسات", { stock: "out" }],
    ["في منها خوذ صفرا", "خوذ صفرا", { stock: "in" }],
    ["أرخص طنجرة", "طنجره", { sort: "cheap" }],
    ["الأغلى", "", { sort: "dear" }],
    ["صحون الكمية أقل من عشرة", "صحون", { qtyMax: 10 }],
    ["كراتين أقل من 5 حبات", "كراتين", { qtyMax: 5 }],
    ["أكتر كمية", "", { sort: "most" }],
    ["دورلي على خوذة لو سمحت", "خوذه", {}],
    ["هات غلاية متوفرة وأرخص من ميتين ألف", "غلايه", { stock: "in", priceMax: 200000 }],
  ])("«%s»", (said, text, filter) => expect(q(said)).toEqual({ text, filter }));

  it("a size is part of the name, never a price", () => {
    expect(q("طنجرة 24 سم")).toEqual({ text: "طنجره 24 سم", filter: {} });
    expect(q("طنجرة أقل من 30 سم").filter).toEqual({});
  });

  it("shows what it understood as removable chips", () => {
    const f = q("كاسات متوفرة تحت خمسين ألف الأرخص").filter;
    expect(chipsOf(f).map((c) => c.label)).toEqual(["حتى 50,000", "متوفر", "الأرخص أولاً"]);
    expect(withoutChip(f, "price")).toEqual({ stock: "in", sort: "cheap" });
  });
});

describe("follow-ups", () => {
  it("narrows the previous search, and a new colour replaces the old one", () => {
    const first = q("كاسات زرقا");
    const only = q("بس الكبيرة");
    expect(isFollowUp("بس الكبيرة", only)).toBe(true);
    expect(refineQuery(first, only).text).toBe("كاسات زرقا الكبيره");
    const red = q("الحمرا");
    expect(isFollowUp("الحمرا", red)).toBe(true);
    expect(refineQuery(first, red).text).toBe("كاسات الحمرا");
    const cheap = q("الأرخص");
    expect(isFollowUp("الأرخص", cheap)).toBe(true);
    expect(refineQuery(first, cheap)).toEqual({ text: "كاسات زرقا", filter: { sort: "cheap" } });
  });
  it("a named item starts a new search", () => {
    expect(isFollowUp("صحون بيضا", q("صحون بيضا"))).toBe(false);
  });
});

describe("choosing a result by voice", () => {
  it.each([
    ["افتح الأول", 1],
    ["التاني", 2],
    ["رقم تلاتة", 3],
    ["بدي الأخير", 5],
    ["ضيف التالت", 3],
  ])("«%s» → %d", (said, n) => expect(pickedNumber(said, 5)).toBe(n));
  it("does not mistake an item for a choice", () => {
    expect(pickedNumber("طنجرة 24", 5)).toBeNull();
    expect(pickedNumber("تلاتة صحون", 5)).toBeNull();
    expect(pickedNumber("السابع", 5)).toBeNull();
  });
});

describe("applying filters", () => {
  const items = [
    { n: "a", price: 30_000, onHand: 5 },
    { n: "b", price: 90_000, onHand: 0 },
    { n: "c", price: 45_000, onHand: 2, low: true },
  ];
  const names = (f: Parameters<typeof applyFilter>[1], rate?: number) => applyFilter(items, f, (i) => i, rate).map((i) => i.n).join("");
  it("price, stock and order", () => {
    expect(names({ priceMax: 50_000 })).toBe("ac");
    expect(names({ stock: "out" })).toBe("b");
    expect(names({ stock: "low" })).toBe("c");
    expect(names({ sort: "dear" })).toBe("bca");
    expect(names({ priceMax: 4, usd: true }, 10_000)).toBe("a");
  });
  it("reads a short summary aloud", () => {
    expect(spokenSummary([], "دراجة")).toBe("لم أجد دراجة");
    expect(spokenSummary(["أ"], "x")).toBe("أ");
    expect(spokenSummary(["أ", "ب", "ج"], "x")).toBe("3 أصناف، أولها أ");
  });
});
