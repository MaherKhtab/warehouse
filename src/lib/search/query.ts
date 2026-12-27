// فهم ما يُطلب في البحث: «كاسات زرقا أرخص من خمسين ألف ومتوفرة» ← اسم + حد سعر + متوفر.
// يفصل المرشّحات عن الاسم، ويفهم المتابعة («بس الكبيرة»، «الأرخص»، «افتح التاني»). دوال نقية بلا خادم.
import { count } from "../arabic";
import { digitizeWords } from "./spoken";
import { isStopWord, normalizeArabic, rawWords, rootOf } from "./text";

export interface ItemFilter {
  priceMin?: number;
  priceMax?: number;
  /** الحدان بالدولار لا بعملة المتجر. */
  usd?: boolean;
  qtyMin?: number;
  qtyMax?: number;
  stock?: "in" | "low" | "out";
  sort?: "cheap" | "dear" | "most" | "least";
}

export interface ItemQuery {
  /** ما يُبحث به في الأسماء (قد يكون فارغاً: «شو خلصان عنا؟»). */
  text: string;
  filter: ItemFilter;
}

const N = (s: string) => s.split(" ").map(normalizeArabic);
const set = (s: string) => new Set(N(s));

const LESS = set("ارخص اقل تحت دون لحد حتى ادنى انزل");
const MORE = set("اغلى اكتر اكثر فوق اعلى ازيد اكبر");
const AROUND = set("حوالي تقريبا بحدود نواحي قرابة حدود");
const MONEY = set("ليرة ليرات سوري سورية دولار دولارات بالدولار بالليرة");
const DOLLAR = set("دولار دولارات بالدولار");
const COUNT_UNIT = set("حبة حبات قطعة قطع كرتونة كراتين وحدة وحدات علبة علب");
/** بعدها العدد مقاس من الاسم لا سعر: «أقل من 30 سم». */
const SIZE_UNIT = set("سم سنتي سانتي مم ملم لتر ليتر كغ كيلو متر واط وات بوصة انش");
const PRICE_WORD = set("سعره سعرها سعر السعر بسعر ثمنه حقه حقها تمنه");
const QTY_WORD = set("كمية الكمية رصيد رصيده الرصيد باقي بقي باقيه ضايل عدد");

const OUT = set("خلصان خلصانة خلصانين خالص خالصة خلص خلصت خلصو نافد نافدة نفد نفدت نفذت مقطوع مقطوعة مقطوعين مخلص");
const IN = set("متوفر متوفرة متوفرين موجود موجودة موجودين متاح متاحة");
const LOW = set("منخفض منخفضة ناقص ناقصة ناقصين ناقصنا ناقصني بينقص بتنقص");
const PHRASES: readonly [RegExp, NonNullable<ItemFilter["stock"]>][] = [
  [/(?:^| )(?:قرب|قربت|قربو|قربان|قربانه|رح|راح|عم|علي وشك)(?: انه| ان)? (?:يخلص|تخلص|يخلصو|ينفد|تنفد|يخلصوا|تخلصي)(?= |$)/, "low"],
  [/(?:^| )(?:تحت الحد|تحت حد الطلب|بده طلب|بدها طلب|بدو طلب|لازم نطلب|لازم نشتري|لازم اطلب|لازم اشتري|محتاج شراء|بحاجه لطلب|شو ناقصني|شو ناقصنا)(?= |$)/, "low"],
  [/(?:^| )(?:مو|مش|غير|ما عاد|ليس) (?:موجود|موجوده|متوفر|متوفره|متاح|متاحه)(?= |$)/, "out"],
  [/(?:^| )(?:ما ضل|ما بقي|ما بقا|ما في منه|ما في منها|ما عنا منه|ما عنا منها)(?= |$)/, "out"],
  [/(?:^| )(?:في منه|في منها|عنا منه|عنا منها|ضل منه|ضل منها|بقي منه|بقي منها)(?= |$)/, "in"],
];
const SORT: readonly [RegExp, NonNullable<ItemFilter["sort"]>][] = [
  [/(?:^| )(?:ال)?(?:اكتر|اكثر) (?:كميه|رصيد|شي عنا|شي موجود)(?= |$)/, "most"],
  [/(?:^| )(?:ال)?اقل (?:كميه|رصيد|شي عنا)(?= |$)/, "least"],
  [/(?:^| )(?:من )?(?:ال)?(?:ارخص|رخيص|رخيصه|الرخيص)(?: شي| واحد| واحده| سعر)?(?! من| عن)(?= |$)/, "cheap"],
  [/(?:^| )(?:من )?(?:ال)?(?:اغلي|غالي|غاليه|الغالي)(?: شي| واحد| واحده| سعر)?(?! من| عن)(?= |$)/, "dear"],
];

