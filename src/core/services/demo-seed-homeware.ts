// بيانات تجريبية جاهزة لمتجر قطع وأدوات منزلية وكهربائيات صغيرة («منزلي»).
// تمر كلها عبر الخدمات نفسها (RLS + الدفتر بالقيد المزدوج) في معاملة واحدة ذرية:
// إما أن تُنشأ كاملة ومتوازنة، أو لا يُنشأ شيء. الباركودات من نطاق GS1 الداخلي (يبدأ بـ 2).
// المصدر نفسه يغذّي معرض الصفحة العامة (HOMEWARE_SHOWCASE) — فكل سعر ولون يراه الزائر موجود فعلاً في المتجر التجريبي.
import { DomainError } from "../db/errors";
import { inSingleTransaction, withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import { createProductTemplate, createProductVariant } from "./catalog";
import { createReservation, setLocationCapacity, setLocationHold } from "./controls";
import { createRma } from "./inbound";
import { issueStock, receiveStock, recordCount, transferStock } from "./inventory";
import { assembleKit, disassembleKit, setKitComponent } from "./kits";
import { addUom } from "./lpn";
import { adjustPrices } from "./catalog-board";
import { createLocation } from "./locations";
import { createCycleCount, shipTransfer } from "./operations";
import { demoBarcode, type DemoSeedResult } from "./demo-seed";
import type { ShowcaseItem, ShowcaseShape } from "../showroom";

const SECTOR = "homeware" as const;
const ACTOR = "بيانات تجريبية";


interface HomeVariant {
  sku: string;
  name: string;
  color: string;
  /** لون العرض (hex) للمشهد ثلاثي الأبعاد والبطاقات. */
  swatch: string;
  capacity?: string;
  price?: string;
  reorderPoint: string;
}

interface HomeProduct {
  name: string;
  category: string;
  unit: "piece" | "set" | "box" | "carton";
  price: string;
  cost: string;
  /** شكل القطعة في المعرض ثلاثي الأبعاد؛ بلا شكل = لا تظهر في المعرض (تبقى في الكتالوج). */
  shape?: ShowcaseShape;
  attributes: Record<string, unknown>;
  /** وحدات قياس إضافية: [الرمز، الاسم، المعامل] مثل علبة 6 وكرتونة 24. */
  uoms?: readonly [string, string, number][];
  trackSerial?: boolean;
  trackLot?: boolean;
  variants: HomeVariant[];
}

export const HOMEWARE_PRODUCTS: readonly HomeProduct[] = [
  {
    name: "طنجرة جرانيت بغطاء زجاجي",
    category: "المطبخ › أواني الطبخ",
    unit: "piece",
    price: "149.00",
    cost: "92.00",
    shape: "pot",
    attributes: { material: "ألمنيوم مطلي جرانيت", room: "kitchen", brand: "دار الطهي", warranty_months: 12 },
    variants: [
      { sku: "POT-24-BLK", name: "24 سم أسود", color: "أسود", swatch: "#2b2a2e", capacity: "24 سم", reorderPoint: "6" },
      { sku: "POT-28-BLK", name: "28 سم أسود", color: "أسود", swatch: "#2b2a2e", capacity: "28 سم", price: "179.00", reorderPoint: "4" },
      { sku: "POT-24-BEG", name: "24 سم بيج", color: "بيج", swatch: "#d9c3a5", capacity: "24 سم", reorderPoint: "4" },
    ],
  },
  {
    name: "مقلاة غير لاصقة",
    category: "المطبخ › أواني الطبخ",
    unit: "piece",
    price: "89.00",
    cost: "51.00",
    shape: "pan",
    attributes: { material: "ألمنيوم بطبقة سيراميك", room: "kitchen", brand: "دار الطهي", warranty_months: 12 },
    variants: [{ sku: "PAN-28-GRY", name: "28 سم رمادي", color: "رمادي", swatch: "#6b6f76", capacity: "28 سم", reorderPoint: "5" }],
  },
  {
    name: "صحن عشاء بورسلين بحافة ذهبية",
    category: "المطبخ › أدوات التقديم",
    unit: "piece",
    price: "18.00",
    cost: "9.50",
    shape: "plate",
    attributes: { material: "بورسلين", is_fragile: true, room: "kitchen", brand: "بورسلين الشرق" },
    uoms: [["case", "كرتونة", 24]],
    variants: [{ sku: "PLT-DIN-WHT", name: "27 سم أبيض", color: "أبيض بحافة ذهبية", swatch: "#f7f3ec", capacity: "27 سم", reorderPoint: "24" }],
  },
  {
    name: "صحن شوربة بورسلين",
    category: "المطبخ › أدوات التقديم",
    unit: "piece",
    price: "15.00",
    cost: "7.80",
    shape: "plate",
    attributes: { material: "بورسلين", is_fragile: true, room: "kitchen", brand: "بورسلين الشرق" },
    variants: [{ sku: "PLT-SOUP-WHT", name: "22 سم أبيض", color: "أبيض بحافة ذهبية", swatch: "#f7f3ec", capacity: "22 سم", reorderPoint: "24" }],
  },
  {
    name: "كوب شاي مع صحن",
    category: "المطبخ › أدوات التقديم",
    unit: "piece",
    price: "12.00",
    cost: "6.10",
    shape: "cup",
    attributes: { material: "بورسلين", is_fragile: true, room: "kitchen", brand: "بورسلين الشرق" },
    variants: [{ sku: "CUP-TEA-WHT", name: "200 مل أبيض", color: "أبيض بحافة ذهبية", swatch: "#f7f3ec", capacity: "200 مل", reorderPoint: "24" }],
  },
  {
    name: "علبة حفظ زجاجية بغطاء محكم",
    category: "المطبخ › حفظ وتخزين",
    unit: "piece",
    price: "24.00",
    cost: "13.00",
    shape: "jar",
    attributes: { material: "زجاج بوروسيليكات", is_fragile: true, room: "kitchen", brand: "حافظ" },
    variants: [
      { sku: "JAR-10", name: "1 لتر", color: "شفاف", swatch: "#cfe6ea", capacity: "1 لتر", reorderPoint: "20" },
      { sku: "JAR-15", name: "1.5 لتر", color: "شفاف", swatch: "#cfe6ea", capacity: "1.5 لتر", price: "29.00", reorderPoint: "12" },
    ],
  },
  {
    name: "مزهرية سيراميك مزججة",
    category: "الديكور",
    unit: "piece",
    price: "65.00",
    cost: "34.00",
    shape: "vase",
    attributes: { material: "سيراميك", is_fragile: true, room: "living", brand: "فخار الوادي" },
    variants: [
      { sku: "VAS-TRQ", name: "فيروزي", color: "فيروزي", swatch: "#3f9c9a", reorderPoint: "3" },
      { sku: "VAS-SND", name: "رملي", color: "رملي", swatch: "#c9a27a", reorderPoint: "3" },
    ],
  },
  {
    // كهربائيات صغيرة: كل جهاز برقمه التسلسلي وكفالته
    name: "غلاية كهربائية 1.7 لتر",
    category: "كهربائيات صغيرة",
    unit: "piece",
    price: "129.00",
    cost: "84.00",
    shape: "kettle",
    trackSerial: true,
    attributes: { material: "ستانلس ستيل", room: "appliance", brand: "بيتك إلكتريك", power_watts: 2200, warranty_months: 24 },
    variants: [
      { sku: "KET-17-SS", name: "ستانلس", color: "فضي", swatch: "#c9ced4", capacity: "1.7 لتر", reorderPoint: "2" },
      { sku: "KET-17-BLK", name: "أسود مطفي", color: "أسود", swatch: "#26262a", capacity: "1.7 لتر", price: "139.00", reorderPoint: "2" },
    ],
  },
  {
    name: "خلاط كهربائي بإبريق زجاجي",
    category: "كهربائيات صغيرة",
    unit: "piece",
    price: "219.00",
    cost: "146.00",
    shape: "blender",
    trackSerial: true,
    attributes: { material: "زجاج وبلاستيك خالٍ من BPA", room: "appliance", brand: "بيتك إلكتريك", power_watts: 600, warranty_months: 24 },
    variants: [{ sku: "BLD-600-WHT", name: "600 واط أبيض", color: "أبيض", swatch: "#eceae6", capacity: "1.5 لتر", reorderPoint: "2" }],
  },
  {
    // مستهلكات بتشغيلة وصلاحية: يُصرف الأقدم أولاً
    name: "منظف أواني مركّز",
    category: "أدوات التنظيف",
    unit: "piece",
    price: "11.50",
    cost: "6.20",
    shape: "jar",
    trackLot: true,
    attributes: { material: "سائل", room: "kitchen", brand: "لمعة", shelf_life_days: 730 },
    variants: [{ sku: "CLN-750", name: "750 مل ليمون", color: "أصفر", swatch: "#f2c94c", capacity: "750 مل", reorderPoint: "18" }],
  },
  // ── أدوات التقطيع: آلاف القطع الصغيرة بعلب وكراتين (الوحدة الأساسية قطعة) ──
  {
    name: "طقم سكاكين ستانلس 6 قطع",
    category: "المطبخ › أدوات التقطيع",
    unit: "set",
    price: "85.00",
    cost: "52.00",
    attributes: { material: "ستانلس ستيل", room: "kitchen", brand: "حدّ" },
    uoms: [["inner", "علبة", 6], ["case", "كرتونة", 24]],
    variants: [{ sku: "K-1042", name: "مقبض أسود", color: "أسود", swatch: "#2b2a2e", reorderPoint: "8" }],
  },
  {
    name: "لوح تقطيع خشب زان كبير",
    category: "المطبخ › أدوات التقطيع",
    unit: "piece",
    price: "40.00",
    cost: "21.00",
    attributes: { material: "خشب زان", room: "kitchen", brand: "حدّ" },
    uoms: [["case", "كرتونة", 12]],
    variants: [{ sku: "K-1057", name: "45×30 سم", color: "خشبي", swatch: "#b5835a", capacity: "45×30 سم", reorderPoint: "10" }],
  },
  {
    name: "مقص مطبخ متعدد الاستخدام",
    category: "المطبخ › أدوات التقطيع",
    unit: "piece",
    price: "19.50",
    cost: "10.00",
    attributes: { material: "ستانلس ستيل", room: "kitchen", brand: "حدّ" },
    uoms: [["inner", "علبة", 12]],
    variants: [{ sku: "K-1061", name: "أحمر", color: "أحمر", swatch: "#b53a2f", reorderPoint: "12" }],
  },
  {
    name: "مبشرة ستانلس 4 أوجه",
    category: "المطبخ › أدوات التقطيع",
    unit: "piece",
    price: "17.50",
    cost: "8.40",
    attributes: { material: "ستانلس ستيل", room: "kitchen", brand: "حدّ" },
    uoms: [["case", "كرتونة", 36]],
    variants: [{ sku: "K-1073", name: "فضي", color: "فضي", swatch: "#c9ced4", reorderPoint: "15" }],
  },
  {
    name: "سكين خبز مسنن 20 سم",
    category: "المطبخ › أدوات التقطيع",
    unit: "piece",
    price: "27.00",
    cost: "14.50",
    attributes: { material: "ستانلس ستيل", room: "kitchen", brand: "حدّ" },
    uoms: [["inner", "علبة", 6]],
    variants: [{ sku: "K-1080", name: "مقبض خشبي", color: "خشبي", swatch: "#b5835a", reorderPoint: "4" }],
  },
  {
    name: "مسن سكاكين يدوي",
    category: "المطبخ › أدوات التقطيع",
    unit: "piece",
    price: "12.00",
    cost: "5.20",
    attributes: { material: "سيراميك وبلاستيك", room: "kitchen", brand: "حدّ" },
    uoms: [["case", "كرتونة", 48]],
    variants: [{ sku: "K-1088", name: "رمادي", color: "رمادي", swatch: "#6b6f76", reorderPoint: "20" }],
  },
  {
    name: "مصباح LED موفر 12 واط",
    category: "الإنارة",
    unit: "piece",
    price: "9.00",
    cost: "4.10",
    attributes: { material: "بلاستيك وألمنيوم", room: "living", brand: "نور", power_watts: 12, warranty_months: 12 },
    uoms: [["inner", "علبة", 10], ["case", "كرتونة", 100]],
    variants: [
      { sku: "LED-12-WW", name: "أبيض دافئ", color: "أبيض دافئ", swatch: "#f6d58e", reorderPoint: "40" },
      { sku: "LED-12-CW", name: "أبيض بارد", color: "أبيض بارد", swatch: "#e8f1fb", reorderPoint: "40" },
    ],
  },
  {
    name: "منشفة قطن مصري 70×140",
    category: "الحمامات",
    unit: "piece",
    price: "35.00",
    cost: "18.00",
    attributes: { material: "قطن مصري", room: "bathroom", brand: "نعومة" },
    variants: [
      { sku: "TWL-NVY", name: "كحلي", color: "كحلي", swatch: "#2f3e5c", reorderPoint: "10" },
      { sku: "TWL-WHT", name: "أبيض", color: "أبيض", swatch: "#f7f3ec", reorderPoint: "10" },
    ],
  },
];

/** طقم السفرة: 6 صحون عشاء + 6 صحون شوربة + 6 أكواب، يُجمَّع ويُفكَّك ذرياً. */
export const HOMEWARE_KIT = {
  sku: "SET-DIN18",
  name: "طقم سفرة بورسلين 18 قطعة",
  price: "289.00",
  cost: "141.00",
  components: [
    ["PLT-DIN-WHT", 6],
    ["PLT-SOUP-WHT", 6],
    ["CUP-TEA-WHT", 6],
  ] as const,
};

/** مواقع المتجر التجريبي: صالة عرض بأقسامها، مخزن كراتين، فحص وكسر، وفرع تصله بضاعة في الطريق. */
export const HOMEWARE_LOCATIONS = {
  MAIN: { code: "MAIN", name: "المتجر الرئيسي", path: "MAIN" },
  SHOW: { code: "SHOW", name: "صالة العرض", path: "MAIN/SHOW" },
  POTS: { code: "POTS", name: "رف الأواني والطناجر", path: "MAIN/SHOW/POTS" },
  DISH: { code: "DISH", name: "رف الصحون والأطقم", path: "MAIN/SHOW/DISH" },
  APPL: { code: "APPL", name: "قسم الأجهزة المنزلية", path: "MAIN/SHOW/APPL" },
  DECO: { code: "DECO", name: "ركن الديكور", path: "MAIN/SHOW/DECO" },
  CUT: { code: "CUT", name: "رف أدوات التقطيع", path: "MAIN/SHOW/CUT" },
  STORE: { code: "STORE", name: "مخزن الكراتين", path: "MAIN/STORE" },
  ST1: { code: "ST1", name: "رف المخزن 1", path: "MAIN/STORE/ST1" },
  RCV: { code: "RCV", name: "منطقة الاستلام", path: "MAIN/RCV" },
  QC: { code: "QC", name: "منطقة الفحص والكسر", path: "MAIN/QC" },
  BR: { code: "BR", name: "فرع العليا", path: "BR" },
  BR1: { code: "BR1", name: "صالة الفرع", path: "BR/BR1" },
} as const;

type ShelfKey = "POTS" | "DISH" | "APPL" | "DECO" | "CUT" | "ST1";

const RECEIPTS: readonly [string, string, string][] = [
  ["POT-24-BLK", "30", "PO-1001"],
  ["POT-28-BLK", "20", "PO-1001"],
  ["POT-24-BEG", "12", "PO-1001"],
  ["PAN-28-GRY", "25", "PO-1001"],
  ["PLT-DIN-WHT", "72", "PO-1002"],
  ["PLT-SOUP-WHT", "72", "PO-1002"],
  ["CUP-TEA-WHT", "72", "PO-1002"],
  ["JAR-10", "60", "PO-1003"],
  ["JAR-15", "40", "PO-1003"],
  ["VAS-TRQ", "8", "PO-1004"],
  ["VAS-SND", "6", "PO-1004"],
  ["K-1042", "24", "PO-1007"],
  ["K-1057", "48", "PO-1007"],
  ["K-1061", "12", "PO-1007"],
  ["K-1073", "72", "PO-1007"],
  ["K-1080", "6", "PO-1007"],
  ["K-1088", "120", "PO-1007"],
  ["LED-12-WW", "200", "PO-1008"],
  ["LED-12-CW", "100", "PO-1008"],
  ["TWL-NVY", "30", "PO-1009"],
  ["TWL-WHT", "30", "PO-1009"],
];

/** من الاستلام: جزء لصالة العرض والباقي في مخزن الكراتين. */
const PUTAWAY: readonly [string, ShelfKey, string][] = [
  ["POT-24-BLK", "POTS", "10"],
  ["POT-24-BLK", "ST1", "20"],
  ["POT-28-BLK", "POTS", "6"],
  ["POT-28-BLK", "ST1", "14"],
  ["POT-24-BEG", "POTS", "6"],
  ["POT-24-BEG", "ST1", "6"],
  ["PAN-28-GRY", "POTS", "10"],
  ["PAN-28-GRY", "ST1", "15"],
  ["PLT-DIN-WHT", "DISH", "72"],
  ["PLT-SOUP-WHT", "DISH", "72"],
  ["CUP-TEA-WHT", "DISH", "72"],
  ["JAR-10", "DISH", "20"],
  ["JAR-10", "ST1", "40"],
  ["JAR-15", "DISH", "15"],
  ["JAR-15", "ST1", "25"],
  ["VAS-TRQ", "DECO", "8"],
  ["VAS-SND", "DECO", "6"],
  ["K-1042", "CUT", "24"],
  ["K-1057", "CUT", "48"],
  ["K-1061", "CUT", "12"],
  ["K-1073", "CUT", "72"],
  ["K-1080", "CUT", "6"],
  ["K-1088", "CUT", "120"],
  ["LED-12-WW", "ST1", "200"],
  ["LED-12-CW", "ST1", "100"],
  ["TWL-NVY", "DECO", "30"],
  ["TWL-WHT", "DECO", "30"],
];

/** مبيعات الأيام الأخيرة من صالة العرض (بعضها ينزل دون حد الطلب عمداً لتظهر تنبيهات النقص). */
const SALES: readonly [string, ShelfKey, string, string][] = [
  ["POT-24-BLK", "POTS", "7", "INV-3001"],
  ["POT-28-BLK", "POTS", "2", "INV-3002"],
  ["PAN-28-GRY", "POTS", "6", "INV-3002"],
  ["JAR-10", "DISH", "12", "INV-3003"],
  ["JAR-15", "DISH", "5", "INV-3004"],
  ["VAS-TRQ", "DECO", "3", "INV-3005"],
  ["VAS-SND", "DECO", "4", "INV-3005"],
  // أدوات التقطيع: ليظهر «متوفر» و«منخفض» و«نفد» معاً كما في الصالة فعلاً
  ["K-1057", "CUT", "7", "INV-3009"],
  ["K-1061", "CUT", "3", "INV-3009"],
  ["K-1073", "CUT", "5", "INV-3010"],
  ["K-1080", "CUT", "6", "INV-3010"],
  ["K-1088", "CUT", "8", "INV-3011"],
  ["LED-12-WW", "ST1", "60", "INV-3012"],
  ["TWL-NVY", "DECO", "4", "INV-3013"],
];

/** تعديل أسعار تجريبي (رفع 8% بتقريب 0.05) — فيظهر السعر السابق مشطوباً في لوحة الأصناف. */
const PRICE_RAISE: readonly string[] = ["K-1042", "K-1057", "K-1073"];

/** أجهزة تسلسلية: [النسخة، الأرقام]. */
const SERIALS: readonly [string, readonly string[]][] = [
  ["KET-17-SS", ["KT-SS-0001", "KT-SS-0002", "KT-SS-0003", "KT-SS-0004"]],
  ["KET-17-BLK", ["KT-BK-0001", "KT-BK-0002"]],
  ["BLD-600-WHT", ["BL-6001", "BL-6002", "BL-6003"]],
];

const LOTS: readonly [string, string, string][] = [
  ["LM-2026-03", "2028-03-31", "24"],
  ["LM-2026-10", "2028-10-31", "36"],
];

/** بطاقات معرض الصفحة العامة: من نفس الكتالوج التجريبي (أسعار وألوان حقيقية). */
export function homewareShowcase(): ShowcaseItem[] {
  const items: ShowcaseItem[] = HOMEWARE_PRODUCTS.filter((p): p is HomeProduct & { shape: ShowcaseShape } => Boolean(p.shape) && !p.trackLot).map((p) => ({
    sku: p.variants[0]!.sku,
    name: p.name,
    category: p.category,
    price: p.variants[0]!.price ?? p.price,
    shape: p.shape,
    swatches: [...new Set(p.variants.map((v) => v.swatch))],
    colors: [...new Set(p.variants.map((v) => v.color))],
    serial: Boolean(p.trackSerial),
    warrantyMonths: typeof p.attributes.warranty_months === "number" ? p.attributes.warranty_months : null,
  }));
  items.push({
    sku: HOMEWARE_KIT.sku,
    name: HOMEWARE_KIT.name,
    category: "الأطقم",
    price: HOMEWARE_KIT.price,
    shape: "set",
    swatches: ["#f7f3ec"],
    colors: ["أبيض بحافة ذهبية"],
    serial: false,
    warrantyMonths: null,
  });
  return items;
}

/** يملأ متجراً فارغاً بمتجر أدوات منزلية تجريبي متكامل. يرفض إن كان في المتجر مواقع أو أصناف. */
export async function seedDemoHomeware(db: Database, tenantId: string): Promise<DemoSeedResult> {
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

    // ── المواقع ──
    const L = HOMEWARE_LOCATIONS;
    const loc = (key: keyof typeof L, kind: "warehouse" | "zone" | "shelf", parentId?: string) =>
      createLocation(tx, tenantId, { code: L[key].code, name: L[key].name, kind, parentId });
    const main = await loc("MAIN", "warehouse");
    const show = await loc("SHOW", "zone", main.id);
    const shelves: Record<ShelfKey, { id: string }> = {
      POTS: await loc("POTS", "shelf", show.id),
      DISH: await loc("DISH", "shelf", show.id),
      APPL: await loc("APPL", "shelf", show.id),
      DECO: await loc("DECO", "shelf", show.id),
      CUT: await loc("CUT", "shelf", show.id),
      ST1: { id: "" },
    };
    const store = await loc("STORE", "zone", main.id);
    shelves.ST1 = await loc("ST1", "shelf", store.id);
    const rcv = await loc("RCV", "zone", main.id);
    const qc = await loc("QC", "zone", main.id);
    const branch = await loc("BR", "warehouse");
    const br1 = await loc("BR1", "shelf", branch.id);
    await setLocationCapacity(tx, tenantId, shelves.DISH.id, 400);
    await setLocationCapacity(tx, tenantId, shelves.APPL.id, 30);

    // ── الكتالوج ──
    const variantIds = new Map<string, string>();
    let barcodeIndex = 1;
    for (const p of HOMEWARE_PRODUCTS) {
      const template = await createProductTemplate(tx, tenantId, {
        sector: SECTOR,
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
          attributes: { color: v.color, ...(v.capacity ? { capacity: v.capacity } : {}) },
        });
        variantIds.set(v.sku, variant.id);
        for (const [uom, label, factor] of p.uoms ?? []) {
          await addUom(tx, tenantId, { variantId: variant.id, uom, label, factor });
        }
      }
    }
    const id = (sku: string) => {
      const v = variantIds.get(sku);
      if (!v) throw new Error(`homeware demo seed: unknown sku ${sku}`);
      return v;
    };

    // ── الحركات: تاريخ واقعي على الأسابيع الثلاثة الماضية (الترتيب الزمني يحفظ تسلسل الدفتر) ──
    const ago = (days: number, hour: number) => new Date(Date.now() - days * 86_400_000 - hour * 3_600_000);
    for (const [i, [sku, quantity, reference]] of RECEIPTS.entries()) {
      await receiveStock(tx, tenantId, { variantId: id(sku), locationId: rcv.id, quantity, reference, actor: ACTOR, occurredAt: ago(20 - i, 7) });
    }
    for (const [i, [sku, shelf, quantity]] of PUTAWAY.entries()) {
      await transferStock(tx, tenantId, {
        variantId: id(sku),
        fromLocationId: rcv.id,
        toLocationId: shelves[shelf].id,
        quantity,
        reference: shelf === "ST1" ? "إلى مخزن الكراتين" : "ترتيب صالة العرض",
        actor: ACTOR,
        occurredAt: ago(19 - Math.floor(i * 0.6), 4),
      });
    }
    for (const [i, [sku, shelf, quantity, reference]] of SALES.entries()) {
      await issueStock(tx, tenantId, { variantId: id(sku), locationId: shelves[shelf].id, quantity, reference, actor: ACTOR, occurredAt: ago(Math.max(1, 9 - i * 1.2), 3) });
    }
    // جرد: عُدّت علب 1 لتر على رف الصحون فوُجدت 7 بدل 8 → فرق تسوية واحد
    await recordCount(tx, tenantId, { variantId: id("JAR-10"), locationId: shelves.DISH.id, counted: "7", reference: "جرد دوري", actor: ACTOR });

    // أجهزة تسلسلية بكفالة: استلام كل جهاز برقمه إلى قسم الأجهزة، وبيع جهازين
    for (const [sku, serials] of SERIALS) {
      for (const serialNumber of serials) {
        await receiveStock(tx, tenantId, { variantId: id(sku), locationId: shelves.APPL.id, quantity: "1", serialNumber, reference: "PO-1005", actor: ACTOR });
      }
    }
    await issueStock(tx, tenantId, { variantId: id("KET-17-SS"), locationId: shelves.APPL.id, quantity: "1", serialNumber: "KT-SS-0002", reference: "INV-3006", actor: ACTOR });
    await issueStock(tx, tenantId, { variantId: id("BLD-600-WHT"), locationId: shelves.APPL.id, quantity: "1", serialNumber: "BL-6001", reference: "INV-3007", actor: ACTOR });

    // مستهلكات بتشغيلتين وصلاحية: الأقدم للمخزن ثم يُصرف منها
    for (const [lotCode, expiresOn, quantity] of LOTS) {
      await receiveStock(tx, tenantId, { variantId: id("CLN-750"), locationId: rcv.id, quantity, lotCode, expiresOn, reference: "PO-1006", actor: ACTOR });
    }
    const [oldLot, oldExpiry] = LOTS[0]!;
    await transferStock(tx, tenantId, { variantId: id("CLN-750"), fromLocationId: rcv.id, toLocationId: shelves.ST1.id, quantity: "24", lotCode: oldLot, expiresOn: oldExpiry, reference: "إلى مخزن الكراتين", actor: ACTOR });
    await issueStock(tx, tenantId, { variantId: id("CLN-750"), locationId: shelves.ST1.id, quantity: "9", lotCode: oldLot, expiresOn: oldExpiry, reference: "INV-3008", actor: ACTOR });

    // طقم السفرة: تعريف المكونات، تجميع 4 أطقم على رف الصحون، ثم تفكيك طقم واحد (عرض لزبون أراد قطعاً منفردة)
    const kitTemplate = await createProductTemplate(tx, tenantId, {
      sector: SECTOR,
      name: HOMEWARE_KIT.name,
      category: "الأطقم",
      unit: "set",
      isKit: true,
      basePrice: HOMEWARE_KIT.price,
      baseCost: HOMEWARE_KIT.cost,
      attributes: { material: "بورسلين", is_fragile: true, room: "kitchen", brand: "بورسلين الشرق" },
    });
    const kit = await createProductVariant(tx, tenantId, {
      templateId: kitTemplate.id,
      sku: HOMEWARE_KIT.sku,
      barcode: demoBarcode(barcodeIndex++),
      reorderPoint: 2,
      attributes: { color: "أبيض بحافة ذهبية" },
    });
    variantIds.set(HOMEWARE_KIT.sku, kit.id);
    for (const [sku, qty] of HOMEWARE_KIT.components) await setKitComponent(tx, tenantId, kit.id, id(sku), qty);
    await assembleKit(tx, tenantId, { kitVariantId: kit.id, quantity: 4, sourceLocationId: shelves.DISH.id, targetLocationId: shelves.DISH.id, reference: "ASM-001", actor: ACTOR });
    await disassembleKit(tx, tenantId, { kitVariantId: kit.id, quantity: 1, sourceLocationId: shelves.DISH.id, targetLocationId: shelves.DISH.id, reference: "DSM-001", actor: ACTOR });

    // كسر: صحنا عشاء انكسرا في الصالة → منطقة الفحص والكسر، ثم تُحجر فلا يُباع منها
    await transferStock(tx, tenantId, { variantId: id("PLT-DIN-WHT"), fromLocationId: shelves.DISH.id, toLocationId: qc.id, quantity: "2", reference: "كسر في صالة العرض", actor: ACTOR });
    await setLocationHold(tx, tenantId, qc.id, { onHold: true, reason: "فحص المكسور والمرتجع" });

    // بضاعة في الطريق إلى فرع العليا (تُؤكَّد عند الاستلام من صفحة التحويلات)
    await shipTransfer(tx, tenantId, {
      reference: "TR-1001",
      toLocationId: br1.id,
      lines: [
        { variantId: id("POT-24-BLK"), fromLocationId: shelves.ST1.id, quantity: 6 },
        { variantId: id("JAR-15"), fromLocationId: shelves.ST1.id, quantity: 10 },
      ],
      actor: ACTOR,
    });

    // حجوزات زبائن: طلبات دفعوا عربونها وتنتظر التسليم
    await createReservation(tx, tenantId, { variantId: id("POT-28-BLK"), quantity: 2, orderRef: "SO-6001", customer: "أم خالد" });
    await createReservation(tx, tenantId, { variantId: kit.id, quantity: 1, orderRef: "SO-6002", customer: "مطعم البيت الشامي" });
    await createReservation(tx, tenantId, { variantId: id("KET-17-SS"), quantity: 1, orderRef: "SO-6003", customer: "عبدالله" });

    // جرد دوري مجدول لرف الأواني، ومرتجع زبون ينتظر الفرز
    await createCycleCount(tx, tenantId, { reference: "CC-1001", locationId: shelves.POTS.id });
    await createRma(tx, tenantId, {
      reference: "RMA-1001",
      customer: "أبو فهد",
      reason: "شرخ في المزهرية عند الاستلام",
      lines: [{ variantId: id("VAS-TRQ"), quantity: 1 }],
    });

    // تعديل أسعار جماعي (كما يفعله صاحب المحل من لوحة الأصناف): يُسجَّل في سجل الأسعار تلقائياً
    await adjustPrices(tx, tenantId, { variantIds: PRICE_RAISE.map(id), percent: 8, roundTo: 0.05, reason: "رفع موسمي 8%" });

    const counts = await withTenant(tx, tenantId, async (q) => {
      const { rows } = await q.query<{ locations: number; products: number; movements: number }>(
        `SELECT (SELECT count(*) FROM stock_locations WHERE NOT is_virtual)::int AS locations,
                (SELECT count(*) FROM product_templates)::int AS products,
                (SELECT count(*) FROM stock_movements)::int AS movements`,
      );
      return rows[0]!;
    });
    return { locations: counts.locations, products: counts.products, variants: variantIds.size, movements: counts.movements };
  });
}
