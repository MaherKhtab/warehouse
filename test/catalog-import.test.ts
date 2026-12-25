// استيراد الأصناف من Excel/CSV: القراءة، التعرف على الأعمدة، التحقق، والاستيراد الذري تحت RLS.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildImportRows, importTemplateCsv, mapHeaders, parseNumber } from "../src/core/catalog-import";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import { exportProductsCsv, importCatalog } from "../src/core/services/catalog-import";
import { adminCreateCustomField, getTenantCustomization } from "../src/core/services/customization";
import { getStockOnHand, verifyLedger } from "../src/core/services/inventory";
import { createLocation } from "../src/core/services/locations";
import { createTenant } from "../src/core/services/tenants";
import { parseCsv, parseXlsx } from "../src/lib/import/spreadsheet";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

/** ملف ZIP صغير (مدخل مضغوط deflate ومدخل مخزّن) — يكفي لبناء xlsx حقيقي في الاختبار. */
async function zip(files: Record<string, string>): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  let i = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = enc.encode(content);
    const deflate = i++ % 2 === 0;
    const data = deflate ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer()) : raw;
    const nameBytes = enc.encode(name);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, deflate ? 8 : 0, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, deflate ? 8 : 0, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centrals.length, true);
  ev.setUint16(10, centrals.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let p = 0;
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, p);
    p += part.length;
  }
  return out;
}

