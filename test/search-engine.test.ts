// محرّك البحث: اللهجة والجموع والألوان والأخطاء الإملائية والأعداد المنطوقة والرموز، على كتالوج يشبه متجراً حقيقياً.
import { describe, expect, it } from "vitest";
import { SearchIndex } from "../src/lib/search/engine";
import { dictatedDigits, digitizeWords, spokenCodes } from "../src/lib/search/spoken";
import { editDistance, latinSkeleton, normalizeArabic, rootOf, soundOf, wordsOf } from "../src/lib/search/text";

const ITEMS = [
  { id: "cup-blue", sku: "CUP-B", barcode: "6291041500213", name: "طقم كاسات شاي أزرق 6 قطع", cat: "المطبخ › ضيافة", brand: "نور" },
  { id: "cup-red", sku: "CUP-R", barcode: null, name: "طقم كاسات شاي أحمر 6 قطع", cat: "المطبخ › ضيافة", brand: "نور" },
  { id: "plate-l", sku: "PLT-L", barcode: null, name: "صحن عشاء كبير أبيض", cat: "المطبخ › تقديم", brand: null },
  { id: "plate-s", sku: "PLT-S", barcode: null, name: "صحن حلو صغير أبيض", cat: "المطبخ › تقديم", brand: null },
  { id: "pot-24", sku: "POT-24", barcode: null, name: "طنجرة جرانيت 24 سم", cat: "المطبخ › أواني الطبخ", brand: "تيفال" },
  { id: "pot-28", sku: "POT-28", barcode: null, name: "طنجرة جرانيت 28 سم", cat: "المطبخ › أواني الطبخ", brand: "تيفال" },
  { id: "kettle", sku: "KTL-17", barcode: null, name: "غلاية كهربائية 1.7 لتر ستانلس", cat: "أجهزة كهربائية", brand: "Samsung" },
  { id: "box-60", sku: "BOX-6040", barcode: null, name: "كرتون شحن مزدوج 60×40×40 سم", cat: "مواد التغليف", brand: null },
  { id: "box-40", sku: "BOX-4030", barcode: null, name: "كرتون شحن مزدوج 40×30×30 سم", cat: "مواد التغليف", brand: null },
  { id: "tape", sku: "TAPE-48", barcode: null, name: "شريط تغليف شفاف 48مم", cat: "مواد التغليف", brand: null },
  { id: "helm-y", sku: "HLM-Y", barcode: null, name: "خوذة أمان أصفر", cat: "معدات السلامة", brand: null },
  { id: "helm-w", sku: "HLM-W", barcode: null, name: "خوذة أمان أبيض", cat: "معدات السلامة", brand: null },
  { id: "glove", sku: "GLV-L", barcode: null, name: "قفازات عمل مقاومة للقطع مقاس كبير", cat: "معدات السلامة", brand: null },
];
const index = new SearchIndex(ITEMS, (i) => ({ name: i.name, codes: [i.sku, i.barcode], extra: [i.cat, i.brand] }));
const top = (q: string) => index.search(q)[0]?.item.id;
const ids = (q: string) => index.search(q).map((h) => h.item.id);

describe("spoken numbers", () => {
  it.each([
    ["خمسه و عشرين", "25"],
    ["خمسه وعشرين", "25"],
    ["ستين اربعين", "60 40"],
    ["تلات الاف وخمسميه", "3500"],
    ["ميتين وخمسين", "250"],
    ["ميه وخمسه وعشرين الف", "125000"],
    ["خمسين الف", "50000"],
    ["مليون ونص", "1500000"],
    ["عشره ونص", "10.5"],
    ["ثلاثه عشر", "13"],
    ["اطنعش", "12"],
    ["تلات ميه", "300"],
    ["60 الف", "60000"],
    ["الفين وخمسميه", "2500"],
    ["طقم سته قطع", "طقم 6 قطع"],
    ["خوذه امان", "خوذه امان"],
  ])("%s → %s", (said, expected) => expect(digitizeWords(said.split(" ")).join(" ")).toBe(expected));

  it("reads digits said one by one, and codes spelled letter by letter", () => {
    expect(dictatedDigits("صفر تسعه اربعه اربعه تلاته".split(" "))).toBe("09443");
    expect(dictatedDigits("تلاته صحون".split(" "))).toBeNull();
    expect(spokenCodes("اتش ال ام واي".split(" "))).toContain("hlmy");
    expect(spokenCodes("بي او اكس 6040".split(" "))).toContain("box6040");
    expect(spokenCodes("خوذه صفرا".split(" "))).toEqual([]);
  });
});

