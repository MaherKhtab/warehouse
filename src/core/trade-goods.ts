// بضاعة تجريبية من كل مهنة: يمتلئ بها متجر الزبون بنقرة (services/demo-seed-trade.ts)، وتُعرض هي نفسها في صفحة مهنته العامة.
// كل خانة هنا موجودة في قالب المهنة وبقيمة يقبلها (test/trade-goods.test.ts). الأسعار بالليرة السورية الجديدة. لا علامات تجارية حقيقية.

export type GoodsValue = string | number | boolean | { length: number; width: number; height: number };
type Values = Readonly<Record<string, GoodsValue>>;

export interface GoodsVariant {
  /** خصائص النسخة: المقاس، اللون، السعة… */
  readonly a?: Values;
  readonly qty: number;
  /** حد إعادة الطلب: كمية أقل منه تظهر «ينقصك». */
  readonly min?: number;
  /** تشغيلات: رمزها، وأيام باقية على صلاحيتها، وكميتها (مجموعها = qty). */
  readonly lots?: readonly (readonly [code: string, daysLeft: number, qty: number])[];
  /** أرقام تسلسلية (عددها = qty). */
  readonly serials?: readonly string[];
}

export interface GoodsItem {
  readonly name: string;
  readonly category: string;
  readonly brand?: string;
  readonly unit?: string;
  readonly price: number;
  readonly cost: number;
  /** خصائص الصنف في قطاعه. */
  readonly a?: Values;
  /** خانات قالب المهنة. */
  readonly cf?: Values;
  /** مكانه بين أماكن المهنة، إن لم يكن المعتاد (التقسيم بين المحل والمخزن). */
  readonly at?: number;
  readonly variants: readonly GoodsVariant[];
}

interface Doc {
  readonly item: number;
  readonly variant?: number;
  readonly qty: number;
  readonly cf?: Values;
}

export interface TradeGoods {
  /** بادئة رموز الأصناف. */
  readonly code: string;
  /** المكان الرئيسي، ثم أقسامه: الأول يُباع منه، والثاني مخزن. */
  readonly places: readonly (readonly [code: string, name: string])[];
  readonly items: readonly GoodsItem[];
  readonly reservation: Doc & { readonly customer: string; /** تُجهَّز له قائمة «الأقرب انتهاءً أولاً». */ readonly pick?: true };
  readonly receiving?: { readonly supplier: string; readonly inDays: number; readonly cf?: Values; readonly lines: readonly Doc[] };
  readonly rma: Doc & { readonly customer: string; readonly reason: string };
}

const sized = (size: string, color: string, qty: number, min?: number): GoodsVariant => ({ a: { size, color }, qty, min });
const size = (value: string, qty: number, min?: number): GoodsVariant => ({ a: { size: value }, qty, min });
const color = (value: string, qty: number, min?: number, capacity?: string): GoodsVariant => ({ a: { color: value, ...(capacity ? { capacity } : {}) }, qty, min });
const device = (a: Values, ...serials: string[]): GoodsVariant => ({ a, qty: serials.length, serials });