describe("reading spreadsheets", () => {
  it("parses CSV with quotes, embedded commas/newlines, BOM and ; delimiter", () => {
    expect(parseCsv('\uFEFFالاسم,السعر\n"طنجرة ""جرانيت""، 24",149\n"سطر\nثانٍ",5\n')).toEqual([
      ["الاسم", "السعر"],
      ['طنجرة "جرانيت"، 24', "149"],
      ["سطر\nثانٍ", "5"],
    ]);
    expect(parseCsv("a;b\r\n1;2\r\n")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("reads the first sheet of a real .xlsx (shared strings, inline strings, numbers, gaps)", async () => {
    const bytes = await zip({
      "xl/workbook.xml": '<workbook><sheets><sheet name="الأصناف" sheetId="1" r:id="rId1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/sharedStrings.xml": "<sst><si><t>الاسم</t></si><si><t>السعر</t></si><si><r><t>مقص </t></r><r><t>مطبخ</t></r></si><si><t>K &amp; 1</t></si></sst>",
      "xl/worksheets/sheet1.xml":
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>' +
        '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="inlineStr"><is><t>K-1061</t></is></c><c r="C2"><v>19.5</v></c></row>' +
        '<row r="3"><c r="A3" t="s"><v>3</v></c></row></sheetData></worksheet>',
    });
    expect(await parseXlsx(bytes)).toEqual([
      ["الاسم", "", "السعر"],
      ["مقص مطبخ", "K-1061", "19.5"],
      ["K & 1"],
    ]);
  });
});

describe("mapping and validating rows", () => {
  it("recognises Arabic and English headers regardless of hamza/ta marbuta/order", () => {
    expect(mapHeaders(["Barcode", "اسم الصنف", "الكميّة", "سعر البيع", "الفئة", "SKU"])).toEqual({ barcode: 0, name: 1, qty: 2, price: 3, category: 4, sku: 5 });
  });

  it("parses Arabic digits and both decimal styles", () => {
    expect(parseNumber("١٢٫٥")).toBe(12.5);
    expect(parseNumber("12,5")).toBe(12.5);
    expect(parseNumber("1,250.50")).toBe(1250.5);
    expect(parseNumber("1,250")).toBe(1250);
    expect(parseNumber("abc")).toBeNull();
  });

  it("reports every problem with its line, generates missing SKUs, and catches duplicates", () => {
    const { rows, issues } = buildImportRows([
      ["الاسم", "الرمز", "الباركود", "السعر", "الكمية"],
      ["طنجرة", "POT-1", "", "149", "12"],
      ["", "", "", "", ""],
      ["مقلاة", "", "2000000000017", "89", ""],
      ["مبشرة", "POT-1", "", "x", "3"],
      ["مسن", "bad sku!", "", "", "-1"],
    ]);
    expect(rows.map((r) => r.sku)).toEqual(["POT-1", "2000000000017", "POT-1", "bad-sku!"]);
    expect(issues.map((i) => i.line).sort()).toEqual([5, 5, 6, 6]);
    expect(issues.some((i) => /مكرر/.test(i.message))).toBe(true);
    expect(buildImportRows([["السعر"], ["5"]]).issues[0]?.message).toMatch(/الاسم/);
  });

  it("ships a template that parses cleanly", () => {
    const { rows, issues } = buildImportRows(parseCsv(importTemplateCsv(true)));
    expect(issues).toEqual([]);
    expect(rows).toHaveLength(2);
  });
});

describe("importCatalog", () => {
  let db: TestDb;
  beforeAll(async () => {
    db = await createTestDb();
  });
  afterAll(async () => {
    await db.close();
  });

  async function store(label: string) {
    const user = await createTestUser(db, label);
    const tenant = await createTenant(db.app, { slug: `imp-${label}-${user.id.slice(0, 6)}`, name: label, sectors: ["homeware"], ownerUserId: user.id });
    const mdb = memberDatabase(db.app, user.id, tenant.id);
    const shop = await createLocation(mdb, tenant.id, { code: "SHOP", name: "المحل", kind: "warehouse" });
    return { tenantId: tenant.id, mdb, shopId: shop.id };
  }

  const grid = [
    ["الاسم", "النسخة", "الرمز", "التصنيف", "الوحدة", "سعر البيع", "الكمية", "اللون", "حد الطلب"],
    ["طنجرة جرانيت", "24 سم", "POT-24", "المطبخ / أواني الطبخ", "قطعة", "149", "12", "أسود", "4"],
    ["طنجرة جرانيت", "28 سم", "POT-28", "المطبخ / أواني الطبخ", "قطعة", "179", "6", "أسود", ""],
    ["طقم سكاكين", "", "K-1042", "المطبخ / أدوات التقطيع", "طقم", "85", "0", "", ""],
  ];

  it("imports products with variants and opening stock as ledger receipts, all in one transaction", async () => {
    const { tenantId, mdb, shopId } = await store("ok");
    const { rows, issues } = buildImportRows(grid);
    expect(issues).toEqual([]);
    const res = await importCatalog(mdb, tenantId, { sector: "homeware", rows, locationId: shopId, actor: "اختبار" });
    expect(res).toEqual({ templates: 2, variants: 3, received: 2, totalQuantity: 18, updated: 0 });

    const data = await withTenant(mdb, tenantId, async (tx) => ({
      t: (await tx.query<{ name: string; category: string; unit: string; attributes: Record<string, unknown> }>("SELECT name, category, unit, attributes FROM product_templates ORDER BY name")).rows,
      v: (await tx.query<{ sku: string; price: string | null; reorder_point: string | null; attributes: Record<string, unknown> }>("SELECT sku, price::text, reorder_point::text, attributes FROM product_variants ORDER BY sku")).rows,
    }));
    expect(data.t.map((t) => [t.name, t.category, t.unit])).toEqual([
      ["طقم سكاكين", "المطبخ › أدوات التقطيع", "set"],
      ["طنجرة جرانيت", "المطبخ › أواني الطبخ", "piece"],
    ]);
    // المادة إلزامية في القطاع وغابت عن الملف → «غير محدد» بدل رفض الملف كله
    expect(data.t.every((t) => t.attributes.material === "غير محدد")).toBe(true);
    expect(data.v.find((v) => v.sku === "POT-28")?.price).toBe("179.0000"); // يختلف عن سعر المنتج الأساسي 149
    expect(data.v.find((v) => v.sku === "POT-24")).toMatchObject({ price: null, reorder_point: "4.0000", attributes: { color: "أسود" } });
    expect(data.v.find((v) => v.sku === "K-1042")?.attributes.color).toBe("غير محدد");

    const onHand = await getStockOnHand(mdb, tenantId);
    expect(onHand.filter((r) => r.locationPath === "SHOP").reduce((n, r) => n + Number(r.quantity), 0)).toBe(18);
    expect(await verifyLedger(mdb, tenantId)).toEqual([]);
  });

  it("rejects the whole file when any line clashes with the store, leaving nothing behind", async () => {
    const { tenantId, mdb, shopId } = await store("clash");
    await importCatalog(mdb, tenantId, { sector: "homeware", rows: buildImportRows(grid).rows, locationId: shopId });
    const again = buildImportRows([grid[0]!, ["مبشرة", "", "NEW-1", "", "قطعة", "17", "5", "", ""], grid[1]!]).rows;
    await expect(importCatalog(mdb, tenantId, { sector: "homeware", rows: again, locationId: shopId })).rejects.toSatisfy(
      (e: unknown) => e instanceof DomainError && e.code === "VALIDATION" && Array.isArray(e.details) && (e.details as { line: number }[]).some((d) => d.line === 3),
    );
    const count = await withTenant(mdb, tenantId, async (tx) => (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM product_variants WHERE sku = 'NEW-1'")).rows[0]!.n);
    expect(count).toBe(0);
  });

  it("refuses unknown units and quantities without a location", async () => {
    const { tenantId, mdb } = await store("units");
    const bad = buildImportRows([["الاسم", "الوحدة", "الكمية"], ["سجادة", "متر مربع", "2"]]).rows;
    await expect(importCatalog(mdb, tenantId, { sector: "homeware", rows: bad })).rejects.toThrow(/الموقع/);
    await expect(importCatalog(mdb, tenantId, { sector: "homeware", rows: bad, locationId: "00000000-0000-0000-0000-000000000000" })).rejects.toBeInstanceOf(DomainError);
  });

  it("carries this store's custom fields in and out, and fills them for existing items without touching anything else", async () => {
    const { tenantId, mdb, shopId } = await store("custom");
    await adminCreateCustomField(db.owner, tenantId, { form: "template", key: "origin", label: "بلد المنشأ", type: "select", options: "sy|سوريا\ntr|تركيا" });
    await adminCreateCustomField(db.owner, tenantId, { form: "variant", key: "since", label: "تاريخ الوصول", type: "date" });
    await adminCreateCustomField(db.owner, tenantId, { form: "variant", key: "weight", label: "الوزن", type: "number", rules: { max: 50 } });
    const c = await getTenantCustomization(mdb, tenantId);
    const head = [...grid[0]!, "بلد المنشأ", "تاريخ الوصول", "الوزن"];
    const bad = buildImportRows([head, [...grid[1]!, "المريخ", "2026-13-01", "٩٠"]], c);
    expect(bad.issues.map((i) => i.line)).toEqual([2, 2, 2]);

    // تاريخ Excel الرقمي، ويوم/شهر/سنة، وأرقام عربية
    const good = buildImportRows([head, [...grid[1]!, "تركيا", "46023", "٢٫٥"], [...grid[2]!, "", "5/1/2026", ""], [...grid[3]!, "", "", ""]], c);
    expect(good.issues).toEqual([]);
    expect(good.rows.map((r) => r.custom)).toEqual([
      { template: { origin: "tr" }, variant: { since: "2026-01-01", weight: 2.5 } },
      { template: { origin: "tr" }, variant: { since: "2026-01-05" } },
      { template: {}, variant: {} },
    ]);
    await importCatalog(mdb, tenantId, { sector: "homeware", rows: good.rows, locationId: shopId });

    const sheet = parseCsv(await exportProductsCsv(mdb, tenantId));
    expect(sheet[0]!.slice(-3)).toEqual(["بلد المنشأ", "تاريخ الوصول", "الوزن"]);
    const line = sheet.findIndex((r) => r.includes("K-1042"));
    expect(sheet.find((r) => r.includes("POT-24"))!.slice(-3)).toEqual(["تركيا", "2026-01-01", "2.5"]);

    // يعدّل الملف نفسه في Excel ويعيده: خانة تُعبَّأ، والسعر المعدّل في الملف يُتجاهل
    sheet[line]![sheet[0]!.length - 1] = "7";
    sheet[line]![sheet[0]!.indexOf("سعر البيع")] = "1";
    const back = buildImportRows(sheet, c);
    expect(back.issues).toEqual([]);
    await expect(importCatalog(mdb, tenantId, { sector: "homeware", rows: back.rows, locationId: shopId })).rejects.toBeInstanceOf(DomainError);
    expect(await importCatalog(mdb, tenantId, { sector: "homeware", rows: back.rows, updateExisting: true })).toEqual({ templates: 0, variants: 0, received: 0, totalQuantity: 0, updated: 3 });
    const after = parseCsv(await exportProductsCsv(mdb, tenantId));
    expect(after[line]!.at(-1)).toBe("7");
    expect(after[line]![sheet[0]!.indexOf("سعر البيع")]).toBe("85");
    expect(after.find((r) => r.includes("POT-24"))!.slice(-3)).toEqual(["تركيا", "2026-01-01", "2.5"]);
  });
});
