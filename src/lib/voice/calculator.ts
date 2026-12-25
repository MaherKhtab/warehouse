// الحاسبة الصوتية: تفهم جملة عربية (فصحى أو شامية) أو رموزاً مكتوبة وتحسبها.
//   «تلاتة ضرب ألفين وخمسمية زائد عشرة بالمية»  ← 3 × 2500 + 10% = 8250
//   «عشرين بالمية من مليون ونص»                 ← 300000
//   «كم مية دولار بالليرة» (مع سعر الصرف)        ← 100 × السعر
// دالة نقية تعمل دون اتصال؛ النتيجة تُعرض وتُقرأ صوتياً ولا تُطبَّق على شيء دون المستخدم.
import { normalizeArabic } from "./interpret";

type Op = "+" | "-" | "*" | "/";
type Token = { t: "num"; v: number; percent?: boolean } | { t: "op"; v: Op } | { t: "of" };

const W = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [normalizeArabic(k), v]));

const UNITS = W({
  صفر: 0, واحد: 1, واحدة: 1, وحدة: 1, اثنين: 2, اثنان: 2, اتنين: 2, تنين: 2, ثنتين: 2, ثلاث: 3, ثلاثة: 3, تلات: 3, تلاتة: 3,
  أربع: 4, أربعة: 4, اربع: 4, خمس: 5, خمسة: 5, ست: 6, ستة: 6, سبع: 7, سبعة: 7, ثمان: 8, ثمانية: 8, ثماني: 8, تمان: 8, تمانية: 8,
  تسع: 9, تسعة: 9, عشر: 10, عشرة: 10,
});
const TEENS = W({
  "أحد عشر": 11, حداعش: 11, احداعش: 11, حدعش: 11, اتنعش: 12, طنعش: 12, "اثنا عشر": 12, "اثني عشر": 12, تلتطعش: 13, تلاتطعش: 13,
  اربعطعش: 14, ربعطعش: 14, خمستعش: 15, خمسطعش: 15, ستعش: 16, ستطعش: 16, سبعطعش: 17, تمنطعش: 18, تمانطعش: 18, تسعطعش: 19,
});
const TENS = W({
  عشرين: 20, عشرون: 20, ثلاثين: 30, ثلاثون: 30, تلاتين: 30, أربعين: 40, أربعون: 40, خمسين: 50, خمسون: 50, ستين: 60, ستون: 60,
  سبعين: 70, سبعون: 70, ثمانين: 80, ثمانون: 80, تمانين: 80, تسعين: 90, تسعون: 90,
});
const HUNDREDS = W({
  مية: 100, مئة: 100, مائة: 100, ميه: 100, مئتين: 200, مئتان: 200, ميتين: 200, متين: 200, مائتين: 200,
  ثلاثمئة: 300, ثلاثمية: 300, تلتمية: 300, تلاتمية: 300, أربعمئة: 400, أربعمية: 400, ربعمية: 400, خمسمئة: 500, خمسمية: 500,
  ستمئة: 600, ستمية: 600, سبعمئة: 700, سبعمية: 700, ثمانمئة: 800, ثمنمية: 800, تمنمية: 800, تسعمئة: 900, تسعمية: 900,
});
const SCALES = W({ ألف: 1e3, الف: 1e3, آلاف: 1e3, الاف: 1e3, تلاف: 1e3, ألفين: 2e3, ألفان: 2e3, مليون: 1e6, ملايين: 1e6, مليونين: 2e6, مليار: 1e9, مليارين: 2e9 });
const FRACTIONS = W({ نص: 0.5, نصف: 0.5, ربع: 0.25, ثلث: 1 / 3, تلت: 1 / 3 });

const OPS: readonly [Op, readonly string[]][] = [
  ["+", ["زائد", "زايد", "ضيف", "اضف", "مع"]],
  ["-", ["ناقص", "الا", "اطرح", "خصم"]],
  ["*", ["ضرب", "ضربي", "في", "بـ", "×"]],
  ["/", ["على", "علي", "تقسيم", "قسمة", "قسمه", "مقسوم", "÷"]],
];
const PERCENT_WORDS = ["بالمية", "بالميه", "بالمئة", "بالمئه", "بالمائة", "بالمائه", "%", "بالميةمن"].map(normalizeArabic);
const FILLER = new Set(["كم", "قديش", "شقد", "احسب", "حساب", "يساوي", "بيساوي", "النتيجه", "هو", "هي", "يعني", "تقريبا", "ليره", "ليرات", "سوري", "دولار", "دولارات"].map(normalizeArabic));

function opOf(word: string): Op | null {
  for (const [op, words] of OPS) if (words.some((w) => normalizeArabic(w) === word)) return op;
  return null;
}

