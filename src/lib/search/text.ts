// نص البحث العربي: توحيد الكتابة، وردّ الكلمة إلى أصلها، ومعجم المرادفات والألوان والجموع بلهجة بلاد الشام.
// «الكاسات الزرقا» و«كاسة أزرق» و«أكواب زرقاء» تلتقي على الأصل نفسه. وحدة نقية تعمل في المتصفح والخادم.
import { latinDigits } from "../numbers";
import { digitizeWords } from "./spoken";

/** توحيد الإملاء: بلا تشكيل ولا تطويل، ألف واحدة، ة←ه، ى←ي، وأرقام لاتينية، وأحرف صغيرة. */
export function normalizeArabic(input: string): string {
  return latinDigits(
    input
      .replace(/[\u064B-\u065F\u0670\u0640\u200c-\u200f]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي"),
  )
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** كلمات النص كما كُتبت بعد التوحيد: بلا علامات ترقيم، والمقاس «60×40» يُفصل إلى أعداده. */
export function rawWords(input: string): string[] {
  return normalizeArabic(input)
    .replace(/(\d)\s*[x×*]\s*(?=\d)/g, "$1 ")
    .replace(/(\d)(?=[^\d\s.])/g, "$1 ")
    .replace(/([^\d\s.])(?=\d)/g, "$1 ")
    .replace(/[^\p{L}\p{N}.\s]/gu, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^\.+|\.+$/g, ""))
    .filter(Boolean);
}

/** الكلمات والأعداد المنطوقة أرقاماً: «كرتون ستين أربعين» ← كرتون 60 40. للفهرس والسؤال معاً فيتطابقان. */
export function wordsOf(input: string): string[] {
  return digitizeWords(rawWords(input));
}

// ── المعجم: كل سطر كلمات بمعنى واحد عند صاحب المحل. الأولى هي الأصل ──
const GROUPS: readonly string[] = [
  // الألوان بصيغها
  "ازرق زرقا زرقاء زرق كحلي نيلي", "احمر حمرا حمراء حمر", "اخضر خضرا خضراء خضر", "اصفر صفرا صفراء صفر", "ابيض بيضا بيضاء بيض", "اسود سودا سوداء سود",
  "بني بنيه", "رمادي رماديه رصاصي فضي", "زهري زهريه وردي ورديه بمبي", "برتقالي برتقاليه", "بنفسجي بنفسجيه موف", "ذهبي ذهبيه دهبي دهبيه", "بيج سكري كريمي", "شفاف شفافه",
  // المقاسات
  "كبير كبيره كبار", "صغير صغيره صغار زغير زغيره زغار", "وسط وسطاني متوسط متوسطه", "طويل طويله", "قصير قصيره", "عريض عريضه", "ثقيل ثقيله تقيل تقيله", "خفيف خفيفه",
  // المطبخ والمنزل
  "كاس كاسه كاسات كوب اكواب كوبايه كبايه كبايات كووس", "صحن صحون طبق اطباق صحنيه", "طنجره طناجر طنجر قدر قدور حله حلل تنجره", "مقلايه مقلاه مقلاية مقالي قلايه قلايات",
  "ملعقه ملاعق معلقه معالق", "شوكه شوك", "سكين سكاكين سكينه", "غلايه غلايات كتل سخان ابريق اباريق", "خلاط خلاطات بلندر", "طقم اطقم طقوم سيت مجموعه", "صينيه صواني", "فنجان فناجين",
  "مكنسه مكانس شفاط", "مكوايه مكواه مكاوي", "مروحه مراوح", "سله سلات سلال", "منشفه مناشف بشكير بشاكير", "شرشف شراشف ملايه", "مخده مخدات وساده وسائد", "سجاده سجاد سجادات بساط",
  "ممسحه مماسح شرشوبه", "سطل سطول دلو", "علبه علب حافظه حافظات", "مرطبان مرطبانات قطرميز برطمان", "برميل براميل", "لمبه لمبات مصباح مصابيح", "ثلاجه براد برادات تلاجه", "غساله غسالات", "فرن افران", "ميكرويف مايكرويف",
  // المستودع والعدة
  "كرتون كرتونه كراتين صندوق صناديق بوكس", "شريط اشرطه لزيق لزاق تيب سكوتش", "لفافه لفافات رول رولات", "ستريتش نايلون تغليف", "طبليه طبالي طبليات بالته بالتات باليت", "خوذه خوذ خوذات خوده طاسه",
  "قفاز قفازات كفوف كف كفه", "ستره سترات جاكيت جاكيته صدريه", "ملصق ملصقات ليبل ليبلات ستيكر ستيكرات", "ماسح ماسحات قاري سكانر", "قاطعه قاطعات قطاعه مشرط كتر", "لاصق غراء غرا صمغ",
  "مفك مفكات", "مفتاح مفاتيح", "برغي براغي", "مسمار مسامير", "شاكوش شواكيش مطرقه", "دريل مقدح مثقاب", "بطاريه بطاريات", "شاحن شواحن", "كبل كبلات كابل كوابل سلك اسلاك", "حذاء احذيه بوط", "نظاره نظارات",
  // المواد
  "ستانلس ستيل ستينلس ستالس stainless steel", "بلاستيك بلاستيكيه بلاستك", "خشب خشبي خشبيه", "زجاج زجاجي زجاجيه قزاز ازاز", "نحاس نحاسي", "المنيوم الومنيوم", "حديد حديدي معدن معدني", "كهربا كهرباء كهربايي كهربايه",
  "جلد جلدي", "قطن قطني", "سيراميك خزف بورسلان",
  // وحدات تُنطق وتُكتب
  "سم سنتي سانتي سنتيمتر سانتيمتر", "مم ملم ميلي ميليمتر", "كغ كيلو كيلوغرام كغم", "لتر ليتر لترات", "متر امتار", "واط وات",
  // محل وزبون
  "تجاري تجاريه", "مكتب مكتبي مكتبيه",
];

const CANON = new Map<string, string>();
for (const g of GROUPS) {
  const words = g.split(" ").map(normalizeArabic);
  for (const w of words) if (!CANON.has(w)) CANON.set(w, words[0]!);
}

/** كلمات لا تميّز صنفاً عن آخر. */
const STOP = new Set(
  "من الي على علي في عن مع او و ال هذا هاد هاي هذه ذلك يلي اللي الي لل ب ل ما لا هل يا هو هي كل شي شيء نوع انواع صنف اصناف منتج منتجات عدد كميه الكميه".split(" ").map(normalizeArabic),
);
export const isStopWord = (w: string): boolean => STOP.has(w);

const bare = (w: string) => (w.startsWith("ال") && w.length > 4 ? w.slice(2) : w.startsWith("لل") && w.length > 4 ? w.slice(2) : w);

/**
 * أصل الكلمة: من المعجم إن وُجدت، وإلا بحذف «ال» وعلامات الجمع والتأنيث.
 * «الخوذات» و«خوذة» ← «خوذه»؛ «مزدوجة» ← «مزدوج».
 */
export function rootOf(word: string): string {
  const w = bare(word);
  const known = CANON.get(word) ?? CANON.get(w);
  if (known) return known;
  if (!/[\u0600-\u06ff]/.test(w) || w.length < 4) return w;
  // حرف ملتصق: «بصندوق»، «والخوذة»
  for (const p of ["و", "ب", "ف", "ك"]) {
    if (w.startsWith(p) && w.length > 4) {
      const rest = CANON.get(bare(w.slice(1)));
      if (rest) return rest;
    }
  }
  for (const [suffix, min] of [["ات", 5], ["ين", 5], ["ون", 5], ["يه", 5], ["ه", 4], ["ي", 5]] as const) {
    if (w.endsWith(suffix) && w.length >= min) {
      const cut = w.slice(0, -suffix.length);
      return CANON.get(cut) ?? CANON.get(`${cut}ه`) ?? cut;
    }
  }
  return w;
}

// ── السمع: كلمات تُكتب مختلفة وتُنطق واحدة ──
const SOUND: Readonly<Record<string, string>> = {
  ث: "ت", ط: "ت", ذ: "د", ض: "د", ظ: "د", ز: "د", ص: "س", ق: "ك", غ: "ك", ج: "ك", گ: "ك", خ: "ح", ه: "ح", ء: "", ع: "", چ: "ش", ڤ: "ف", پ: "ب",
};
/** هيكل نطق الكلمة: الأصوات المتقاربة واحدة، وبلا حروف المد. «تيفال» و«طيفال» ← «تفل». */
export function soundOf(word: string): string {
  const w = bare(word);
  let out = "";
  for (const ch of w) {
    if (ch === "ا" || ch === "و" || ch === "ي") continue;
    const s = SOUND[ch] ?? ch;
    if (s && out[out.length - 1] !== s) out += s;
  }
  return out;
}

const AR_LATIN: Readonly<Record<string, string>> = {
  ب: "b", ت: "t", ث: "t", ج: "g", ح: "h", خ: "k", د: "d", ذ: "z", ر: "r", ز: "z", س: "s", ش: "s", ص: "s", ض: "d", ط: "t", ظ: "z", ع: "", غ: "g",
  ف: "f", ق: "k", ك: "k", ل: "l", م: "m", ن: "n", ه: "h", چ: "c", ڤ: "f", پ: "b", گ: "g",
};
const LATIN_SAME: Readonly<Record<string, string>> = { p: "b", v: "f", q: "k", c: "k", x: "ks", j: "g", w: "", y: "", h: "h" };

/** هيكل لاتيني موحّد للكلمة العربية أو الإنجليزية: «سامسونج» و Samsung ← «smsng»، «تيفال» و Tefal ← «tfl». */
export function latinSkeleton(word: string): string {
  const w = bare(word).replace(/sh|ch/g, "s").replace(/ph/g, "f").replace(/ck/g, "k");
  let out = "";
  for (const ch of w) {
    let s = AR_LATIN[ch];
    if (s === undefined) s = /[aeiou]/.test(ch) ? "" : (LATIN_SAME[ch] ?? (/[a-z]/.test(ch) ? ch : ""));
    for (const c of s) if (out[out.length - 1] !== c) out += c;
  }
  return out;
}

/** مسافة التحرير (إضافة، حذف، تبديل، قلب حرفين متجاورين) بحد أقصى؛ يعيد max+1 متى تجاوزه. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(row[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2]! + 1);
      row.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length]!;
}
