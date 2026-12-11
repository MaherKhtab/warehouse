// بيانات مستودع تجريبية جاهزة — للتجربة الفورية دون البدء من شاشة فارغة.
// تمر كلها عبر الخدمات نفسها (RLS + الدفتر بالقيد المزدوج) في معاملة واحدة ذرية:
// إما أن تُنشأ كاملة ومتوازنة، أو لا يُنشأ شيء.
// الباركودات من نطاق GS1 للاستخدام الداخلي (يبدأ بـ 2) حتى لا تتعارض مع منتجات حقيقية.
import { completeEan13, gtinCheckDigit } from "../barcode/gtin";
import { DomainError } from "../db/errors";
import { inSingleTransaction, withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import { EDITION } from "../edition";
import { createProductTemplate, createProductVariant } from "./catalog";
import { createReservation, setLocationCapacity, setLocationHold } from "./controls";
import { createReceivingOrder, createRma, receiveAgainstOrder } from "./inbound";
import { assembleKit, setKitComponent } from "./kits";
import { assignTemplateToClient, createClient, setBillingRates } from "./billing3pl";
import { addUom, createLpn } from "./lpn";
import { confirmPickLine, createCycleCount, createPickList, listPickLists, shipTransfer } from "./operations";
import { createCarrier, createOutboundShipment, createWave, dispatchShipment, listWaves, openPackage, packItem, sealPackage } from "./outbound";
import { completeTask, createTask, generateReplenishmentTasks, setReplenishmentRule, startTask } from "./tasks";
import { advanceAppointment, createDockDoor, scheduleAppointment } from "./yard";
import { issueStock, receiveStock, recordCount, transferStock } from "./inventory";
import { createLocation } from "./locations";

interface DemoVariant {
  sku: string;
  name?: string;
  price?: string;
  /** حد إعادة الطلب: بعض النسخ تنتهي دونه عمداً لتظهر تنبيهات النقص فوراً. */
  reorderPoint: string;
  attributes?: Record<string, unknown>;
}

interface DemoProduct {
  name: string;
  category: string;
  unit: string;
  price: string;
  cost: string;
  attributes: Record<string, unknown>;
  trackLot?: boolean;
  trackSerial?: boolean;
  variants: DemoVariant[];
}

const PRODUCTS: readonly DemoProduct[] = [
  {
    name: "كرتون شحن مزدوج",
    category: "مواد التغليف",
    unit: "carton",
    price: "4.50",
    cost: "2.80",
    attributes: { manufacturer: "مصنع الريادة للتغليف", storage: "dry" },
    variants: [
      { sku: "BOX-6040", reorderPoint: "150", name: "60×40×40 سم", attributes: { size: "60×40×40", pack_size: 25 } },
      { sku: "BOX-4030", reorderPoint: "80", name: "40×30×30 سم", price: "3.20", attributes: { size: "40×30×30", pack_size: 25 } },
    ],
  },
  {
    name: "شريط تغليف شفاف 48مم",
    category: "مواد التغليف",
    unit: "box",
    price: "38.00",
    cost: "24.00",
    attributes: { manufacturer: "مصنع الريادة للتغليف", part_number: "TP-48-100", storage: "ambient" },
    variants: [{ sku: "TAPE-48", reorderPoint: "50", attributes: { pack_size: 36 } }],
  },
  {
    name: "لفافة تغليف مطاطي (ستريتش)",
    category: "مواد التغليف",
    unit: "kg",
    price: "9.75",
    cost: "6.40",
    attributes: { manufacturer: "شركة البولي الحديثة", part_number: "SF-23", storage: "ambient" },
    variants: [{ sku: "FILM-23", reorderPoint: "60", attributes: { size: "23 ميكرون" } }],
  },
  {
    name: "طبلية خشبية 120×100",
    category: "معدات المستودع",
    unit: "pallet",
    price: "55.00",
    cost: "38.00",
    attributes: { manufacturer: "ورشة الأخشاب الوطنية", storage: "dry" },
    variants: [{ sku: "PLT-1210", reorderPoint: "10", attributes: { size: "120×100" } }],
  },
  {
    name: "قفازات عمل مقاومة للقطع",
    category: "معدات السلامة",
    unit: "box",
    price: "120.00",
    cost: "78.00",
    attributes: { manufacturer: "درع للسلامة المهنية", part_number: "CR-5", storage: "dry" },
    variants: [
      { sku: "GLV-M", reorderPoint: "10", name: "مقاس وسط", attributes: { size: "وسط", pack_size: 12 } },
      { sku: "GLV-L", reorderPoint: "30", name: "مقاس كبير", attributes: { size: "كبير", pack_size: 12 } },
    ],
  },
  {
    name: "خوذة أمان",
    category: "معدات السلامة",
    unit: "piece",
    price: "35.00",
    cost: "21.00",
    attributes: { manufacturer: "درع للسلامة المهنية", warranty_months: 12, storage: "dry" },
    variants: [
      { sku: "HLM-W", reorderPoint: "15", name: "أبيض", attributes: { color: "أبيض" } },
      { sku: "HLM-Y", reorderPoint: "40", name: "أصفر", attributes: { color: "أصفر" } },
    ],
  },
  {
    name: "سترة عاكسة",
    category: "معدات السلامة",
    unit: "piece",
    price: "22.00",
    cost: "12.50",
    attributes: { manufacturer: "درع للسلامة المهنية", storage: "dry" },
    variants: [
      { sku: "VST-L", reorderPoint: "20", name: "مقاس كبير", attributes: { size: "كبير", color: "أصفر فسفوري" } },
      { sku: "VST-XL", reorderPoint: "20", name: "مقاس كبير جداً", attributes: { size: "كبير جداً", color: "أصفر فسفوري" } },
    ],
  },
  {
    name: "ملصقات حرارية 100×150",
    category: "مستلزمات الطباعة",
    unit: "box",
    price: "65.00",
    cost: "41.00",
    attributes: { manufacturer: "ملصقات الشرق", part_number: "TL-100150", storage: "dry" },
    variants: [{ sku: "LBL-100150", reorderPoint: "15", attributes: { size: "100×150 مم", pack_size: 500 } }],
  },
  {
    name: "قاطعة كرتون 18مم",
    category: "أدوات",
    unit: "piece",
    price: "14.00",
    cost: "7.20",
    attributes: { manufacturer: "أدوات المحترف", warranty_months: 6, storage: "ambient" },
    variants: [{ sku: "CUT-18", reorderPoint: "20" }],
  },
  {
    // تتبع بالتشغيلة والصلاحية: يُستلم بدفعتين ويُصرف من الأقدم
    name: "لاصق صناعي سريع الجفاف",
    category: "مواد كيميائية",
    unit: "liter",
    price: "48.00",
    cost: "31.00",
    attributes: { manufacturer: "كيماويات الخليج", part_number: "GL-5", storage: "hazmat" },
    trackLot: true,
    variants: [{ sku: "GLUE-5L", name: "عبوة 5 لتر", reorderPoint: "12", attributes: { pack_size: 1 } }],
  },
  {
    // تتبع تسلسلي: كل جهاز برقمه
    name: "ماسح باركود لاسلكي",
    category: "أجهزة",
    unit: "piece",
    price: "420.00",
    cost: "290.00",
    attributes: { manufacturer: "تقنيات المسح", warranty_months: 24, storage: "dry" },
    trackSerial: true,
    variants: [{ sku: "SCN-BT", reorderPoint: "2" }],
  },
];

/** دفعات اللاصق (تشغيلة + صلاحية) والأجهزة التسلسلية. */
const LOTS: readonly [string, string, string][] = [
  ["GL-2026-07", "2027-07-31", "10"],
  ["GL-2026-11", "2027-11-30", "8"],
];
const SERIALS: readonly string[] = ["SCN-0001", "SCN-0002", "SCN-0003"];

/** شجرة مواقع المستودع التجريبي (مصدر واحد للبذر ولعرض الصفحة العامة). */
export const DEMO_LOCATIONS = {
  MAIN: { code: "MAIN", name: "المستودع الرئيسي", path: "MAIN" },
  RCV: { code: "RCV", name: "منطقة الاستلام", path: "MAIN/RCV" },
  A: { code: "A", name: "الممر A", path: "MAIN/A" },
  A1: { code: "A1", name: "رف A1", path: "MAIN/A/A1" },
  A2: { code: "A2", name: "رف A2", path: "MAIN/A/A2" },
  BIN: { code: "A1-01", name: "خانة الأجهزة", path: "MAIN/A/A1/A1-01" },
  QRN: { code: "QRN", name: "منطقة الحجر والفحص", path: "MAIN/QRN" },
  DMG: { code: "DMG", name: "منطقة التالف", path: "MAIN/DMG" },
  STG: { code: "STG", name: "منطقة الشحن", path: "MAIN/STG" },
  A0: { code: "A0", name: "رف الالتقاط السريع", path: "MAIN/A/A0" },
  Z: { code: "Z", name: "الممر الخلفي Z", path: "MAIN/Z" },
  Z1: { code: "Z1", name: "رف Z1", path: "MAIN/Z/Z1" },
  BR: { code: "BR", name: "مستودع الفرع", path: "BR" },
  B1: { code: "B1", name: "رف B1", path: "BR/B1" },
} as const;

/** كتالوج المستودع التجريبي بصيغة المطابقة الصوتية/المسح (المعرّف = الرمز، لعرض الصفحة العامة دون قاعدة بيانات). */
export function demoShowcaseCatalog() {
  let index = 1;
  const variants = PRODUCTS.flatMap((p) =>
    p.variants.map((v) => ({
      id: v.sku,
      sku: v.sku,
      label: `${p.name} ${v.name ?? ""}`.trim(),
      barcode: demoBarcode(index++),
      price: v.price ?? p.price,
      reorderPoint: v.reorderPoint,
    })),
  );
  const locations = Object.values(DEMO_LOCATIONS).map((l) => ({ id: l.code, code: l.code, path: l.path, name: l.name }));
  return { variants, locations };
}

/** حركات واقعية: استلام في منطقة الاستلام، ترحيل إلى الرفوف، صرف للعملاء، وجرد واحد. */
const RECEIPTS: readonly [string, string, string][] = [
  ["BOX-6040", "400", "PO-1001"],
  ["BOX-4030", "250", "PO-1001"],
  ["TAPE-48", "60", "PO-1002"],
  ["FILM-23", "180.5", "PO-1002"],
  ["PLT-1210", "40", "PO-1003"],
  ["GLV-M", "30", "PO-1004"],
  ["GLV-L", "24", "PO-1004"],
  ["HLM-W", "50", "PO-1004"],
  ["HLM-Y", "35", "PO-1004"],
  ["VST-L", "80", "PO-1004"],
  ["VST-XL", "60", "PO-1004"],
  ["LBL-100150", "45", "PO-1005"],
  ["CUT-18", "70", "PO-1005"],
];

const PUTAWAY: readonly [string, "A1" | "A2", string][] = [
  ["BOX-6040", "A1", "300"],
  ["BOX-4030", "A1", "200"],
  ["TAPE-48", "A1", "48"],
  ["FILM-23", "A2", "150"],
  ["GLV-M", "A2", "24"],
  ["GLV-L", "A2", "20"],
  ["HLM-W", "A2", "40"],
  ["HLM-Y", "A2", "30"],
  ["VST-L", "A1", "70"],
  ["VST-XL", "A1", "50"],
  ["LBL-100150", "A2", "40"],
  ["CUT-18", "A1", "60"],
];

const ISSUES: readonly [string, "A1" | "A2", string, string][] = [
  ["BOX-6040", "A1", "120", "SO-2001"],
  ["BOX-4030", "A1", "45", "SO-2001"],
  ["TAPE-48", "A1", "12", "SO-2002"],
  ["FILM-23", "A2", "42.25", "SO-2002"],
  ["GLV-M", "A2", "6", "SO-2003"],
  ["HLM-W", "A2", "8", "SO-2003"],
  ["VST-L", "A1", "15", "SO-2004"],
  ["LBL-100150", "A2", "9", "SO-2005"],
  ["CUT-18", "A1", "14", "SO-2005"],
  ["BOX-6040", "A1", "60", "SO-2006"],
];

export interface DemoSeedResult {
  locations: number;
  products: number;
  variants: number;
  movements: number;
}

export function demoBarcode(index: number): string {
  return completeEan13(`20${String(1_000_000_000 + index)}`);
}

/** يملأ متجراً فارغاً بمستودع تجريبي متكامل. يرفض إن كان في المتجر مواقع أو أصناف. */
export async function seedDemoWarehouse(db: Database, tenantId: string): Promise<DemoSeedResult> {
  return inSingleTransaction(db, async (tx) => {
    const existing = await withTenant(tx, tenantId, async (q) => {
      const { rows } = await q.query<{ n: number }>(
        `SELECT ((SELECT count(*) FROM stock_locations WHERE NOT is_virtual)
               + (SELECT count(*) FROM product_templates))::int AS n`,
      );
      return Number(rows[0]?.n ?? 0);
    });
    if (existing > 0) {
      throw new DomainError("VALIDATION", "البيانات التجريبية تُضاف لمتجر فارغ فقط (لا مواقع ولا أصناف)");
    }

    const L = DEMO_LOCATIONS;
    const main = await createLocation(tx, tenantId, { code: L.MAIN.code, name: L.MAIN.name, kind: "warehouse" });
    const rcv = await createLocation(tx, tenantId, { code: L.RCV.code, name: L.RCV.name, kind: "zone", parentId: main.id });
    const aisle = await createLocation(tx, tenantId, { code: L.A.code, name: L.A.name, kind: "zone", parentId: main.id });
    const shelves = {
      A1: await createLocation(tx, tenantId, { code: L.A1.code, name: L.A1.name, kind: "shelf", parentId: aisle.id }),
      A2: await createLocation(tx, tenantId, { code: L.A2.code, name: L.A2.name, kind: "shelf", parentId: aisle.id }),
    };
    // خانة صغيرة للأجهزة الثمينة على الرف A1
    const bin = await createLocation(tx, tenantId, { code: L.BIN.code, name: L.BIN.name, kind: "bin", parentId: shelves.A1.id });

    const variantIds = new Map<string, string>();
    let barcodeIndex = 1;
    for (const p of PRODUCTS) {
      const template = await createProductTemplate(tx, tenantId, {
        sector: EDITION.sector,
        name: p.name,
        category: p.category,
        unit: p.unit,
        basePrice: p.price,
        baseCost: p.cost,
        attributes: p.attributes,
        trackLot: p.trackLot,
        trackSerial: p.trackSerial,
      });
      for (const v of p.variants) {
        const variant = await createProductVariant(tx, tenantId, {
          templateId: template.id,
          sku: v.sku,
          name: v.name,
          price: v.price,
          barcode: demoBarcode(barcodeIndex++),
          reorderPoint: v.reorderPoint,
          attributes: v.attributes ?? {},
        });
        variantIds.set(v.sku, variant.id);
      }
    }
    const id = (sku: string) => {
      const v = variantIds.get(sku);
      if (!v) throw new Error(`demo seed: unknown sku ${sku}`);
      return v;
    };

    // تاريخ واقعي: الاستلامات موزّعة على الأسابيع الثلاثة الماضية، والترحيل في اليوم التالي، والصرف على الأيام الأخيرة
    // (ليظهر منحنى «نبض المستودع» كمستودع يعمل فعلاً، لا كل شيء في لحظة واحدة). الترتيب الزمني يحفظ تسلسل الدفتر.
    const ago = (days: number, hour: number) => new Date(Date.now() - days * 86_400_000 - hour * 3_600_000);
    let movements = 0;
    for (const [i, [sku, quantity, reference]] of RECEIPTS.entries()) {
      await receiveStock(tx, tenantId, { variantId: id(sku), locationId: rcv.id, quantity, reference, actor: "بيانات تجريبية", occurredAt: ago(20 - Math.floor(i * 1.3), 6) });
      movements++;
    }
    for (const [i, [sku, shelf, quantity]] of PUTAWAY.entries()) {
      await transferStock(tx, tenantId, {
        occurredAt: ago(19 - Math.floor(i * 1.3), 3),
        variantId: id(sku),
        fromLocationId: rcv.id,
        toLocationId: shelves[shelf].id,
        quantity,
        reference: "ترحيل للرفوف",
        actor: "بيانات تجريبية",
      });
      movements++;
    }
    for (const [i, [sku, shelf, quantity, reference]] of ISSUES.entries()) {
      await issueStock(tx, tenantId, { variantId: id(sku), locationId: shelves[shelf].id, quantity, reference, actor: "بيانات تجريبية", occurredAt: ago(Math.max(1, 13 - i * 1.4), 2) });
      movements++;
    }
    // جرد: عُدّت سترات XL على الرف فوُجدت 49 بدل 50 → فرق تسوية واحد
    const count = await recordCount(tx, tenantId, {
      variantId: id("VST-XL"),
      locationId: shelves.A1.id,
      counted: "49",
      reference: "جرد دوري",
      actor: "بيانات تجريبية",
    });
    if (count) movements++;

    // التشغيلات: استلام دفعتين، ترحيل الأقدم للرف، وصرف منها
    for (const [lotCode, expiresOn, quantity] of LOTS) {
      await receiveStock(tx, tenantId, { variantId: id("GLUE-5L"), locationId: rcv.id, quantity, lotCode, expiresOn, reference: "PO-1006", actor: "بيانات تجريبية" });
      movements++;
    }
    await transferStock(tx, tenantId, { variantId: id("GLUE-5L"), fromLocationId: rcv.id, toLocationId: shelves.A2.id, quantity: "10", lotCode: "GL-2026-07", expiresOn: "2027-07-31", reference: "ترحيل للرفوف", actor: "بيانات تجريبية" });
    await issueStock(tx, tenantId, { variantId: id("GLUE-5L"), locationId: shelves.A2.id, quantity: "7", lotCode: "GL-2026-07", expiresOn: "2027-07-31", reference: "SO-2007", actor: "بيانات تجريبية" });
    movements += 2;

    // الأجهزة التسلسلية: استلام 3 إلى الخانة، وصرف جهاز واحد
    for (const serialNumber of SERIALS) {
      await receiveStock(tx, tenantId, { variantId: id("SCN-BT"), locationId: bin.id, quantity: "1", serialNumber, reference: "PO-1007", actor: "بيانات تجريبية" });
      movements++;
    }
    await issueStock(tx, tenantId, { variantId: id("SCN-BT"), locationId: bin.id, quantity: "1", serialNumber: "SCN-0002", reference: "SO-2008", actor: "بيانات تجريبية" });
    movements++;

    // ═══ منظومة المستودعات: كل ميزة بمثال حي ═══
    // الحجر والتالف (محجوران: لا يُصرف منهما)، ومستودع فرع، وسعات للرفوف
    const qrn = await createLocation(tx, tenantId, { code: L.QRN.code, name: L.QRN.name, kind: "zone", parentId: main.id });
    const dmg = await createLocation(tx, tenantId, { code: L.DMG.code, name: L.DMG.name, kind: "zone", parentId: main.id });
    await setLocationHold(tx, tenantId, qrn.id, { onHold: true, reason: "حجر المرتجعات والفحص" });
    await setLocationHold(tx, tenantId, dmg.id, { onHold: true, reason: "بضاعة تالفة" });
    const branch = await createLocation(tx, tenantId, { code: L.BR.code, name: L.BR.name, kind: "warehouse" });
    const b1 = await createLocation(tx, tenantId, { code: L.B1.code, name: L.B1.name, kind: "shelf", parentId: branch.id });
    await setLocationCapacity(tx, tenantId, shelves.A1.id, 600);
    await setLocationCapacity(tx, tenantId, shelves.A2.id, 400);
    await setLocationCapacity(tx, tenantId, bin.id, 20);

    // طقم سلامة: خوذة + زوج قفازات، وتجميع 4 أطقم على الرف A2 (عملية ذرية واحدة)
    const kitT = await createProductTemplate(tx, tenantId, { sector: EDITION.sector, name: "طقم سلامة للزوار", category: "معدات السلامة", unit: "set", isKit: true, basePrice: 150, baseCost: 99 });
    const kit = await createProductVariant(tx, tenantId, { templateId: kitT.id, sku: "KIT-SAFE", barcode: demoBarcode(barcodeIndex++), reorderPoint: 2 });
    await setKitComponent(tx, tenantId, kit.id, id("HLM-Y"), 1);
    await setKitComponent(tx, tenantId, kit.id, id("GLV-M"), 1);
    await assembleKit(tx, tenantId, { kitVariantId: kit.id, quantity: 4, sourceLocationId: shelves.A2.id, targetLocationId: shelves.A2.id, reference: "ASM-001", actor: "بيانات تجريبية" });
    movements += 3;

    // أمر استلام مفتوح: وصل 100 من 120 كرتوناً (فرق −20)، والطبليات لم تصل بعد
    const po = await createReceivingOrder(tx, tenantId, {
      reference: "PO-2001",
      supplier: "مصنع الريادة للتغليف",
      lines: [
        { variantId: id("BOX-4030"), expectedQty: 120 },
        { variantId: id("PLT-1210"), expectedQty: 20 },
      ],
    });
    await receiveAgainstOrder(tx, tenantId, { orderId: po.id, variantId: id("BOX-4030"), locationId: rcv.id, quantity: 100, actor: "بيانات تجريبية" });
    movements++;

    // حجز لطلب عميل، وقائمة تجهيز FEFO له بمسار مرتب
    await createReservation(tx, tenantId, { variantId: id("HLM-W"), quantity: 10, orderRef: "SO-5001", customer: "شركة البناء الحديث" });
    await createPickList(tx, tenantId, { reference: "PK-1001", orderRef: "SO-5001", policy: "fefo", lines: [{ variantId: id("HLM-W"), quantity: 10 }] });

    // شحنة إلى مستودع الفرع ما زالت «في الطريق»
    await shipTransfer(tx, tenantId, {
      reference: "TR-1001",
      toLocationId: b1.id,
      lines: [{ variantId: id("VST-L"), fromLocationId: shelves.A1.id, quantity: 20 }],
      actor: "بيانات تجريبية",
    });
    movements++;

    // جرد دوري مجدول للرف A2، ومرتجع عميل ينتظر الفرز
    await createCycleCount(tx, tenantId, { reference: "CC-1001", locationId: shelves.A2.id });
    await createRma(tx, tenantId, {
      reference: "RMA-1001",
      customer: "مؤسسة الشحن السريع",
      reason: "كمية زائدة وتلف أثناء النقل",
      lines: [
        { variantId: id("BOX-6040"), quantity: 5 },
        { variantId: id("CUT-18"), quantity: 2 },
      ],
    });

    // ═══ العمليات المؤسسية: كل ميزة بمثال حي (الأوقات نسبية للحظة البذر) ═══
    const me = await withTenant(tx, tenantId, async (q) => (await q.query<{ u: string | null }>("SELECT app.current_user_id() AS u")).rows[0]?.u ?? "demo");
    // منطقة الشحن: وجهة العبور المباشر
    await createLocation(tx, tenantId, { code: L.STG.code, name: L.STG.name, kind: "zone", parentId: main.id });
    // رف أمامي فارغ: تحسين المواقع يقترح نقل الأسرع حركة إليه
    await createLocation(tx, tenantId, { code: L.A0.code, name: L.A0.name, kind: "shelf", parentId: aisle.id });
    const zAisle = await createLocation(tx, tenantId, { code: L.Z.code, name: L.Z.name, kind: "zone", parentId: main.id });
    const z1 = await createLocation(tx, tenantId, { code: L.Z1.code, name: L.Z1.name, kind: "shelf", parentId: zAisle.id });

    // صنف سريع الحركة في الممر الخلفي Z (تحسين المواقع يقترح نقله للأمام)
    await transferStock(tx, tenantId, { variantId: id("BOX-6040"), fromLocationId: rcv.id, toLocationId: z1.id, quantity: "100", reference: "ترحيل للرفوف", actor: "بيانات تجريبية" });
    movements++;

    // طبلية برقم SSCC في منطقة الاستلام تنتظر التسكين
    const pallet = await createLpn(tx, tenantId, { parentLocationId: rcv.id, type: "pallet" });
    await transferStock(tx, tenantId, { variantId: id("BOX-4030"), fromLocationId: rcv.id, toLocationId: pallet.id, quantity: "50", reference: "تجميع على طبلية", actor: "بيانات تجريبية" });
    movements++;

    // وحدات قياس: كرتون شريط لاصق 36 لفة بباركود GTIN-14، ورزمة كراتين 25
    const tapeEan = demoBarcode(3).slice(0, 12);
    await addUom(tx, tenantId, { variantId: id("TAPE-48"), uom: "case", label: "كرتون", factor: 36, barcode: `1${tapeEan}${gtinCheckDigit(`1${tapeEan}`)}` });
    await addUom(tx, tenantId, { variantId: id("BOX-6040"), uom: "inner", label: "رزمة", factor: 25 });

    // مهام منجزة (إنتاجية) ومهمة تعبئة مفتوحة لرف تجهيز تحت حده الأدنى
    const moveTask = await createTask(tx, tenantId, { kind: "putaway", priority: 3, variantId: id("HLM-Y"), fromLocationId: rcv.id, toLocationId: shelves.A2.id, quantity: "5", note: "تسكين من الاستلام" });
    await startTask(tx, tenantId, moveTask.id, me);
    await completeTask(tx, tenantId, moveTask.id, me);
    const countTask = await createTask(tx, tenantId, { kind: "count", priority: 6, reference: "CC-1001", note: "جرد الرف A2" });
    await completeTask(tx, tenantId, countTask.id, me);
    movements++;
    await setReplenishmentRule(tx, tenantId, { variantId: id("GLV-M"), pickLocationId: shelves.A2.id, minQty: 20, maxQty: 40 });
    await setReplenishmentRule(tx, tenantId, { variantId: id("HLM-Y"), pickLocationId: shelves.A2.id, minQty: 10, maxQty: 40 });
    await generateReplenishmentTasks(tx, tenantId);

    // شركات نقل (جدول أسعار)
    const eco = await createCarrier(tx, tenantId, { code: "ECO", name: "الشحن الاقتصادي", baseRate: 12, perKg: 2, transitDays: 4 });
    await createCarrier(tx, tenantId, { code: "FAST", name: "النقل السريع", baseRate: 22, perKg: 3.5, transitDays: 1, trackingUrl: "https://track.example.com/{tracking}" });

    // طلبان في موجة دفعة واحدة: الأول جُهِّز وغُلِّف وبوليصته جاهزة، والثاني ما زال في المسار
    await createReservation(tx, tenantId, { variantId: id("TAPE-48"), quantity: 4, orderRef: "SO-5002", customer: "متاجر الواحة" });
    await createReservation(tx, tenantId, { variantId: id("CUT-18"), quantity: 2, orderRef: "SO-5002" });
    await createReservation(tx, tenantId, { variantId: id("BOX-4030"), quantity: 10, orderRef: "SO-5003", customer: "مطبعة النور" });
    const wave = await createWave(tx, tenantId, { reference: "WV-1001", strategy: "batch", policy: "fefo", orderRefs: ["SO-5002", "SO-5003"] });
    const route = (await listWaves(tx, tenantId)).find((w) => w.id === wave.id)?.stops ?? [];
    for (const stop of route.filter((x) => x.orderRef === "SO-5002")) {
      await confirmPickLine(tx, tenantId, stop.lineId, "بيانات تجريبية");
      movements++;
    }
    const carton = await openPackage(tx, tenantId, { orderRef: "SO-5002", carton: "M" });
    await packItem(tx, tenantId, { packageId: carton.id, variantId: id("TAPE-48"), quantity: 4 });
    await packItem(tx, tenantId, { packageId: carton.id, variantId: id("CUT-18"), quantity: 2 });
    await sealPackage(tx, tenantId, { packageId: carton.id, weightKg: 2.4, lengthCm: 40, widthCm: 30, heightCm: 20 });
    const labelled = await createOutboundShipment(tx, tenantId, { orderRef: "SO-5002", carrierId: eco.id, shipTo: { name: "متاجر الواحة", city: "الرياض", phone: "0500000000" } });

    // طلب ثالث اكتملت دورته كاملة: تجهيز → تغليف → بوليصة → غادر الرصيف
    await createReservation(tx, tenantId, { variantId: id("VST-XL"), quantity: 5, orderRef: "SO-5004", customer: "مقاولات الأفق" });
    const pk = await createPickList(tx, tenantId, { reference: "PK-1002", orderRef: "SO-5004", policy: "fifo", lines: [{ variantId: id("VST-XL"), quantity: 5 }] });
    const pkLines = (await listPickLists(tx, tenantId)).find((l) => l.id === pk.id)?.lines ?? [];
    for (const line of pkLines) {
      await confirmPickLine(tx, tenantId, line.id, "بيانات تجريبية");
      movements++;
    }
    const box2 = await openPackage(tx, tenantId, { orderRef: "SO-5004", carton: "L" });
    await packItem(tx, tenantId, { packageId: box2.id, variantId: id("VST-XL"), quantity: 5 });
    await sealPackage(tx, tenantId, { packageId: box2.id, weightKg: 3.1, lengthCm: 60, widthCm: 40, heightCm: 20 });
    const gone = await createOutboundShipment(tx, tenantId, { orderRef: "SO-5004", carrierId: eco.id, shipTo: { name: "مقاولات الأفق", city: "جدة" } });
    await dispatchShipment(tx, tenantId, gone.id);

    // أرصفة ومواعيد اليوم: شاحنة على الرصيف (PO-2001)، وأخرى قادمة، وتحميل البوليصة الجاهزة
    const d1 = await createDockDoor(tx, tenantId, { code: "D1", name: "رصيف الوارد 1", direction: "inbound" });
    const d2 = await createDockDoor(tx, tenantId, { code: "D2", name: "رصيف الصادر", direction: "outbound" });
    const d3 = await createDockDoor(tx, tenantId, { code: "D3", name: "رصيف مزدوج", direction: "both" });
    const now = Date.now();
    const at = (minutes: number) => new Date(Math.floor((now + minutes * 60_000) / 300_000) * 300_000);
    const truck = await scheduleAppointment(tx, tenantId, { reference: "AP-1001", doorId: d1.id, direction: "inbound", startsAt: at(-10), durationMinutes: 90, carrier: "مصنع الريادة للتغليف", vehicle: "د ر ص 4821", receivingOrderId: po.id });
    await advanceAppointment(tx, tenantId, truck.id, "arrived");
    await advanceAppointment(tx, tenantId, truck.id, "at_door");
    await scheduleAppointment(tx, tenantId, { reference: "AP-1002", doorId: d3.id, direction: "inbound", startsAt: at(120), durationMinutes: 60, carrier: "مورد معدات السلامة" });
    await scheduleAppointment(tx, tenantId, { reference: "AP-1003", doorId: d2.id, direction: "outbound", startsAt: at(45), durationMinutes: 30, carrier: "الشحن الاقتصادي", shipmentId: labelled.id });

    // فرصة عبور مباشر: طلب ينتظر طبليات ما زالت في أمر الاستلام المفتوح PO-2001
    await createReservation(tx, tenantId, { variantId: id("PLT-1210"), quantity: 8, orderRef: "SO-5005", customer: "مستودعات الشمال" });

    // فوترة 3PL: عميل يملك منتجات الشريط والكراتين في المستودع
    const client = await createClient(tx, tenantId, { code: "ALW", name: "متاجر الواحة" });
    await setBillingRates(tx, tenantId, client.id, { storageUnitDay: 0.05, perReceiptLine: 2, perPickLine: 1.5, perPackage: 3 });
    const owned = await withTenant(tx, tenantId, async (q) =>
      (await q.query<{ template_id: string }>("SELECT DISTINCT template_id FROM product_variants WHERE sku = ANY ($1::text[])", [["TAPE-48", "BOX-6040", "BOX-4030"]])).rows,
    );
    for (const o of owned) await assignTemplateToClient(tx, tenantId, o.template_id, client.id);

    return { locations: 15, products: PRODUCTS.length + 1, variants: variantIds.size + 1, movements };
  });
}