/** قيمة كلمة عددية (مع «و» ملتصقة). */
function numWord(word: string): { v: number; kind: "unit" | "teen" | "ten" | "hundred" | "scale" | "fraction" } | null {
  const tryWord = (w: string) =>
    w in UNITS ? { v: UNITS[w]!, kind: "unit" as const } :
    w in TEENS ? { v: TEENS[w]!, kind: "teen" as const } :
    w in TENS ? { v: TENS[w]!, kind: "ten" as const } :
    w in HUNDREDS ? { v: HUNDREDS[w]!, kind: "hundred" as const } :
    w in SCALES ? { v: SCALES[w]!, kind: "scale" as const } :
    w in FRACTIONS ? { v: FRACTIONS[w]!, kind: "fraction" as const } : null;
  return tryWord(word) ?? (word.startsWith("و") && word.length > 2 ? tryWord(word.slice(1)) : null);
}

/** يقرأ عدداً من كلمات متتالية بدءاً من i. يعيد القيمة وعدد الكلمات المستهلكة. */
function readWordNumber(words: readonly string[], i: number): { value: number; used: number } | null {
  let total = 0;
  let current = 0;
  let used = 0;
  let any = false;
  for (let k = i; k < words.length; k++) {
    const w = words[k]!;
    if (w === "و" && any) {
      used++;
      continue;
    }
    // «ثلاثة عشر» = 13
    const pair = `${w} ${words[k + 1] ?? ""}`;
    if (pair in TEENS) {
      current += TEENS[pair]!;
      used += 2;
      k++;
      any = true;
      continue;
    }
    // رقم مكتوب داخل سلسلة كلمات: «3 آلاف»، «2.5 مليون»
    if (/^\d+(\.\d+)?$/.test(w) && !any) {
      current = Number(w);
      used++;
      any = true;
      continue;
    }
    const n = numWord(w);
    if (!n) break;
    if (n.kind === "unit" && (words[k + 1] === "عشر" || words[k + 1] === "عشره") && n.v > 0 && n.v < 10) {
      current += n.v + 10;
      used += 2;
      k++;
    } else if (n.kind === "scale") {
      const base = n.v === 2e3 || n.v === 2e6 || n.v === 2e9 ? n.v : (current || 1) * n.v;
      total += n.v === 2e3 || n.v === 2e6 || n.v === 2e9 ? n.v : base;
      current = 0;
      used++;
    } else if (n.kind === "hundred" && n.v === 100 && current > 0 && current < 10) {
      current *= 100;
      used++;
    } else if (n.kind === "fraction") {
      // «مليون ونص» = 1.5 مليون ؛ «عشرة ونص» = 10.5
      if (current === 0 && total > 0) {
        const lastScale = [1e9, 1e6, 1e3].find((s) => total % s === 0 && total >= s) ?? 1;
        total += n.v * lastScale;
      } else {
        current += n.v;
      }
      used++;
    } else {
      current += n.v;
      used++;
    }
    any = true;
  }
  return any ? { value: total + current, used } : null;
}

export interface CalcResult {
  /** التعبير المفهوم بالرموز. */
  expression: string;
  value: number;
  /** للعرض: بفواصل وخانات معقولة. */
  display: string;
  /** عملة النتيجة إن طُلب تحويل. */
  currency?: "USD" | "BASE";
}

function fmt(n: number): string {
  const rounded = Math.round(n * 10_000) / 10_000;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(rounded);
}

function tokenize(input: string): Token[] {
  const norm = normalizeArabic(input)
    .replace(/[٬،,](?=\d{3}\b)/g, "") // فواصل الآلاف
    .replace(/(\d)\s*[x×*]\s*(\d)/g, "$1 × $2")
    .replace(/([+\-*/×÷%()])/g, " $1 ")
    .replace(/في الميه|في المئه|في المايه|في الميه/g, "بالميه")
    .replace(/\s+/g, " ")
    .trim();
  const words = norm.split(" ").filter(Boolean);
  const tokens: Token[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (PERCENT_WORDS.includes(w) || w === "%") {
      const last = tokens[tokens.length - 1];
      if (last?.t === "num") last.percent = true;
      continue;
    }
    if (w === "من" && tokens[tokens.length - 1]?.t === "num" && (tokens[tokens.length - 1] as { percent?: boolean }).percent) {
      tokens.push({ t: "of" });
      continue;
    }
    if (w === "نسبه" || w === "نسبة") continue;
    if (w === "+" || w === "-" || w === "*" || w === "/" || w === "×" || w === "÷") {
      tokens.push({ t: "op", v: w === "×" ? "*" : w === "÷" ? "/" : (w as Op) });
      continue;
    }
    const op = opOf(w);
    if (op && tokens.length > 0 && tokens[tokens.length - 1]!.t === "num") {
      tokens.push({ t: "op", v: op });
      continue;
    }
    if (/^\d+(\.\d+)?$/.test(w)) {
      // «3 آلاف» / «2.5 مليون»
      const scale = numWord(words[i + 1] ?? "");
      if (scale?.kind === "scale") {
        const rest = readWordNumber(words, i);
        if (rest) {
          tokens.push({ t: "num", v: rest.value });
          i += rest.used - 1;
          continue;
        }
      }
      tokens.push({ t: "num", v: Number(w) });
      continue;
    }
    const n = readWordNumber(words, i);
    if (n) {
      tokens.push({ t: "num", v: n.value });
      i += n.used - 1;
      continue;
    }
    if (FILLER.has(w)) continue;
  }
  return tokens;
}