const GOODS: Readonly<Record<string, TradeGoods>> = {
  clothing: {
    code: "CL",
    places: [["SHOP", "المحل"], ["HALL", "صالة العرض"], ["STORE", "المخزن"]],
    items: [
      { name: "قميص كتان", category: "قمصان", brand: "نسيم", price: 1650, cost: 1050, a: { manufacturer: "سوريا" }, cf: { department: "رجالي", season: "صيفي" }, variants: [sized("M", "أزرق سماوي", 8, 4), sized("L", "أزرق سماوي", 2, 6), sized("XL", "أبيض", 6, 4)] },
      { name: "بنطال جينز مستقيم", category: "بناطيل", brand: "نسيم", price: 2100, cost: 1380, a: { manufacturer: "تركيا" }, cf: { department: "رجالي", season: "كل المواسم" }, variants: [sized("32", "كحلي", 9, 4), sized("34", "كحلي", 7, 4), sized("36", "أسود", 5, 4)] },
      { name: "عباية كريب", category: "عبايات", brand: "ديباج", price: 3400, cost: 2200, a: { manufacturer: "سوريا" }, cf: { department: "نسائي", season: "كل المواسم" }, variants: [sized("M", "أسود", 10, 5), sized("L", "أسود", 6, 5)] },
      { name: "فستان سهرة طويل", category: "فساتين", brand: "ديباج", price: 6900, cost: 4300, a: { manufacturer: "تركيا" }, cf: { department: "نسائي", season: "صيفي" }, variants: [sized("38", "خمري", 3, 2), sized("40", "أسود", 4, 2)] },
      { name: "جاكيت صوف", category: "معاطف", brand: "دفء", price: 5200, cost: 3350, a: { manufacturer: "سوريا" }, cf: { department: "نسائي", season: "شتوي" }, variants: [sized("M", "بيج", 5, 3), sized("L", "رمادي", 1, 3)] },
      { name: "كنزة قطن للأولاد", category: "أولاد", brand: "زغلول", price: 980, cost: 590, a: { manufacturer: "سوريا" }, cf: { department: "ولادي", season: "شتوي" }, variants: [sized("6 سنوات", "أحمر", 12, 6), sized("8 سنوات", "أخضر", 9, 6)] },
      { name: "حذاء جلد رسمي", category: "أحذية رجالي", brand: "خطوة", price: 4300, cost: 2750, a: { manufacturer: "سوريا" }, cf: { department: "أحذية", season: "كل المواسم" }, variants: [sized("42", "بني", 4, 2), sized("43", "أسود", 5, 2), sized("44", "أسود", 3, 2)] },
      { name: "حذاء رياضي خفيف", category: "أحذية رياضية", brand: "خطوة", price: 2900, cost: 1800, a: { manufacturer: "الصين" }, cf: { department: "أحذية", season: "صيفي" }, variants: [sized("38", "أبيض", 7, 3), sized("40", "أبيض", 6, 3)] },
    ],
    reservation: { item: 3, variant: 1, qty: 1, customer: "أم كريم" },
    receiving: { supplier: "معمل ديباج للألبسة", inDays: 3, lines: [{ item: 4, variant: 1, qty: 8 }, { item: 0, variant: 1, qty: 12 }] },
    rma: { item: 1, qty: 1, customer: "أبو سامر", reason: "يريد مقاساً أكبر", cf: { return_kind: "تبديل مقاس" } },
  },

  food: {
    code: "FD",
    places: [["MAIN", "المستودع"], ["HALL", "صالة التحضير"], ["DRY", "المخزن الجاف"], ["COLD", "غرفة التبريد"]],
    items: [
      { name: "جبنة بيضاء", category: "ألبان", price: 420, cost: 310, at: 3, a: { storage: "cool", shelf_life_days: 90, manufacturer: "معمل الغوطة" }, cf: { keep_at: 4, origin: "سوريا" }, variants: [{ a: { size: "400 غ" }, qty: 84, min: 30, lots: [["JB-1204", 12, 24], ["JB-1228", 75, 60]] }] },
      { name: "لبنة بلدية", category: "ألبان", price: 560, cost: 415, at: 3, a: { storage: "cool", shelf_life_days: 21, manufacturer: "معمل الغوطة" }, cf: { keep_at: 4, origin: "سوريا" }, variants: [{ a: { size: "1 كغ" }, qty: 40, min: 20, lots: [["LB-0612", 6, 10], ["LB-0618", 18, 30]] }] },
      { name: "أرز بسمتي", category: "حبوب", unit: "piece", price: 1650, cost: 1290, a: { storage: "dry", shelf_life_days: 540, manufacturer: "شركة السنابل للاستيراد" }, cf: { origin: "الهند" }, variants: [size("5 كغ", 80, 30)] },
      { name: "عدس أحمر مجروش", category: "حبوب", price: 260, cost: 185, a: { storage: "dry", shelf_life_days: 365, manufacturer: "شركة السنابل للاستيراد" }, cf: { origin: "تركيا" }, variants: [size("1 كغ", 140, 60)] },
      { name: "زيت زيتون بكر", category: "زيوت", price: 4800, cost: 3700, a: { storage: "ambient", shelf_life_days: 730, manufacturer: "معصرة عفرين" }, cf: { origin: "سوريا" }, variants: [size("4 لتر", 36, 12)] },
      { name: "معكرونة", category: "معلبات وجافة", unit: "piece", price: 120, cost: 82, a: { storage: "dry", shelf_life_days: 720, manufacturer: "معمل القمح الذهبي" }, cf: { origin: "سوريا" }, variants: [size("500 غ", 18, 96)] },
      { name: "تونة بالزيت", category: "معلبات وجافة", price: 210, cost: 150, a: { storage: "ambient", shelf_life_days: 1095, manufacturer: "شركة المرفأ" }, cf: { origin: "تايلاند" }, variants: [size("160 غ", 220, 100)] },
      { name: "شاي أسود", category: "مشروبات", price: 690, cost: 520, a: { storage: "dry", shelf_life_days: 730, manufacturer: "شركة المرفأ" }, cf: { origin: "سريلانكا" }, variants: [size("450 غ", 55, 70)] },
    ],
    reservation: { item: 0, qty: 18, customer: "سوبر ماركت الياسمين", pick: true },
    receiving: { supplier: "معمل الغوطة", inDays: 1, cf: { arrival_temp: 5 }, lines: [{ item: 1, qty: 40 }, { item: 0, qty: 60 }] },
    rma: { item: 5, qty: 6, customer: "بقالية الحارة", reason: "أكياس مثقوبة" },
  },

  "moto-parts": {
    code: "MP",
    places: [["SHOP", "المحل"], ["FRONT", "الرفوف الأمامية"], ["STORE", "المخزن"]],
    items: [
      { name: "رفرف أمامي", category: "هيكل", price: 1450, cost: 900, a: { part_number: "61100-KGA" }, cf: { part_section: "قطع خارجية", body_kind: "رفرف", car_make: "هوندا", car_model: "CG125", engine_cc: "125", year_from: 2008, year_to: 2018, placement: "أمامي", paint: "بحاجة دهان" }, variants: [{ qty: 3, min: 1 }] },
      { name: "مرآة يمين", category: "هيكل", price: 380, cost: 210, a: { part_number: "88110-KGA" }, cf: { part_section: "قطع خارجية", body_kind: "مرايا", car_make: "ياماها", car_model: "YBR125", engine_cc: "125", year_from: 2010, year_to: 2017, placement: "يمين", paint: "مدهونة" }, variants: [{ qty: 2, min: 6 }] },
      { name: "سيدي إشعال", category: "كهربا", brand: "شرارة", price: 1900, cost: 1150, a: { part_number: "30410-KGA", warranty_months: 3 }, cf: { part_section: "كهربا", car_make: "هوندا", car_model: "CG125", engine_cc: "125", year_from: 2008, year_to: 2018, voltage: "12V", amperage: "2A", grade: "أصلية" }, variants: [{ qty: 5, min: 2 }] },
      { name: "بطارية جافة", category: "كهربا", brand: "شرارة", price: 2600, cost: 1850, a: { part_number: "YTX7A-BS", warranty_months: 6 }, cf: { part_section: "كهربا", car_make: "ياماها", car_model: "YBR125", engine_cc: "125", year_from: 2010, year_to: 2017, voltage: "12V", amperage: "7A", grade: "تجارية" }, variants: [{ qty: 3, min: 5 }] },
      { name: "طقم مسننات وجنزير", category: "نقل حركة", brand: "ثبات", price: 3200, cost: 2100, a: { part_number: "428H-132" }, cf: { part_section: "ميكانيك", car_make: "باجاج", car_model: "بوكسر", engine_cc: "150", year_from: 2014, year_to: 2022, placement: "خلفي", condition: "جديدة" }, variants: [{ qty: 6, min: 3 }] },
      { name: "بيستون مع شنابر", category: "محرك", brand: "ثبات", price: 2400, cost: 1500, a: { part_number: "13101-5HH" }, cf: { part_section: "ميكانيك", car_make: "ياماها", car_model: "YBR125", engine_cc: "125", year_from: 2010, year_to: 2017, engine_no: "E3B8E", condition: "جديدة" }, variants: [{ qty: 4, min: 2 }] },
      { name: "قبضات مقود", category: "زينة", price: 320, cost: 160, a: { part_number: "GR-22" }, cf: { part_section: "إكسسوارات وزينة", trim_kind: "قبضات", finish: "مطاط أسود", trim_size: "22 مم", fit: "عام لكل الدراجات" }, variants: [{ qty: 4, min: 12 }] },
      { name: "صندوق خلفي", category: "إكسسوارات", price: 4200, cost: 2900, a: { part_number: "BX-30L" }, cf: { part_section: "إكسسوارات وزينة", trim_kind: "صندوق", finish: "بلاستيك أسود", trim_size: "30 لتر", fit: "مخصص لدراجة", fit_car: "باجاج بوكسر" }, variants: [{ qty: 3, min: 1 }] },
    ],
    reservation: { item: 2, qty: 1, customer: "ورشة الأمانة" },
    receiving: { supplier: "مستورد قطع الشرق", inDays: 4, lines: [{ item: 1, qty: 10 }, { item: 3, qty: 8 }] },
    rma: { item: 1, qty: 1, customer: "أبو رامي", reason: "القطعة لجهة اليسار" },
  },

  "auto-parts": {
    code: "AP",
    places: [["SHOP", "المحل"], ["FRONT", "الرفوف الأمامية"], ["STORE", "المخزن الخلفي"]],
    items: [
      { name: "فحمات فرام أمامية", category: "فرامل", brand: "ثبات", price: 3200, cost: 2150, a: { part_number: "04465-0K240", manufacturer: "تايلاند", warranty_months: 6 }, cf: { car: "تويوتا هايلوكس", year_from: 2016, year_to: 2023, condition: "جديدة" }, variants: [{ qty: 7, min: 4 }] },
      { name: "فلتر زيت", category: "فلاتر", brand: "نقاء", price: 310, cost: 190, a: { part_number: "90915-YZZE1", manufacturer: "اليابان" }, cf: { car: "تويوتا كورولا", year_from: 2008, year_to: 2020, condition: "جديدة" }, variants: [{ qty: 3, min: 12 }] },
      { name: "مساعد أمامي", category: "تعليق", brand: "ثبات", price: 5400, cost: 3500, a: { part_number: "48510-09J90", manufacturer: "تايلاند", warranty_months: 3 }, cf: { car: "تويوتا هايلوكس", year_from: 2005, year_to: 2015, condition: "مجدّدة", wear: "مجدّد ومفحوص على الجهاز" }, variants: [{ qty: 4, min: 2 }] },
      { name: "ضوء أمامي يمين", category: "إنارة", price: 4100, cost: 2300, a: { part_number: "92102-2H050", manufacturer: "كوريا" }, cf: { car: "هيونداي النترا", year_from: 2007, year_to: 2010, condition: "مستعملة", wear: "نظيف، خدش خفيف على العدسة" }, variants: [{ qty: 1 }] },
      { name: "بواجي إيريديوم", category: "كهرباء", brand: "شرارة", price: 780, cost: 540, a: { part_number: "SC20HR11", manufacturer: "اليابان" }, cf: { car: "تويوتا كورولا", year_from: 2009, year_to: 2019, condition: "جديدة" }, variants: [{ qty: 24, min: 12 }] },
      { name: "رديتر ماء", category: "تبريد", brand: "بارد", price: 9800, cost: 6900, a: { part_number: "16400-0L160", manufacturer: "تايوان", warranty_months: 12 }, cf: { car: "تويوتا هايلوكس", year_from: 2011, year_to: 2015, condition: "جديدة" }, variants: [{ qty: 2, min: 1 }] },
      { name: "دينمو", category: "كهرباء", price: 7600, cost: 4800, a: { part_number: "37300-2B101", manufacturer: "كوريا", warranty_months: 1 }, cf: { car: "كيا سيراتو", year_from: 2009, year_to: 2013, condition: "مستعملة", wear: "مفحوص، يشحن 14.1 فولت" }, variants: [{ qty: 2 }] },
      { name: "طقم كولاس فرام خلفي", category: "فرامل", brand: "ثبات", price: 2700, cost: 1750, a: { part_number: "58305-1RA00", manufacturer: "كوريا", warranty_months: 6 }, cf: { car: "هيونداي أكسنت", year_from: 2011, year_to: 2017, condition: "جديدة" }, variants: [{ qty: 5, min: 8 }] },
    ],
    reservation: { item: 5, qty: 1, customer: "ورشة أبو وسيم", cf: { chassis: "MR0FZ29G101624711" } },
    receiving: { supplier: "شركة المحرك للاستيراد", inDays: 5, lines: [{ item: 1, qty: 40 }, { item: 0, qty: 10 }] },
    rma: { item: 7, qty: 1, customer: "كراج الشمال", reason: "القطعة لا تناسب سنة السيارة" },
  },

  phones: {
    code: "PH",
    places: [["SHOP", "المحل"], ["GLASS", "واجهة العرض"], ["SAFE", "الخزنة"]],
    items: [
      { name: "هاتف ذكي A25", category: "هواتف", price: 28500, cost: 24800, a: { part_number: "A256E", warranty_months: 12 }, cf: { device_state: "جديد", customs: true, customs_no: "7421053" }, variants: [device({ size: "128 غيغا", color: "أسود" }, "356901101234567", "356901101234575"), device({ size: "256 غيغا", color: "أزرق" }, "356901101234583")] },
      { name: "هاتف ذكي 13", category: "هواتف", price: 52000, cost: 46000, a: { part_number: "A2633", warranty_months: 1 }, cf: { device_state: "مستعمل", customs: true, customs_no: "7398812" }, variants: [device({ size: "128 غيغا", color: "أبيض" }, "353214092187745")] },
      { name: "لابتوب 15 بوصة", category: "حواسيب", price: 61000, cost: 52500, a: { part_number: "E15-G4", warranty_months: 3 }, cf: { device_state: "مجدّد" }, variants: [device({ size: "512 غيغا", color: "فضي" }, "PF3K9X21", "PF3K9X48")] },
      { name: "ساعة ذكية", category: "إكسسوارات", price: 6800, cost: 4900, a: { part_number: "W-S7", warranty_months: 6 }, cf: { device_state: "جديد" }, variants: [device({ size: "44 مم", color: "أسود" }, "RW7N20011", "RW7N20012", "RW7N20013")] },
      { name: "سماعات لاسلكية", category: "إكسسوارات", price: 2400, cost: 1500, a: { part_number: "EB-2", warranty_months: 3 }, cf: { device_state: "جديد" }, variants: [sized("قياسي", "أبيض", 14, 6), sized("قياسي", "أسود", 11, 6)] },
      { name: "شاحن سريع 25 واط", category: "إكسسوارات", price: 850, cost: 480, a: { part_number: "TA-800", warranty_months: 3 }, cf: { device_state: "جديد" }, variants: [sized("USB-C", "أبيض", 40, 15)] },
      { name: "كفر سيليكون", category: "إكسسوارات", price: 350, cost: 140, a: { part_number: "CV-A25" }, cf: { device_state: "جديد" }, variants: [sized("A25", "شفاف", 4, 15), sized("A25", "كحلي", 22, 10)] },
      { name: "شاشة بديلة", category: "قطع صيانة", price: 5900, cost: 4100, a: { part_number: "LCD-A25" }, cf: { device_state: "جديد" }, variants: [sized("6.5 بوصة", "أسود", 5, 8)] },
    ],
    reservation: { item: 4, qty: 1, customer: "ريم" },
    receiving: { supplier: "مستودع الاتصالات", inDays: 2, lines: [{ item: 6, variant: 0, qty: 50 }, { item: 5, qty: 30 }] },
    rma: { item: 4, variant: 1, qty: 1, customer: "حسام", reason: "عطل خلال الكفالة", cf: { fault: "السماعة اليمنى لا تشحن" } },
  },

  building: {
    code: "BD",
    places: [["MAIN", "المحل والساحة"], ["HALL", "المحل"], ["YARD", "الساحة"]],
    items: [
      { name: "كبل نحاس", category: "كابلات", unit: "meter", price: 95, cost: 68, a: { manufacturer: "معامل الشام للكابلات" }, cf: { section: "كهرباء" }, variants: [size("2.5 مم²", 212.5, 100), size("4 مم²", 60, 100)] },
      { name: "قاطع كهربائي", category: "لوحات", price: 420, cost: 280, a: { manufacturer: "أمان" }, cf: { section: "كهرباء" }, variants: [size("16 أمبير", 40, 20), size("32 أمبير", 18, 10)] },
      { name: "أنبوب PPR", category: "أنابيب", unit: "meter", price: 140, cost: 98, a: { manufacturer: "معمل الفرات" }, cf: { section: "صحية" }, variants: [size("20 مم", 160, 60), size("25 مم", 96, 40)] },
      { name: "خلاط مغسلة", category: "خلاطات", price: 3900, cost: 2700, a: { manufacturer: "لمعة", warranty_months: 24 }, cf: { section: "صحية" }, variants: [{ a: { size: "نصف إنش", color: "كروم" }, qty: 9, min: 4 }] },
      { name: "حديد تسليح", category: "حديد", unit: "kg", price: 115, cost: 98, cf: { section: "حديد وإسمنت" }, at: 2, variants: [size("12 مم", 3400, 1500), size("16 مم", 1800, 1000)] },
      { name: "إسمنت بورتلاندي", category: "إسمنت", price: 780, cost: 660, cf: { section: "حديد وإسمنت" }, at: 2, variants: [size("كيس 50 كغ", 120, 60)] },
      { name: "دهان داخلي مطفي", category: "دهانات", price: 5600, cost: 4100, a: { manufacturer: "ألوان الشام" }, cf: { section: "دهان" }, variants: [{ a: { size: "18 لتر", color: "أبيض" }, qty: 14, min: 6 }, { a: { size: "4 لتر", color: "أبيض" }, qty: 5, min: 12 }] },
      { name: "مثقاب كهربائي", category: "عدد كهربائية", price: 8900, cost: 6400, a: { manufacturer: "همّة", warranty_months: 12 }, cf: { section: "عدد يدوية" }, variants: [size("13 مم", 6, 3)] },
    ],
    reservation: { item: 0, qty: 80, customer: "ورشة المزة", cf: { contractor: "المتعهد أبو خالد", site: "المزة، بناء 12" } },
    receiving: { supplier: "معامل الشام للكابلات", inDays: 4, lines: [{ item: 0, variant: 1, qty: 300 }, { item: 6, variant: 1, qty: 24 }] },
    rma: { item: 1, variant: 1, qty: 2, customer: "كهربائي الحي", reason: "كمية زائدة عن الورشة" },
  },

  beauty: {
    code: "BT",
    places: [["SHOP", "المحل"], ["GLASS", "واجهة العرض"], ["STORE", "المخزن"]],
    items: [
      { name: "عطر خشبي رجالي", category: "عطور", brand: "خلطة المحل", price: 1900, cost: 850, a: { shelf_life_days: 720, manufacturer: "تركيب محلي" }, cf: { origin_kind: "تركيب", oil: 30 }, variants: [size("50", 18, 8), size("100", 7, 4)] },
      { name: "عطر زهري نسائي", category: "عطور", brand: "خلطة المحل", price: 1700, cost: 760, a: { shelf_life_days: 720, manufacturer: "تركيب محلي" }, cf: { origin_kind: "تركيب", oil: 25 }, variants: [size("30", 22, 10), size("50", 3, 8)] },
      { name: "ماء تواليت ليلي", category: "عطور", brand: "ليالي", price: 7400, cost: 5600, a: { shelf_life_days: 1095, manufacturer: "فرنسا" }, cf: { origin_kind: "أصلي" }, variants: [size("100", 6, 3)] },
      { name: "كريم مرطب", category: "عناية", brand: "ندى", price: 950, cost: 620, a: { shelf_life_days: 365, manufacturer: "سوريا" }, cf: { origin_kind: "أصلي" }, variants: [{ a: { size: "200" }, qty: 28, min: 10, lots: [["ND-0410", 20, 8], ["ND-0922", 200, 20]] }] },
      { name: "أحمر شفاه مطفي", category: "مكياج", brand: "روز", price: 640, cost: 390, a: { shelf_life_days: 1080, manufacturer: "تركيا" }, cf: { origin_kind: "أصلي" }, variants: [sized("4", "وردي ترابي", 9, 5), sized("4", "أحمر كلاسيكي", 7, 10)] },
      { name: "كريم أساس", category: "مكياج", brand: "روز", price: 1250, cost: 820, a: { shelf_life_days: 540, manufacturer: "تركيا" }, cf: { origin_kind: "أصلي" }, variants: [sized("30", "بيج فاتح", 7, 4), sized("30", "بيج متوسط", 5, 4)] },
      { name: "زيت عطري مركز", category: "زيوت عطرية", brand: "خلطة المحل", price: 1100, cost: 540, a: { shelf_life_days: 900, manufacturer: "تركيب محلي" }, cf: { origin_kind: "تركيب", oil: 100 }, variants: [size("12", 16, 6)] },
      { name: "مزيل تعرّق", category: "عناية", brand: "ندى", price: 520, cost: 330, a: { shelf_life_days: 900, manufacturer: "سوريا" }, cf: { origin_kind: "أصلي" }, variants: [size("150", 26, 12)] },
    ],
    reservation: { item: 3, qty: 6, customer: "صالون لمسة", pick: true },
    receiving: { supplier: "معامل ندى", inDays: 6, lines: [{ item: 3, qty: 24 }, { item: 1, variant: 1, qty: 12 }] },
    rma: { item: 5, qty: 1, customer: "نور", reason: "الدرجة أغمق من المطلوب" },
  },

  distribution: {
    code: "DS",
    places: [["MAIN", "المستودع الرئيسي"], ["A", "الممر A"], ["RCV", "منطقة الاستلام"]],
    items: [
      { name: "مياه معدنية", category: "مشروبات", unit: "carton", price: 390, cost: 310, a: { storage: "ambient", manufacturer: "ينابيع الجبل" }, variants: [{ a: { size: "1.5 لتر", pack_size: 6 }, qty: 640, min: 200 }] },
      { name: "عصير برتقال", category: "مشروبات", unit: "carton", price: 980, cost: 790, a: { storage: "ambient", manufacturer: "بساتين الساحل" }, variants: [{ a: { size: "1 لتر", pack_size: 12 }, qty: 220, min: 100 }] },
      { name: "بسكويت محشي", category: "حلويات", unit: "carton", price: 1450, cost: 1160, a: { storage: "dry", manufacturer: "معمل القمح الذهبي" }, variants: [{ a: { size: "40 غ", pack_size: 48 }, qty: 300, min: 120 }] },
      { name: "مناديل ورقية", category: "ورقيات", unit: "carton", price: 1700, cost: 1380, a: { storage: "dry", manufacturer: "معمل النقاء" }, variants: [{ a: { size: "200 منديل", pack_size: 30 }, qty: 150, min: 200 }] },
      { name: "سائل جلي", category: "منظفات", unit: "carton", price: 1320, cost: 1040, a: { storage: "ambient", manufacturer: "معمل النقاء" }, variants: [{ a: { size: "750 مل", pack_size: 12 }, qty: 180, min: 80 }] },
      { name: "مسحوق غسيل", category: "منظفات", unit: "carton", price: 1480, cost: 1190, a: { storage: "dry", manufacturer: "معمل النقاء" }, variants: [{ a: { size: "3 كغ", pack_size: 4 }, qty: 90, min: 120 }] },
      { name: "حليب مجفف", category: "ألبان", unit: "carton", price: 9400, cost: 8100, a: { storage: "dry", shelf_life_days: 540, manufacturer: "المراعي الخضراء" }, variants: [{ a: { size: "900 غ", pack_size: 12 }, qty: 75, min: 30, lots: [["HL-2210", 45, 25], ["HL-2304", 210, 50]] }] },
      { name: "زيت دوار الشمس", category: "زيوت", unit: "carton", price: 2650, cost: 2240, a: { storage: "ambient", manufacturer: "معاصر الشام" }, variants: [{ a: { size: "1.8 لتر", pack_size: 6 }, qty: 260, min: 100 }] },
    ],
    reservation: { item: 1, qty: 40, customer: "أسواق الساحل", cf: { agent: "سامر", route: "خط الساحل" } },
    receiving: { supplier: "بساتين الساحل", inDays: 1, cf: { truck: "214573", driver: "أبو علي", imported: true, customs_no: "88120" }, lines: [{ item: 1, qty: 120 }, { item: 3, qty: 200 }] },
    rma: { item: 2, qty: 4, customer: "بقالية السلام", reason: "كراتين مبللة" },
  },

  homeware: {
    code: "HW",
    places: [["SHOP", "المحل"], ["HALL", "صالة العرض"], ["STORE", "المخزن"]],
    items: [
      { name: "طقم كاسات 6 قطع", category: "كاسات", unit: "set", price: 1400, cost: 900, a: { material: "كريستال", room: "kitchen", is_fragile: true, brand: "صفاء" }, cf: { wrap: "فلين" }, variants: [color("شفاف", 11, 5)] },
      { name: "طقم صحون 24 قطعة", category: "صحون", unit: "set", price: 6200, cost: 4300, a: { material: "بورسلين", room: "kitchen", is_fragile: true, brand: "صفاء" }, cf: { wrap: "كرتون مقوّى" }, variants: [color("أبيض", 5, 3)] },
      { name: "طنجرة غرانيت", category: "طناجر", price: 2300, cost: 1500, a: { material: "غرانيت", room: "kitchen", brand: "مطبخي" }, variants: [color("أسود", 9, 4, "24 سم"), color("أحمر", 2, 4, "28 سم")] },
      { name: "مقلاة غير لاصقة", category: "طناجر", price: 1150, cost: 720, a: { material: "ألمنيوم", room: "kitchen", brand: "مطبخي" }, variants: [color("أسود", 14, 6, "26 سم")] },
      { name: "مزهرية سيراميك", category: "ديكور", price: 890, cost: 520, a: { material: "سيراميك", room: "living", is_fragile: true }, cf: { wrap: "ورق فقاعات" }, variants: [color("تركواز", 4, 2), color("أبيض", 3, 2)] },
      { name: "علبة حفظ محكمة", category: "حفظ", price: 260, cost: 150, a: { material: "بلاستيك", room: "kitchen", brand: "مطبخي" }, variants: [color("شفاف", 40, 20, "1 لتر"), color("شفاف", 26, 30, "2 لتر")] },
      { name: "سكين مطبخ", category: "أدوات تقطيع", price: 480, cost: 290, a: { material: "ستانلس ستيل", room: "kitchen" }, variants: [color("فضي", 18, 8, "20 سم")] },
      { name: "منشفة قطن", category: "حمام", price: 420, cost: 260, a: { material: "قطن", room: "bathroom" }, variants: [color("أبيض", 20, 10, "70×140"), color("رمادي", 16, 10, "70×140")] },
    ],
    reservation: { item: 1, qty: 1, customer: "أم خالد" },
    rma: { item: 4, qty: 1, customer: "أبو فهد", reason: "شرخ عند الاستلام", cf: { broken_where: "في الطريق" } },
  },

  appliances: {
    code: "EL",
    places: [["SHOP", "المعرض"], ["HALL", "صالة العرض"], ["STORE", "المستودع"]],
    items: [
      { name: "غسالة أوتوماتيك", category: "غسالات", price: 78000, cost: 66000, a: { material: "تحميل أمامي", brand: "نسمة", power_watts: 2100, warranty_months: 24 }, cf: { install: true, install_fee: 750 }, variants: [device({ color: "أبيض", capacity: "8 كغ" }, "WM8-240117", "WM8-240131"), device({ color: "فضي", capacity: "10 كغ" }, "WM10-240208")] },
      { name: "براد نوفروست", category: "برادات", price: 112000, cost: 97000, a: { material: "بابان", brand: "نسمة", power_watts: 180, warranty_months: 36 }, variants: [device({ color: "فضي", capacity: "450 لتر" }, "RF45-11802", "RF45-11817")] },
      { name: "مكيف سبليت", category: "تكييف", price: 95000, cost: 81000, a: { material: "حار بارد", brand: "هواء", power_watts: 1800, warranty_months: 24 }, cf: { install: true, install_fee: 1500 }, variants: [device({ color: "أبيض", capacity: "1.5 طن" }, "AC18-7731", "AC18-7745")] },
      { name: "فرن غاز 5 عيون", category: "أفران", price: 58000, cost: 48500, a: { material: "غاز وشواية كهرباء", brand: "مطبخ الدار", power_watts: 1800, warranty_months: 12 }, cf: { install: true, install_fee: 500 }, variants: [color("ستانلس", 3, 2, "90 سم")] },
      { name: "سخان ماء", category: "سخانات", price: 14500, cost: 11200, a: { material: "كهربائي", brand: "دافئ", power_watts: 1500, warranty_months: 12 }, cf: { install: true, install_fee: 400 }, variants: [color("أبيض", 9, 4, "50 لتر")] },
      { name: "مكنسة كهربائية", category: "أجهزة صغيرة", price: 9800, cost: 7300, a: { material: "بلا كيس", brand: "نسمة", power_watts: 2000, warranty_months: 12 }, variants: [color("أحمر", 8, 10, "3 لتر")] },
      { name: "خلاط كهربائي", category: "أجهزة صغيرة", price: 3600, cost: 2500, a: { material: "إبريق زجاج", brand: "مطبخ الدار", power_watts: 600, warranty_months: 12 }, variants: [color("أسود", 12, 5, "1.5 لتر")] },
      { name: "مدفأة كهربائية", category: "تدفئة", price: 4200, cost: 3000, a: { material: "زيتية", brand: "دافئ", power_watts: 2400, warranty_months: 12 }, variants: [color("رمادي", 2, 8, "11 ريشة")] },
    ],
    reservation: { item: 4, qty: 1, customer: "أبو ماجد", cf: { address: "حلب، الفرقان، قرب الجامعة", phone: "0944123456" } },
    rma: { item: 6, qty: 1, customer: "سلمى", reason: "صوت غير طبيعي أثناء التشغيل" },
  },

  furnishing: {
    code: "FR",
    places: [["SHOP", "المعرض"], ["HALL", "صالة العرض"], ["STORE", "المستودع"]],
    items: [
      { name: "كنبة زاوية", category: "كنبات", price: 98000, cost: 71000, a: { material: "مخمل", room: "living" }, cf: { custom_made: true, lead_days: 21 }, variants: [{ a: { color: "رمادي", dimensions: { length: 280, width: 180, height: 85 } }, qty: 2, min: 1 }, { a: { color: "بيج", dimensions: { length: 280, width: 180, height: 85 } }, qty: 1, min: 1 }] },
      { name: "طاولة سفرة مع 6 كراسي", category: "طاولات", unit: "set", price: 84000, cost: 62000, a: { material: "خشب زان", room: "living" }, cf: { custom_made: true, lead_days: 30 }, variants: [{ a: { color: "بني جوزي", dimensions: { length: 180, width: 90, height: 76 } }, qty: 2, min: 1 }] },
      { name: "سرير مزدوج", category: "غرف نوم", price: 56000, cost: 41000, a: { material: "خشب مضغوط", room: "bedroom" }, variants: [{ a: { color: "أبيض", dimensions: { length: 200, width: 180, height: 110 } }, qty: 3, min: 1 }] },
      { name: "خزانة 4 أبواب", category: "غرف نوم", price: 72000, cost: 54000, a: { material: "خشب مضغوط", room: "bedroom" }, variants: [{ a: { color: "بني جوزي", dimensions: { length: 200, width: 60, height: 220 } }, qty: 2, min: 1 }] },
      { name: "سجادة صوف", category: "سجاد", price: 24000, cost: 17000, a: { material: "صوف", room: "living" }, variants: [{ a: { color: "أحمر", dimensions: { length: 300, width: 200, height: 1 } }, qty: 9, min: 3 }] },
      { name: "ستارة معتمة", category: "ستائر", price: 8600, cost: 5600, a: { material: "بوليستر", room: "bedroom" }, cf: { custom_made: true, lead_days: 7 }, variants: [{ a: { color: "كحلي", dimensions: { length: 280, width: 300, height: 1 } }, qty: 10, min: 12 }] },
      { name: "طاولة وسط", category: "طاولات", price: 13500, cost: 9400, a: { material: "زجاج ومعدن", room: "living" }, variants: [{ a: { color: "شفاف", dimensions: { length: 100, width: 60, height: 45 } }, qty: 1, min: 3 }] },
      { name: "كرسي مكتب", category: "كراسي", price: 11800, cost: 8300, a: { material: "شبك", room: "living" }, variants: [{ a: { color: "أسود", dimensions: { length: 60, width: 60, height: 120 } }, qty: 9, min: 3 }] },
    ],
    reservation: { item: 0, qty: 1, customer: "أبو يزن", cf: { deliver_on: "+21", address: "دمشق، مشروع دمر" } },
    rma: { item: 5, qty: 1, customer: "هبة", reason: "الطول أقصر من المطلوب" },
  },
};

/** بضاعة المهنة. كل مهنة في المعرض لها بضاعتها. */
export function goodsOf(tradeId: string): TradeGoods {
  const g = GOODS[tradeId];
  if (!g) throw new Error(`لا بضاعة لمهنة ${tradeId}`);
  return g;
}

/** قيمة خانة تاريخ نسبية («+21» يوماً من الآن) إلى تاريخ. */
export const resolveDate = (v: GoodsValue, now = Date.now()): GoodsValue =>
  typeof v === "string" && /^\+\d+$/.test(v) ? new Date(now + Number(v) * 86_400_000).toISOString().slice(0, 10) : v;