/** كلام حول الطلب لا منه: «بدي»، «دوّر لي على»، «لو سمحت». */
const CHATTER = set(
  "بدي بدنا اريد ابغى عايز محتاج شوف شوفلي دور دورلي دورلنا ابحث ابحثلي بحث فتش فتشلي لاقيلي لاقي هات هاتلي جيب جيبلي جبلي فرجيني ورجيني ورني ارني اعرض اعرضلي طلع طلعلي عطيني اعطيني قلي قولي خبرني وين اين " +
    "عندك عندي عنا عندنا عندكم فيه يوجد معك معنا كمان ايضا لو سمحت سمحتي فضلك رجاء رجاءا بليز يعني طيب اوكي اي ايه نعم اذا ممكن شو ايش ما هي ماهي هلق هلا الان المحل المتجر المستودع المخزن الاصناف صنف",
);

const LABEL = {
  in: "متوفر",
  low: "قارب النفاد",
  out: "نفد",
  cheap: "الأرخص أولاً",
  dear: "الأغلى أولاً",
  most: "الأكثر كمية",
  least: "الأقل كمية",
} as const;
const money = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export interface Chip {
  key: "price" | "qty" | "stock" | "sort";
  label: string;
}

/** المرشّحات المفهومة كما تُعرض للمستخدم، وكل واحد منها يُزال بضغطة. */
export function chipsOf(f: ItemFilter): Chip[] {
  const out: Chip[] = [];
  const p = (n: number) => (f.usd ? `$${money.format(n)}` : money.format(n));
  if (f.priceMin !== undefined && f.priceMax !== undefined) out.push({ key: "price", label: `السعر ${p(f.priceMin)} – ${p(f.priceMax)}` });
  else if (f.priceMax !== undefined) out.push({ key: "price", label: `حتى ${p(f.priceMax)}` });
  else if (f.priceMin !== undefined) out.push({ key: "price", label: `من ${p(f.priceMin)} فأكثر` });
  if (f.qtyMin !== undefined && f.qtyMax !== undefined) out.push({ key: "qty", label: `الكمية ${f.qtyMin} – ${f.qtyMax}` });
  else if (f.qtyMax !== undefined) out.push({ key: "qty", label: `الكمية حتى ${f.qtyMax}` });
  else if (f.qtyMin !== undefined) out.push({ key: "qty", label: `الكمية ${f.qtyMin} فأكثر` });
  if (f.stock) out.push({ key: "stock", label: LABEL[f.stock] });
  if (f.sort) out.push({ key: "sort", label: LABEL[f.sort] });
  return out;
}

export function withoutChip(f: ItemFilter, key: Chip["key"]): ItemFilter {
  const next = { ...f };
  if (key === "price") {
    delete next.priceMin;
    delete next.priceMax;
    delete next.usd;
  } else if (key === "qty") {
    delete next.qtyMin;
    delete next.qtyMax;
  } else delete next[key];
  return next;
}

export const hasFilter = (f: ItemFilter): boolean => Object.keys(f).length > 0;

const isNum = (w: string | undefined): w is string => w !== undefined && /^\d+(?:\.\d+)?$/.test(w);
const strip = (w: string) => (w.startsWith("و") && w.length > 3 ? w.slice(1) : w);