describe("word roots", () => {
  it("plurals, colours, sizes and synonyms meet at one root", () => {
    expect(rootOf(normalizeArabic("الكاسات"))).toBe(rootOf(normalizeArabic("كوب")));
    expect(rootOf("زرقا")).toBe(rootOf(normalizeArabic("أزرق")));
    expect(rootOf("صفراء".replace("ء", "ء"))).toBe(rootOf(normalizeArabic("أصفر")));
    expect(rootOf("زغيره")).toBe(rootOf("صغير"));
    expect(rootOf("صحون")).toBe(rootOf("طبق"));
    expect(rootOf("خوذات")).toBe(rootOf("خوذه"));
    expect(rootOf(normalizeArabic("مزدوجة"))).toBe("مزدوج");
  });
  it("sound and latin skeletons", () => {
    expect(soundOf("طنجره")).toBe(soundOf("تنجره"));
    expect(latinSkeleton("تيفال")).toBe(latinSkeleton("tefal"));
    expect(latinSkeleton("سامسونج")).toBe(latinSkeleton("samsung"));
    expect(editDistance("كرتون", "كترون", 2)).toBe(1);
    expect(editDistance("كرتون", "صحن", 2)).toBe(3);
  });
  it("dimensions split into numbers", () => {
    expect(wordsOf("كرتون 60×40×40سم")).toEqual(["كرتون", "60", "40", "40", "سم"]);
    expect(wordsOf("شريط ٤٨مم")).toEqual(["شريط", "48", "مم"]);
  });
});

describe("item search", () => {
  it.each([
    ["كاسات زرقا", "cup-blue"],
    ["أكواب زرقاء", "cup-blue"],
    ["بدي طقم كبايات حمرا", "cup-red"],
    ["صحون كبيرة بيضا", "plate-l"],
    ["طبق زغير", "plate-s"],
    ["تنجرة ٢٤", "pot-24"],
    ["طنجره تمانيه وعشرين سانتي", "pot-28"],
    ["قدر جرانيت 28", "pot-28"],
    ["ابريق كهربا", "kettle"],
    ["سامسونج", "kettle"],
    ["كرتونة ستين أربعين", "box-60"],
    ["كرتونه اربعين تلاتين", "box-40"],
    ["لزيق شفاف", "tape"],
    ["خوذه صفرا", "helm-y"],
    ["الخوذة البيضا", "helm-w"],
    ["كفوف", "glove"],
    ["HLM-Y", "helm-y"],
    ["hlm w", "helm-w"],
    ["6291041500213", "cup-blue"],
    ["٦٢٩١٠٤١٥٠٠٢١٣", "cup-blue"],
    ["اتش ال ام واي", "helm-y"],
    ["كرطون شحن مزدوج 60", "box-60"],
    ["خودة امان اصفر", "helm-y"],
  ])("«%s» → %s", (q, id) => expect(top(q)).toBe(id));

  it("a barcode reader under an Arabic keyboard still finds the code", () => {
    expect(top("ائ")).toBeUndefined(); // ليس رمزاً
    expect(top("اممـ-غ") ?? "").not.toBe("box-60");
    expect(top("لاخء-6040")).toBe("box-60"); // BOX-6040
  });

  it("numbers never match approximately, and a number alone does not answer a named item", () => {
    expect(ids("طنجرة 24")[0]).toBe("pot-24");
    expect(ids("غلاية 24")).not.toContain("pot-24");
  });

  it("nothing similar means no results, not noise", () => {
    expect(ids("دراجة نارية")).toEqual([]);
    expect(ids("")).toEqual([]);
  });

  it("several colours of the same item: all are offered when none is named", () => {
    expect(ids("خوذة").sort()).toEqual(["helm-w", "helm-y"]);
  });

  it("picks the alternative that belongs to this store", () => {
    const r = index.best(["خوضة عمان", "خوذة أمان صفرا", "خودا أمام"]);
    expect(r.text).toBe("خوذة أمان صفرا");
    expect(r.hits[0]?.item.id).toBe("helm-y");
  });
});
