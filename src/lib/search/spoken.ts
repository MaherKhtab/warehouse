// الأعداد والرموز المنطوقة: «خمسة وعشرين» ← 25، «ستين أربعين» ← 60 40، «تلات آلاف وخمسمية» ← 3500،
// و«اتش ال ام» ← HLM. وحدة نقية تأخذ كلمات موحّدة الإملاء (normalizeArabic) وتعيد كلمات.

type Kind = "unit" | "teen" | "ten" | "hundred" | "scale" | "fraction";

const table = (kind: Kind, src: string): [string, { v: number; kind: Kind }][] =>
  src.split(" ").map((p) => {
    const [w, v] = p.split("=") as [string, string];
    return [w, { v: Number(v), kind }];
  });

/** بالإملاء الموحّد (ة←ه، أ←ا، ئ←ي): فصحى وشامية كما يكتبها التعرف على الكلام. */
const NUMBERS = new Map<string, { v: number; kind: Kind }>([
  ...table(
    "unit",
    "صفر=0 واحد=1 واحده=1 وحده=1 اثنين=2 اثنان=2 اتنين=2 تنين=2 اثنتين=2 ثنتين=2 تنتين=2 ثلاثه=3 ثلاث=3 تلاته=3 تلات=3 تلت=3 اربعه=4 اربع=4 خمسه=5 خمس=5 سته=6 ست=6 سبعه=7 سبع=7 " +
      "ثمانيه=8 ثماني=8 ثمان=8 تمانيه=8 تماني=8 تمان=8 تمن=8 تسعه=9 تسع=9 عشره=10 عشر=10",
  ),
  ...table(
    "teen",
    "احدعش=11 حدعش=11 حداعش=11 احداعش=11 اطنعش=12 اتنعش=12 طنعش=12 تنعش=12 اثناعش=12 تلتعش=13 تلطعش=13 تلاتعش=13 تلاتطعش=13 تلتطعش=13 ثلاثطعش=13 اربعتعش=14 اربعطعش=14 ربعتعش=14 " +
      "خمستعش=15 خمسطعش=15 خمسه عشر=15 ستعش=16 ستطعش=16 سطعش=16 سبعتعش=17 سبعطعش=17 تمنتعش=18 تمنطعش=18 تمانطعش=18 ثمنطعش=18 تسعتعش=19 تسعطعش=19".replace("خمسه عشر=15 ", ""),
  ),
  ...table(
    "ten",
    "عشرين=20 عشرون=20 ثلاثين=30 ثلاثون=30 تلاتين=30 اربعين=40 اربعون=40 خمسين=50 خمسون=50 ستين=60 ستون=60 سبعين=70 سبعون=70 ثمانين=80 ثمانون=80 تمانين=80 تسعين=90 تسعون=90",
  ),
  ...table(
    "hundred",
    "ميه=100 مايه=100 ميت=100 ميتين=200 مايتين=200 ميتان=200 مايتان=200 متين=200 ثلاثميه=300 ثلاثمايه=300 تلاتميه=300 تلتميه=300 اربعميه=400 اربعمايه=400 ربعميه=400 خمسميه=500 خمسمايه=500 " +
      "ستميه=600 ستمايه=600 سبعميه=700 سبعمايه=700 ثمانميه=800 ثمانمايه=800 تمانميه=800 تمنميه=800 ثمنميه=800 تسعميه=900 تسعمايه=900",
  ),
  ...table("scale", "الف=1000 الاف=1000 تلاف=1000 الفين=2000 الفان=2000 مليون=1000000 ملايين=1000000 مليونين=2000000 مليار=1000000000 مليارين=2000000000"),
  ...table("fraction", "نص=0.5 نصف=0.5 ربع=0.25 ثلث=0.3333"),
]);

const DOUBLED = new Set([2e3, 2e6, 2e9]);
const magnitude = (k: Kind) => ({ fraction: 0, unit: 1, teen: 2, ten: 2, hundred: 3, scale: 4 })[k];

export function numberWord(word: string): number | null {
  return NUMBERS.get(word)?.v ?? null;
}

/**
 * يبدّل الكلمات العددية بأرقامها، ويترك ما سواها. «و» تصل أجزاء العدد الواحد؛ وعددان بلا «و» عددان («ستين أربعين»).
 * «ميه» وحدها قد تعني الماء؛ تُعدّ عدداً فقط حين يجاورها عدد أو يليها معدود — والأمان هنا للأصناف: يُرجع إليها كما هي.
 */
export function digitizeWords(words: readonly string[]): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    const read = readNumber(words, i);
    if (!read) {
      out.push(words[i]!);
      i++;
      continue;
    }
    out.push(String(Math.round(read.value * 1e4) / 1e4));
    i += read.used;
  }
  return out;
}

interface Piece {
  v: number;
  kind: Kind;
  /** سبقته «و» ملتصقة أو منفصلة. */
  joined: boolean;
  used: number;
}

