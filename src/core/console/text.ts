// أساس فهم الكلام في غرفة التحكم: تقطيع الجملة العربية، أشكال الكلمة، الأعداد والترتيب والمُدد (فصحى وشامية)،
// والمطابقة التقريبية لأخطاء السمع والكتابة. وحدة نقية بلا قاعدة بيانات.
import { normalizeArabic } from "../../lib/voice/interpret";

export interface Tok {
  /** الكلمة كما كُتبت (للتسميات الجديدة: «سمّي الفئة القسم»). */
  readonly raw: string;
  /** بعد التوحيد: ة→ه، أ→ا، بلا تشكيل. */
  readonly n: string;
  readonly start: number;
  readonly end: number;
  /** قبلها فاصلة أو نقطة أو سطر جديد. */
  readonly brk: boolean;
}

/** رقم هاتف مكتوب أو منطوق على دفعات («0985 414 993»، «+963 985-414-993») يصير كلمة واحدة، فلا تُقرأ أجزاؤه أرقام زبائن. */
export function joinPhones(text: string): string {
  return text.replace(/(?<![\d٠-٩])(?:\+|[0٠])[\d٠-٩](?:[ \-]?[\d٠-٩]){6,13}(?![\d٠-٩])/g, (m) => m.replace(/[ -]/g, ""));
}

const WORD = /[\p{L}\p{M}\p{N}]+(?:[-_.][\p{L}\p{N}]+)*|#/gu;

export function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  let last = 0;
  for (const m of text.matchAll(WORD)) {
    const start = m.index;
    const raw = m[0];
    out.push({ raw, n: raw === "#" ? "رقم" : normalizeArabic(raw), start, end: start + raw.length, brk: /[،,؛;:.\n!؟?/]/.test(text.slice(last, start)) });
    last = start + raw.length;
  }
  return out;
}

/**
 * أشكال محتملة للكلمة بعد إزالة الواو والفاء وحروف الجر و«ال»: «والجرد» ← جرد، «للشحن» ← شحن، «بالباركود» ← باركود.
 * الشكل الأصلي أولاً: «وحدات» و«باركود» لا تُقصّان إلا كاحتمال إضافي.
 */
export function shapes(n: string): string[] {
  const out = new Set<string>([n]);
  const noConj = /^[وف]./.test(n) && n.length > 3 ? [n, n.slice(1)] : [n];
  for (const w of noConj) {
    out.add(w);
    if (w.startsWith("ال") && w.length > 4) out.add(w.slice(2));
    if (/^[بكل]ال/.test(w) && w.length > 5) out.add(w.slice(3));
    if (w.startsWith("لل") && w.length > 4) out.add(w.slice(2));
    if (/^[بل]/.test(w) && w.length > 4) out.add(w.slice(1));
  }
  return [...out];
}

/** الشكل المجرّد لكلمة في القاموس (بلا «ال»). */
export function bare(word: string): string {
  const n = normalizeArabic(word);
  return n.startsWith("ال") && n.length > 4 ? n.slice(2) : n;
}

export function bareWords(phrase: string): string[] {
  return tokenize(phrase).map((t, i) => {
    const n = i > 0 && t.n.startsWith("و") && t.n.length > 4 && t.n[1] === "ا" && t.n[2] === "ل" ? t.n.slice(1) : t.n;
    return n.startsWith("ال") && n.length > 4 ? n.slice(2) : n;
  });
}

export function isWord(t: Tok | undefined, words: ReadonlySet<string>): boolean {
  return t !== undefined && shapes(t.n).some((s) => words.has(s));
}

/** يبني مجموعة كلمات موحّدة للمطابقة (مع «ال» وبدونها). */
export function wordSet(...words: string[]): ReadonlySet<string> {
  const out = new Set<string>();
  for (const w of words.flatMap((x) => x.split(" ")).filter(Boolean)) {
    out.add(normalizeArabic(w));
    out.add(bare(w));
  }
  return out;
}

