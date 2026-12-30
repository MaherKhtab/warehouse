// خانات المهنة بعد حفظها: تظهر في القوائم، ويجدها البحث كما يسأل أصحاب المهن، في الأصناف والبيع والاختيار والسؤال بالصوت.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveForm } from "../src/core/customization";
import { customizationOf } from "../src/core/customization-snapshot";
import { memberDatabase } from "../src/core/db/tenant-context";
import type { Database } from "../src/core/db/types";
import { EDITIONS } from "../src/core/editions";
import { factsHint, factsOf } from "../src/core/item-facts";
import { getPreset } from "../src/core/presets";
import { posCatalog } from "../src/core/services/accounting/pos";
import { assistantItems, assistantQuery, itemIndex } from "../src/core/services/assistant";
import { filterBoardRows, listBoardRows } from "../src/core/services/catalog-board";
import { listStockableVariants, listTemplates } from "../src/core/services/catalog";
import { applyTemplateNamed } from "../src/core/services/console";
import { seedDemoWarehouse } from "../src/core/services/demo-seed";
import { seedTradeGoods } from "../src/core/services/demo-seed-trade";
import { createTenant } from "../src/core/services/tenants";
import { GALLERY } from "../src/core/template-gallery";
import { variantOption } from "../src/components/wms/common";
import { pickIndex } from "../src/components/ui/Picker";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
const shop: Record<string, { id: string; d: Database }> = {};
async function open(trade: string) {
  const t = GALLERY.find((x) => x.id === trade)!;
  const user = (await createTestUser(db, trade)).id;
  const { id } = await createTenant(db.app, { slug: `f-${trade}`, name: "م", sectors: [t.sector], ownerUserId: user });
  await applyTemplateNamed({ id: t.sites[0]!, edition: EDITIONS[t.sites[0]!], admin: db.owner }, id, t.name);
  const d = memberDatabase(db.app, user, id);
  await seedTradeGoods(d, id, t, { edition: EDITIONS[t.sites[0]!] });
  shop[trade] = { id, d };
}
beforeAll(async () => {
  db = await createTestDb();
  for (const t of ["auto-parts", "phones", "food", "homeware"]) await open(t);
}, 120_000);
afterAll(() => db.close());
const names = async (trade: string, q: string) => (await listTemplates(shop[trade]!.d, shop[trade]!.id, { q })).map((x) => x.name);

describe("the line under the name", () => {
  it("says what matters in the trade, in the form's order", async () => {
    const items = await listTemplates(shop["auto-parts"]!.d, shop["auto-parts"]!.id);
    expect(items.find((x) => x.name === "فحمات فرام أمامية")!.facts).toEqual(["04465-0K240", "تويوتا هايلوكس", "2016–2023", "جديدة"]);
    const phone = (await listTemplates(shop.phones!.d, shop.phones!.id)).find((x) => x.name === "هاتف ذكي A25")!;
    expect(phone.facts).toEqual(["A256E", "جديد", "مجمرك", "7421053"]);
  });
  it("shows nothing new to a store without a template, but its part numbers become searchable", async () => {
    const user = (await createTestUser(db, "plain")).id;
    const { id } = await createTenant(db.app, { slug: "f-plain", name: "م", sectors: ["warehouse"], ownerUserId: user });
    const d = memberDatabase(db.app, user, id);
    await seedDemoWarehouse(d, id);
    expect((await listTemplates(d, id)).every((x) => x.facts.length === 0)).toBe(true);
    expect((await listTemplates(d, id, { q: "TP-48-100" })).map((x) => x.name)).toEqual(["شريط تغليف شفاف 48مم"]);
  }, 60_000);
  it("isolates every value, so a Latin part number cannot flip the Arabic line", () => {
    expect(factsHint("AP-101", { line: ["04465-0K240", "هايلوكس"], words: "", codes: [] })).toBe("\u2068AP-101\u2069 · \u206804465-0K240\u2069 · \u2068هايلوكس\u2069");
  });
  it("skips what is hidden, empty or false, and never invents a range", () => {
    const t = GALLERY.find((x) => x.id === "auto-parts")!;
    const fields = resolveForm("template", [getPreset("warehouse")], customizationOf(t.snapshot));
    expect(factsOf(fields, { part_number: "", storage: "dry" }, { car: "كيا", year_from: 2010 }).line).toEqual(["كيا", "من سنة 2010"]);
    expect(factsOf(fields, {}, { year_from: 2020, year_to: 2010 }).line).toEqual(["من سنة 2020", "إلى سنة 2010"]);
    expect(factsOf([], { a: 1 }, {})).toEqual({ line: [], words: "", codes: [] });
  });
});

describe("a parts dealer searches the way customers ask", () => {
  it.each([
    ["04465-0K240", ["فحمات فرام أمامية"]],
    ["044650k240", ["فحمات فرام أمامية"]],
    ["04465", ["فحمات فرام أمامية"]],
    ["فحمات هايلوكس 2018", ["فحمات فرام أمامية"]],
    ["رديتر هيلوكس", ["رديتر ماء"]],
    ["ضوء النترا", ["ضوء أمامي يمين"]],
  ])("%s", async (q, first) => {
    expect((await names("auto-parts", q)).slice(0, 1)).toEqual(first);
  });
  it("lists every part of a car, and a year outside a part's range does not lead to it", async () => {
    expect((await names("auto-parts", "هايلوكس")).sort()).toEqual(["رديتر ماء", "فحمات فرام أمامية", "مساعد أمامي"]);
    const old = await names("auto-parts", "هايلوكس 2008");
    expect(old[0]).toBe("مساعد أمامي");
  });
  it("finds it in every place items are chosen: selling, moving, reserving, asking", async () => {
    const { id, d } = shop["auto-parts"]!;
    const options = (await listStockableVariants(d, id)).map(variantOption);
    expect(pickIndex(options).search("هايلوكس 2018")[0]!.item.label).toBe("فحمات فرام أمامية");
    expect(pickIndex(options).search("SC20HR11")).toMatchObject([{ exact: true, item: { label: "بواجي إيريديوم" } }]);
    const pos = await posCatalog(d, id, null);
    expect(pos.find((x) => x.fullName === "دينمو")!.facts).toMatchObject({ codes: ["37300-2B101"], line: ["37300-2B101", "كيا سيراتو", "2009–2013", "مستعملة"] });
    expect(itemIndex(await assistantItems(d, id)).search("دينمو سيراتو")[0]!.item.name).toBe("دينمو");
    const said = await assistantQuery(d, id, "كم باقي من فحمات هايلوكس", { accounting: false, currency: "SYP", day: "2026-12-30" } as never);
    expect(said.items[0]!.name).toBe("فحمات فرام أمامية");
  });
});

it("other trades: a customs number, a storage condition, and a homeware material", async () => {
  expect(await names("phones", "7398812")).toEqual(["هاتف ذكي 13"]);
  expect((await names("phones", "مستعمل"))[0]).toBe("هاتف ذكي 13");
  expect((await names("food", "مبردة")).sort()).toEqual(["جبنة بيضاء", "لبنة بلدية"]);
  const { id, d } = shop.homeware!;
  const rows = await listBoardRows(d, id);
  expect(filterBoardRows(rows, { q: "كريستال" }).map((r) => r.name)).toEqual(["طقم كاسات 6 قطع · شفاف"]);
});

it("a store never sees another store's facts", async () => {
  const mine = await listStockableVariants(shop.food!.d, shop.food!.id);
  expect(mine.some((v) => /هايلوكس|04465/.test(JSON.stringify(v.facts)))).toBe(false);
});