/** يفهم جملة بحث. ما لا يُفهم مرشّحاً يبقى في الاسم، فلا يضيع شيء مما قيل. */
export function understandQuery(input: string): ItemQuery {
  const filter: ItemFilter = {};
  let line = ` ${digitizeWords(rawWords(input)).join(" ")} `;

  for (const [re, stock] of PHRASES) {
    if (re.test(line)) {
      filter.stock = stock;
      line = line.replace(re, " ");
    }
  }
  for (const [re, sort] of SORT) {
    if (!filter.sort && re.test(line)) {
      filter.sort = sort;
      line = line.replace(re, " ");
    }
  }

  const words = line.trim().split(/\s+/).filter(Boolean);
  const used = new Array<boolean>(words.length).fill(false);
  const take = (from: number, to: number) => {
    for (let i = from; i <= to; i++) used[i] = true;
  };
  const aboutQty = words.some((w) => QTY_WORD.has(strip(w)));

  /** نوع العدد في الموضع i بحسب ما بعده: سعر، كمية، أو مقاس من الاسم. */
  const unitAt = (i: number): { kind: "price" | "qty" | "size"; usd: boolean; end: number } => {
    let end = i;
    let kind: "price" | "qty" | "size" = aboutQty ? "qty" : "price";
    let usd = false;
    for (let k = i + 1; k <= i + 2 && words[k]; k++) {
      const w = strip(words[k]!);
      if (MONEY.has(w)) {
        kind = "price";
        usd ||= DOLLAR.has(w);
        end = k;
      } else if (COUNT_UNIT.has(w) && k === i + 1) {
        kind = "qty";
        end = k;
      } else if (SIZE_UNIT.has(w) && k === i + 1) return { kind: "size", usd: false, end: k };
      else break;
    }
    return { kind, usd, end };
  };
  const setRange = (kind: "price" | "qty", usd: boolean, min?: number, max?: number) => {
    if (kind === "price") {
      if (min !== undefined) filter.priceMin = min;
      if (max !== undefined) filter.priceMax = max;
      if (usd) filter.usd = true;
    } else {
      if (min !== undefined) filter.qtyMin = min;
      if (max !== undefined) filter.qtyMax = max;
    }
  };

  for (let i = 0; i < words.length; i++) {
    if (used[i]) continue;
    const w = strip(words[i]!);
    // «بين عشرة وعشرين ألف»
    if (w === "بين") {
      const a = i + 1;
      const b = words[a + 1] === "و" ? a + 2 : a + 1;
      if (isNum(words[a]) && isNum(strip(words[b] ?? ""))) {
        const u = unitAt(b);
        if (u.kind !== "size") {
          let lo = Number(words[a]);
          const hi = Number(strip(words[b]!));
          if (lo < hi / 100 && hi >= 1000) lo *= 1000; // «بين عشرة وعشرين ألف»: الألف للاثنين
          setRange(u.kind, u.usd, Math.min(lo, hi), Math.max(lo, hi));
          take(i, u.end);
          continue;
        }
      }
    }
    const bound = LESS.has(w) ? "max" : MORE.has(w) ? "min" : AROUND.has(w) ? "near" : PRICE_WORD.has(w) ? "near" : null;
    if (bound) {
      let at = i + 1;
      while (words[at] && /^(من|عن|ال|في|ب|شي|كم)$/.test(words[at]!)) at++;
      const num = strip(words[at] ?? "").replace(/^ب(?=\d)/, "");
      if (isNum(num)) {
        const u = unitAt(at);
        if (u.kind !== "size") {
          const v = Number(num);
          if (bound === "max") setRange(u.kind, u.usd, undefined, v);
          else if (bound === "min") setRange(u.kind, u.usd, v);
          else if (u.kind === "price") setRange("price", u.usd, Math.round(v * 0.85), Math.round(v * 1.15));
          else setRange("qty", false, v, v);
          take(i, u.end);
          continue;
        }
      }
    }
    if (OUT.has(w)) filter.stock = "out";
    else if (LOW.has(w)) filter.stock = "low";
    else if (IN.has(w)) filter.stock ??= "in";
    else continue;
    used[i] = true;
  }

  const rest = words.filter((w, i) => !used[i] && !CHATTER.has(w) && !CHATTER.has(strip(w)) && !(isStopWord(w) && !isNum(w)) && !(aboutQty && QTY_WORD.has(strip(w))) && !PRICE_WORD.has(w));
  return { text: rest.join(" ").trim(), filter };
}

/** كلمات تصف ولا تسمّي: لون أو مقاس. «الزرقا» بعد «كاسات» تضييق لا بحث جديد. */
const ADJECTIVES = new Set(N("ازرق احمر اخضر اصفر ابيض اسود بني رمادي زهري برتقالي بنفسجي ذهبي بيج شفاف كبير صغير وسط طويل قصير عريض ثقيل خفيف ستانلس بلاستيك خشب زجاج نحاس المنيوم حديد جلد قطن سيراميك"));
const REFINE = set("بس فقط منهم منهن هدول هدوك منها كمان وبس");

/** متابعة لبحث سابق: مرشّحات فقط، أو وصف بلا اسم، أو «بس…». */
export function isFollowUp(input: string, next: ItemQuery): boolean {
  const words = rawWords(input);
  if (words.some((w) => REFINE.has(w))) return true;
  if (!next.text) return hasFilter(next.filter);
  return next.text.split(" ").every((w) => /^\d+(?:\.\d+)?$/.test(w) || ADJECTIVES.has(rootOf(strip(w))) || SIZE_UNIT.has(w));
}