function piece(words: readonly string[], at: number, inNumber: boolean): Piece | null {
  let i = at;
  let joined = false;
  if (inNumber && words[i] === "و") {
    joined = true;
    i++;
  }
  let w = words[i];
  if (w === undefined) return null;
  if (/^\d+(?:\.\d+)?$/.test(w)) {
    const v = Number(w);
    const kind: Kind = v < 1 ? "fraction" : v <= 10 ? "unit" : v < 20 ? "teen" : v < 100 ? "ten" : v < 1000 ? "hundred" : "scale";
    return { v, kind: kind === "scale" ? "hundred" : kind, joined, used: i - at + 1 };
  }
  let n = NUMBERS.get(w);
  if (!n && w.startsWith("و") && w.length > 2) {
    w = w.slice(1);
    n = NUMBERS.get(w);
    if (n && inNumber) joined = true;
    else if (n && !inNumber) return { ...n, joined: true, used: i - at + 1 };
  }
  // «ثلاثة عشر»
  if (n?.kind === "unit" && n.v > 0 && n.v < 10 && (words[i + 1] === "عشر" || words[i + 1] === "عشره")) return { v: n.v + 10, kind: "teen", joined, used: i - at + 2 };
  return n ? { ...n, joined, used: i - at + 1 } : null;
}

function readNumber(words: readonly string[], at: number): { value: number; used: number } | null {
  const first = piece(words, at, false);
  if (!first) return null;
  const literal = /^\d/.test(words[at]!);
  let total = 0; // ما اكتمل بمقياسه (آلاف، ملايين)
  let current = 0; // ما دون الألف
  let scale = 1; // آخر مقياس، لكسر «مليون ونص»
  let last: Kind = first.kind;
  if (first.kind === "scale") {
    total = first.v;
    scale = DOUBLED.has(first.v) ? first.v / 2 : first.v;
  } else current = first.v;
  let used = first.used;
  for (;;) {
    const p = piece(words, at + used, true);
    if (!p) break;
    if (p.kind === "scale" && !p.joined) {
      if (DOUBLED.has(p.v) || current === 0) break;
      total += current * p.v; // «خمسين ألف»، «تلات آلاف»
      scale = p.v;
      current = 0;
      last = "scale";
    } else if (p.kind === "hundred" && p.v === 100 && !p.joined && last === "unit" && current >= 3 && current <= 9) {
      current *= 100; // «تلات مية»
      last = "hundred";
    } else if (p.joined && p.kind === "fraction") {
      if (last === "scale") total += p.v * scale; // «مليون ونص»
      else current += p.v; // «عشرة ونص»
      used += p.used;
      break;
    } else if (p.joined && p.kind === "scale" && last === "scale" && p.v < scale) {
      total += p.v; // «مليون وألف»
      scale = p.v;
    } else if (p.joined && !/^\d/.test(words[at + used]!) && canFollow(last, p.kind) && !(last === "unit" && current === 10)) {
      // «خمسمية وخمسين ألف»: ما بعد العدد الأول قد يكون له مقياسه
      current += p.v;
      last = last === "unit" && p.kind === "ten" ? "ten" : p.kind;
    } else break;
    used += p.used;
  }
  // رقم مكتوب وحده يبقى كما كُتب
  return literal && used === 1 ? null : { value: total + current, used };
}

/** «خمسة وعشرين»، «مية وخمسة»، «مية وخمسين»، «ألف ومية». */
function canFollow(prev: Kind, next: Kind): boolean {
  if (prev === "unit") return next === "ten";
  return magnitude(next) < magnitude(prev);
}

// ── رموز تُتهجّى بأسماء الحروف الإنجليزية ──
const LETTERS: Readonly<Record<string, string>> = {
  اي: "aei", ايه: "a", بي: "bp", سي: "c", دي: "d", اف: "f", جي: "gj", اتش: "h", ايتش: "h", اش: "h", جاي: "j", كي: "k", كيه: "k", ال: "l", ايل: "l", ام: "m", ان: "n", او: "o", كيو: "q", ار: "r", اس: "s",
  تي: "t", يو: "u", في: "v", دبليو: "w", اكس: "x", واي: "y", زد: "z", زي: "z",
};

/**
 * رموز محتملة لما تُهجّي حرفاً حرفاً: «اتش ال ام شرطة واي» ← hlmy. الحرف الملتبس (B/P) يعطي أكثر من احتمال،
 * والفهرس يختار الموجود منها. فارغة إن لم يكن النص تهجئة.
 */
export function spokenCodes(words: readonly string[]): string[] {
  let codes = [""];
  let letters = 0;
  for (const w of words) {
    if (/^(شرطه|داش|ناقص|نقطه|سلاش)$/.test(w)) continue;
    const options = /^[a-z0-9]+$/.test(w) ? [w] : LETTERS[w] ? [...LETTERS[w]] : null;
    if (!options) return [];
    if (!/^\d+$/.test(w)) letters++;
    codes = codes.flatMap((c) => options.map((o) => c + o)).slice(0, 64);
  }
  return words.length >= 2 && letters >= 1 ? codes : [];
}

/** أرقام تُملى واحداً واحداً: «صفر تسعة أربعة أربعة» ← 0944. تعيد null إن لم تكن إملاءً (أربعة أرقام مفردة فأكثر). */
export function dictatedDigits(words: readonly string[]): string | null {
  const parts = words.map((w) => (/^\d+$/.test(w) ? w : NUMBERS.get(w)?.kind === "unit" ? String(NUMBERS.get(w)!.v) : null));
  return parts.length >= 4 && parts.every((p) => p !== null) ? parts.join("") : null;
}