/** مسافة التحرير (كلمات قصيرة). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min((prev[j] as number) + 1, (cur[j - 1] as number) + 1, (prev[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length] as number;
}

/** خطأ سمع أو كتابة مقبول: حرف واحد في الكلمات المتوسطة، وحرفان في الطويلة. */
export function close(a: string, b: string): boolean {
  const len = Math.min(a.length, b.length);
  if (len < 4 || Math.abs(a.length - b.length) > 2) return false;
  return editDistance(a, b) <= (len >= 7 ? 2 : 1);
}

// ── الأعداد ──

const W = (o: Record<string, number>) => new Map(Object.entries(o).map(([k, v]) => [normalizeArabic(k), v]));
const ONES = W({
  واحد: 1, واحدة: 1, اثنين: 2, اتنين: 2, تنين: 2, اثنان: 2, اثنتين: 2, ثنتين: 2, تنتين: 2, ثلاثة: 3, ثلاث: 3, تلاتة: 3, تلات: 3, تلت: 3, أربعة: 4, أربع: 4,
  خمسة: 5, خمس: 5, ستة: 6, ست: 6, سبعة: 7, سبع: 7, ثمانية: 8, ثماني: 8, تمانية: 8, تمن: 8, تمان: 8, تسعة: 9, تسع: 9, عشرة: 10, عشر: 10,
  حداعش: 11, احدعش: 11, اتنعش: 12, اطنعش: 12, طنعش: 12, تلتطعش: 13, أربعطعش: 14, خمسطعش: 15, ستطعش: 16, سبعطعش: 17, تمنطعش: 18, تسعطعش: 19,
});
const TENS = W({ عشرين: 20, عشرون: 20, ثلاثين: 30, تلاتين: 30, ثلاثون: 30, أربعين: 40, أربعون: 40, خمسين: 50, خمسون: 50, ستين: 60, ستون: 60, سبعين: 70, سبعون: 70, ثمانين: 80, تمانين: 80, ثمانون: 80, تسعين: 90, تسعون: 90, مية: 100, مئة: 100, مائة: 100, ميتين: 200, مئتين: 200 });
const ORDINALS = W({
  الأول: 1, أول: 1, الاولى: 1, الثاني: 2, التاني: 2, الثالث: 3, التالت: 3, الرابع: 4, الخامس: 5, السادس: 6, السابع: 7, الثامن: 8, التامن: 8, التاسع: 9, العاشر: 10,
});

/** عدد يبدأ عند i: «12»، «خمسة وعشرين»، «تلاتة». يعيد القيمة وعدد الكلمات المستهلكة. */
export function readNumber(toks: readonly Tok[], i: number): { value: number; used: number } | null {
  const t = toks[i];
  if (!t) return null;
  const digits = /^[وبل]?(\d{1,6})$/.exec(t.n);
  if (digits) return { value: Number(digits[1]), used: 1 };
  let value = 0;
  let used = 0;
  for (let k = i; k < toks.length && used < 4; k++) {
    const w = (toks[k] as Tok).n;
    const x = used > 0 && w.startsWith("و") ? w.slice(1) : w;
    const forms = [x, ...(used === 0 && /^[ول]/.test(x) && x.length > 3 ? [x.slice(1)] : [])];
    const one = forms.map((f) => ONES.get(f)).find((v) => v !== undefined);
    const ten = forms.map((f) => TENS.get(f)).find((v) => v !== undefined);
    if (used > 0 && !w.startsWith("و") && w !== "عشر" && w !== "عشره") break;
    if ((w === "عشر" || w === "عشره") && used === 1 && value >= 1 && value <= 9) {
      value += 10;
      used++;
      break;
    }
    if (one === undefined && ten === undefined) break;
    // «خمسة وعشرين» = 25؛ «واحد وتلاتة» عددان لا عدد واحد
    const tail = value % 100;
    if (used > 0 && !(ten !== undefined && ten < 100 && tail < 10) && !(one !== undefined && value >= 100 && tail === 0)) break;
    value += (one ?? ten) as number;
    used++;
  }
  return used > 0 ? { value, used } : null;
}

export function readOrdinal(t: Tok | undefined): number | null {
  if (!t) return null;
  for (const s of [t.n, ...(t.n.startsWith("لل") ? [`ال${t.n.slice(2)}`] : []), ...(t.n.startsWith("و") ? [t.n.slice(1)] : [])]) {
    const v = ORDINALS.get(s);
    if (v !== undefined) return v;
  }
  return null;
}