/** يدمج المتابعة بالسابق: لون جديد يحل محل اللون القديم، والمرشّح الجديد محل نظيره. */
export function refineQuery(prev: ItemQuery, next: ItemQuery): ItemQuery {
  const added = next.text.split(" ").filter((w) => w && !REFINE.has(w));
  const roots = new Set(added.map(rootOf));
  const replacing = added.some((w) => ADJECTIVES.has(rootOf(w)));
  const kept = prev.text.split(" ").filter((w) => w && !roots.has(rootOf(w)) && !(replacing && ADJECTIVES.has(rootOf(w)) && sameFamily(rootOf(w), roots)));
  return { text: [...kept, ...added].join(" "), filter: { ...prev.filter, ...next.filter } };
}
const COLORS = new Set(N("ازرق احمر اخضر اصفر ابيض اسود بني رمادي زهري برتقالي بنفسجي ذهبي بيج شفاف"));
const SIZES = new Set(N("كبير صغير وسط"));
const sameFamily = (root: string, roots: ReadonlySet<string>) => [COLORS, SIZES].some((f) => f.has(root) && [...roots].some((r) => f.has(r)));

export interface Measured {
  price: number;
  onHand: number;
  low?: boolean;
  priceUsd?: number | null;
}

/** يطبّق المرشّحات والترتيب على نتائج مرتبة بالصلة. rate = سعر الدولار لمن حدّد السعر به. */
export function applyFilter<T>(items: readonly T[], f: ItemFilter, measure: (item: T) => Measured, rate?: number | null): T[] {
  const scale = f.usd && rate ? rate : 1;
  const out = items.filter((item) => {
    const m = measure(item);
    const price = f.usd && m.priceUsd != null ? m.priceUsd * scale : m.price;
    if (f.priceMin !== undefined && price < f.priceMin * scale - 1e-9) return false;
    if (f.priceMax !== undefined && price > f.priceMax * scale + 1e-9) return false;
    if (f.qtyMin !== undefined && m.onHand < f.qtyMin) return false;
    if (f.qtyMax !== undefined && m.onHand > f.qtyMax) return false;
    if (f.stock === "in" && m.onHand <= 0) return false;
    if (f.stock === "out" && m.onHand > 0) return false;
    if (f.stock === "low" && !m.low) return false;
    return true;
  });
  const by = f.sort;
  if (by) {
    const key = (item: T) => (by === "cheap" || by === "dear" ? measure(item).price : measure(item).onHand);
    out.sort((a, b) => (by === "cheap" || by === "least" ? key(a) - key(b) : key(b) - key(a)));
  }
  return out;
}

const ORDINALS: readonly [ReadonlySet<string>, number][] = [
  [set("الاول الاولى اول اولى"), 1],
  [set("التاني الثاني التانية الثانية تاني ثاني"), 2],
  [set("التالت الثالث التالتة الثالثة تالت ثالث"), 3],
  [set("الرابع الرابعة رابع"), 4],
  [set("الخامس الخامسة خامس"), 5],
  [set("السادس السادسة سادس"), 6],
  [set("السابع السابعة سابع"), 7],
  [set("التامن الثامن التامنة الثامنة"), 8],
];
const PICK_VERBS = set("افتح افتحلي اختار اختر خد خذ ضيف اضف حط حطلي بدي هات هاد هادا هاي رقم النتيجة نتيجة الصنف واحد");

/** «افتح التاني»، «رقم تلاتة»، «الأخير» ← ترتيب النتيجة (من 1)، أو null إن لم تكن اختياراً. */
export function pickedNumber(input: string, total: number): number | null {
  const words = rawWords(input);
  if (words.length === 0 || words.length > 4 || total === 0) return null;
  let n: number | null = null;
  const digits = digitizeWords(words);
  for (const w of words) {
    const bareWord = strip(w);
    const ordinal = ORDINALS.find(([names]) => names.has(bareWord))?.[1];
    if (ordinal) n = ordinal;
    else if (/^(ال)?اخير(ه)?$/.test(bareWord)) n = total;
  }
  if (n === null && words.some((w) => w === "رقم" || w === "النتيجه") && digits.some(isNum)) n = Number(digits.find(isNum));
  if (n === null || n < 1 || n > total) return null;
  // «الأول» مع اسم صنف ليست اختياراً («الدور الأول»)
  const others = words.filter((w) => !PICK_VERBS.has(strip(w)) && !ORDINALS.some(([names]) => names.has(strip(w))) && !/^(ال)?اخير(ه)?$/.test(strip(w)) && numberless(w));
  return others.length === 0 ? n : null;
}
const numberless = (w: string) => !isNum(digitizeWords([w])[0]);

/** ملخص يُقرأ صوتياً: «3 أصناف، أولها طقم كاسات أزرق». */
export function spokenSummary(names: readonly string[], asked: string): string {
  if (names.length === 0) return asked ? `لم أجد ${asked}` : "لا نتائج";
  if (names.length === 1) return names[0]!;
  return `${count(names.length, "item")}، أولها ${names[0]}`;
}