/** الأعداد المذكورة في جملة، بالترتيب («خمسين ألف» = 50000، «مليون ونص» = 1500000). */
export function readNumbers(input: string): number[] {
  return tokenize(input).flatMap((t) => (t.t === "num" ? [t.v] : []));
}

type Operand = number | { pct: number };
const isPct = (v: Operand): v is { pct: number } => typeof v === "object";
const plain = (v: Operand) => (isPct(v) ? v.pct / 100 : v);

/** يحسب قائمة الرموز: «X بالمية من Y» أولاً، ثم الضرب والقسمة، ثم الجمع والطرح («A + 10%» = A × 1.1). */
function evaluate(tokens: readonly Token[]): { value: number; expression: string } | null {
  const t: Token[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (tok.t === "of") {
      const prev = t.pop();
      const next = tokens[i + 1];
      if (prev?.t !== "num" || next?.t !== "num") return null;
      t.push({ t: "num", v: (next.v * prev.v) / 100 });
      i++;
      continue;
    }
    t.push(tok);
  }
  const vals: Operand[] = [];
  const ops: Op[] = [];
  const parts: string[] = [];
  for (const tok of t) {
    if (tok.t === "num") {
      if (vals.length > ops.length) {
        ops.push("+"); // رقمان متتاليان بلا عملية
        parts.push("+");
      }
      vals.push(tok.percent ? { pct: tok.v } : tok.v);
      parts.push(tok.percent ? `${fmt(tok.v)}%` : fmt(tok.v));
    } else if (tok.t === "op") {
      if (vals.length === ops.length) return null;
      ops.push(tok.v);
      parts.push(tok.v === "*" ? "×" : tok.v === "/" ? "÷" : tok.v);
    }
  }
  if (vals.length === 0 || vals.length !== ops.length + 1) return null;

  const terms: Operand[] = [vals[0]!];
  const addOps: Op[] = [];
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]!;
    const rhs = vals[i + 1]!;
    if (op === "*" || op === "/") {
      const lhs = plain(terms.pop()!);
      const r = plain(rhs);
      if (op === "/" && r === 0) return null;
      terms.push(op === "*" ? lhs * r : lhs / r);
    } else {
      addOps.push(op);
      terms.push(rhs);
    }
  }
  let acc = plain(terms[0]!);
  for (let i = 0; i < addOps.length; i++) {
    const rhs = terms[i + 1]!;
    if (isPct(rhs)) acc = addOps[i] === "+" ? acc * (1 + rhs.pct / 100) : acc * (1 - rhs.pct / 100);
    else acc = addOps[i] === "+" ? acc + rhs : acc - rhs;
  }
  return Number.isFinite(acc) ? { value: acc, expression: parts.join(" ") } : null;
}

/**
 * يحسب جملة. rate = سعر الدولار بالعملة الأساسية لطلبات التحويل («بالليرة» / «بالدولار»).
 * يعيد null إن لم يفهم حساباً.
 */
export function calculate(input: string, opts: { rate?: number } = {}): CalcResult | null {
  const norm = normalizeArabic(input);
  const toBase = /(بالليره|بالسوري|بالليرات|كم ليره|كم سوري)/.test(norm) && /دولار/.test(norm);
  const toUsd = /(بالدولار|كم دولار)/.test(norm) && /(ليره|ليرات|سوري)/.test(norm);
  const r = evaluate(tokenize(input));
  if (!r) return null;
  if ((toBase || toUsd) && opts.rate && opts.rate > 0) {
    const value = toBase ? r.value * opts.rate : r.value / opts.rate;
    return {
      expression: toBase ? `${r.expression} × ${fmt(opts.rate)}` : `${r.expression} ÷ ${fmt(opts.rate)}`,
      value,
      display: fmt(value),
      currency: toBase ? "BASE" : "USD",
    };
  }
  return { expression: r.expression, value: r.value, display: fmt(r.value) };
}

/** نص يُقرأ صوتياً للنتيجة. */
export function spokenResult(r: CalcResult, baseCurrencyName = "ليرة"): string {
  const unit = r.currency === "USD" ? " دولار" : r.currency === "BASE" ? ` ${baseCurrencyName}` : "";
  return `النتيجة ${r.display.replace(/,/g, "")}${unit}`;
}