// ── المُدد ──

export interface Duration {
  /** عدد الأيام، أو null لموعد محدد (نهاية الشهر/السنة). */
  readonly days: number | null;
  readonly end?: "month" | "year";
  readonly text: string;
}

const UNIT_DAYS = W({ يوم: 1, أيام: 1, ايام: 1, أسبوع: 7, اسبوع: 7, أسابيع: 7, اسابيع: 7, جمعة: 7, شهر: 30, أشهر: 30, اشهر: 30, شهور: 30, سنة: 365, سنين: 365, سنوات: 365, عام: 365 });
const DUAL_DAYS = W({ يومين: 2, أسبوعين: 14, اسبوعين: 14, جمعتين: 14, شهرين: 60, سنتين: 730, عامين: 730 });

/** مدة تبدأ عند i: «أسبوعين»، «3 أيام»، «لمدة شهر»، «لآخر الشهر»، «نص شهر». */
export function readDuration(toks: readonly Tok[], i: number): { value: Duration; used: number } | null {
  let k = i;
  const skip = wordSet("لمدة مدة لمدّة خلال حوالي");
  while (isWord(toks[k], skip)) k++;
  const t = toks[k];
  if (!t) return null;
  const raw = (from: number, to: number) => toks.slice(from, to).map((x) => x.raw).join(" ");
  const strip = (n: string) => [n, ...(/^[لب]/.test(n) && n.length > 3 ? [n.slice(1)] : [])];

  // «لآخر الشهر»، «حتى نهاية السنة»
  const until = wordSet("لحد لحتى حتى لغاية الى إلى ل");
  let e = k;
  if (isWord(toks[e], until)) e++;
  if (strip(toks[e]?.n ?? "").some((s) => ["اخر", "نهايه", "اواخر"].includes(s))) {
    const u = toks[e + 1];
    if (u && shapes(u.n).some((s) => s === "شهر" || s === "هالشهر")) return { value: { days: null, end: "month", text: raw(k, e + 2) }, used: e + 2 - i };
    if (u && shapes(u.n).some((s) => s === "سنه" || s === "عام" || s === "هالسنه")) return { value: { days: null, end: "year", text: raw(k, e + 2) }, used: e + 2 - i };
  }
  for (const s of strip(t.n)) {
    const dual = DUAL_DAYS.get(s);
    if (dual !== undefined) return { value: { days: dual, text: t.raw }, used: k + 1 - i };
  }
  const half = wordSet("نص نصف");
  if (isWord(t, half) && toks[k + 1]) {
    const u = UNIT_DAYS.get((toks[k + 1] as Tok).n);
    if (u && u >= 7) return { value: { days: Math.max(1, Math.round(u / 2)), text: raw(k, k + 2) }, used: k + 2 - i };
  }
  const num = readNumber(toks, k);
  if (num) {
    const u = toks[k + num.used];
    const d = u ? UNIT_DAYS.get(u.n) : undefined;
    if (d !== undefined) return { value: { days: num.value * d, text: raw(k, k + num.used + 1) }, used: k + num.used + 1 - i };
    return null;
  }
  for (const s of strip(t.n)) {
    const one = UNIT_DAYS.get(s);
    if (one !== undefined && !["ايام", "اسابيع", "اشهر", "شهور", "سنين", "سنوات"].includes(s)) {
      return { value: { days: one, text: t.raw }, used: k + 1 - i };
    }
  }
  return null;
}

/** موعد انتهاء المدة من لحظة معيّنة. نهاية الشهر/السنة = آخر ثانية من اليوم الأخير بتوقيت دمشق (UTC+3). */
export function durationEnd(d: Duration, now: Date): Date {
  if (d.days !== null) return new Date(now.getTime() + d.days * 86_400_000);
  const local = new Date(now.getTime() + 3 * 3_600_000);
  const y = local.getUTCFullYear();
  const next = d.end === "year" ? Date.UTC(y + 1, 0, 1) : Date.UTC(y, local.getUTCMonth() + 1, 1);
  return new Date(next - 3 * 3_600_000 - 1000);
}
