// تفسير الأوامر الصوتية العربية لنموذج الحركات: نوع الحركة، الصنف، الموقع/المواقع، والكمية.
// دالة نقية تعمل على القوائم المحمّلة في الصفحة (تعمل دون اتصال)، ونتيجتها اقتراح يؤكده المستخدم.

/** توحيد النص العربي: حذف التشكيل والتطويل، توحيد الألف والياء والتاء المربوطة، والأرقام الهندية. */
export function normalizeArabic(input: string): string {
  return input
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// الكلمات بعد التوحيد (ة→ه، أ→ا ...)
const UNITS: Record<string, number> = {
  صفر: 0, واحد: 1, واحده: 1, احد: 1, اثنين: 2, اثنان: 2, اثنتين: 2, اثنتان: 2, ثنتين: 2,
  ثلاث: 3, ثلاثه: 3, اربع: 4, اربعه: 4, خمس: 5, خمسه: 5, ست: 6, سته: 6, سبع: 7, سبعه: 7,
  ثمان: 8, ثماني: 8, ثمانيه: 8, تسع: 9, تسعه: 9, عشر: 10, عشره: 10,
};
const TENS: Record<string, number> = {
  عشرين: 20, عشرون: 20, ثلاثين: 30, ثلاثون: 30, اربعين: 40, اربعون: 40, خمسين: 50, خمسون: 50,
  ستين: 60, ستون: 60, سبعين: 70, سبعون: 70, ثمانين: 80, ثمانون: 80, تسعين: 90, تسعون: 90,
};
const HUNDRED_FORMS = ["مئه", "مائه", "ميه", "مايه"];
const HUNDREDS: Record<string, number> = Object.fromEntries([
  ...HUNDRED_FORMS.map((h) => [h, 100] as const),
  ...["مئتين", "مئتان", "ميتين", "مائتين", "مائتان", "متين"].map((h) => [h, 200] as const),
  ...(
    [["ثلاث", 300], ["اربع", 400], ["خمس", 500], ["ست", 600], ["سبع", 700], ["ثمان", 800], ["تسع", 900]] as const
  ).flatMap(([prefix, value]) => HUNDRED_FORMS.map((h) => [`${prefix}${h}`, value] as const)),
]);
const THOUSANDS: Record<string, number> = { الف: 1000, الفين: 2000, الفان: 2000, الاف: 1000 };
const FRACTIONS: Record<string, number> = { نص: 0.5, نصف: 0.5, ربع: 0.25 };

/** المفاتيح مكتوبة بالإملاء المعتاد؛ نوحّدها بنفس توحيد النص المسموع. */
function normalizedKeys(table: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(table).map(([k, v]) => [normalizeArabic(k), v]));
}
const N_UNITS = normalizedKeys(UNITS);
const N_TENS = normalizedKeys(TENS);
const N_HUNDREDS = normalizedKeys(HUNDREDS);
const N_THOUSANDS = normalizedKeys(THOUSANDS);
const N_FRACTIONS = normalizedKeys(FRACTIONS);

/** قيمة كلمة عددية مفردة (مع حرف "و" الملتصق)، أو null. */
function wordValue(word: string): { value: number; kind: "unit" | "teen" | "ten" | "hundred" | "thousand" | "fraction" } | null {
  const known = (x: string) => x in N_UNITS || x in N_TENS || x in N_HUNDREDS || x in N_THOUSANDS || x in N_FRACTIONS;
  const w = !known(word) && word.startsWith("و") && word.length > 2 ? word.slice(1) : word;
  if (w in N_UNITS) return { value: N_UNITS[w] as number, kind: "unit" };
  if (w in N_TENS) return { value: N_TENS[w] as number, kind: "ten" };
  if (w in N_HUNDREDS) return { value: N_HUNDREDS[w] as number, kind: "hundred" };
  if (w in N_THOUSANDS) return { value: N_THOUSANDS[w] as number, kind: "thousand" };
  if (w in N_FRACTIONS) return { value: N_FRACTIONS[w] as number, kind: "fraction" };
  if (w === "عشر" || w === "عشره") return { value: 10, kind: "teen" };
  return null;
}

/**
 * يقرأ أول عدد في النص: أرقام ("12" أو "12.5") أو كلمات ("خمسة وعشرين"، "مية وخمسين"، "ثلاثة عشر"، "عشرة ونص").
 * يعيد null إن لم يجد عدداً.
 */
export function parseArabicNumber(text: string): number | null {
  const norm = normalizeArabic(text);
  const digits = norm.match(/(?<![a-z0-9])\d+(?:\.\d+)?(?![a-z0-9×x*])/);
  if (digits) return Number(digits[0]);

  const words = norm.split(" ");
  let total = 0;
  let current = 0;
  let found = false;
  let started = false;
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as string;
    if (word === "و" && started) continue;
    const v = wordValue(word);
    if (!v) {
      if (started) break; // انتهى العدد
      continue;
    }
    // "ثلاثه عشر" = 13
    const next = words[i + 1];
    if (v.kind === "unit" && v.value > 0 && v.value < 10 && (next === "عشر" || next === "عشره")) {
      current += v.value + 10;
      i++;
    } else if (v.kind === "thousand") {
      // "الفين" = 2000، "ثلاث الاف" = 3000، "الف" = 1000
      total += v.value === 2000 ? 2000 : (current || 1) * 1000;
      current = 0;
    } else {
      current += v.value;
    }
    found = true;
    started = true;
  }
  if (!found) return null;
  return total + current;
}

export interface VoiceVariant {
  id: string;
  sku: string;
  label: string;
}

export interface VoiceLocation {
  id: string;
  code: string;
  path: string;
  name: string;
}

export type VoiceKind = "receipt" | "issue" | "transfer" | "return_in" | "count";

export interface VoiceIntent {
  transcript: string;
  kind?: VoiceKind;
  variant?: VoiceVariant;
  locationId?: string;
  fromLocationId?: string;
  toLocationId?: string;
  quantity?: number;
}

const KIND_WORDS: readonly [VoiceKind, readonly string[]][] = [
  ["return_in", ["مرتجع", "ارجاع", "مردود"]],
  ["receipt", ["استلام", "استلم", "توريد", "وارد", "ادخال"]],
  ["issue", ["صرف", "اصرف", "بيع", "اخراج", "تسليم"]],
  ["transfer", ["نقل", "انقل", "تحويل", "حول"]],
  ["count", ["جرد", "عد", "عدد فعلي"]],
];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// كلمات شائعة لا تميّز صنفاً
const STOP = new Set(["من", "الي", "الى", "في", "على", "علي", "كميه", "الكميه", "عدد", "قطعه", "حبه", "مقاس", "سم", "مم"]);

function tokens(s: string): string[] {
  return normalizeArabic(s)
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(" ")
    .filter((t) => t.length >= 2 && !STOP.has(t) && !/^\d+(?:\.\d+)?$/.test(t)); // الأرقام لا تميّز الاسم
}

/** أفضل تطابق بالاسم/الرمز: رمز كامل يفوز مباشرة، وإلا عدد الكلمات المشتركة (مع "ال" التعريف). */
function bestMatch<T>(text: string, items: readonly T[], keys: (item: T) => { code: string; words: string }): T | undefined {
  const norm = normalizeArabic(text);
  const compact = norm.replace(/[\s-]/g, "");
  const latin = (norm.match(/[a-z0-9]+(?:[\s-][a-z0-9]+)*/g) ?? []).flatMap((t) => [t.replace(/[\s-]/g, ""), ...t.split(/[\s-]/)]);
  const heard = new Set(tokens(text).flatMap((t) => (t.startsWith("ال") && t.length > 4 ? [t, t.slice(2)] : [t])));
  let best: { item: T; score: number } | undefined;
  for (const item of items) {
    const k = keys(item);
    // الرمز اللاتيني (SKU/رمز الموقع): كلمة لاتينية مطابقة، أو متصلة إن كان الرمز 3 أحرف فأكثر
    const code = k.code.toLowerCase().replace(/[\s-]/g, "");
    if (code.length >= 2 && latin.includes(code)) return item;
    if (code.length >= 3 && compact.includes(code)) return item;
    const words = tokens(k.words).flatMap((t) => (t.startsWith("ال") && t.length > 4 ? [t.slice(2)] : [t]));
    if (words.length === 0) continue;
    const hits = words.filter((w) => heard.has(w) || heard.has(`ال${w}`)).length;
    const score = hits / words.length + hits * 0.01;
    if (hits > 0 && (!best || score > best.score)) best = { item, score };
  }
  return best && best.score >= 0.34 ? best.item : undefined;
}

/** يفسر جملة مثل: "استلام عشرين كرتون شحن 60 في منطقة الاستلام" أو "نقل خمسة خوذة صفراء من الاستلام الى رف A2". */
export function interpretVoice(
  transcript: string,
  data: { variants: readonly VoiceVariant[]; locations: readonly VoiceLocation[] },
): VoiceIntent {
  const norm = normalizeArabic(transcript);
  const intent: VoiceIntent = { transcript };

  // نوع الحركة = أول فعل يرد في الجملة ("الاستلام" المعرّفة اسم موقع غالباً، فلا تُحتسب)
  const spoken = norm.split(" ");
  let firstAt = Number.POSITIVE_INFINITY;
  for (const [kind, words] of KIND_WORDS) {
    const at = spoken.findIndex((t) => words.some((w) => t === w || t === `و${w}`));
    if (at >= 0 && at < firstAt) {
      firstAt = at;
      intent.kind = kind;
    }
  }

  // "من ... الى ..." للنقل؛ وإلا "في/على/الى" للموقع الواحد
  const locKeys = (l: VoiceLocation) => ({ code: l.code, words: `${l.name}` });
  const toSplit = norm.split(/ (?:الي|الى|لـ?) /);
  if (toSplit.length >= 2) {
    const before = toSplit[0] as string;
    const after = toSplit.slice(1).join(" ");
    const fromPart = before.includes(" من ") ? before.slice(before.lastIndexOf(" من ") + 4) : "";
    const to = bestMatch(after, data.locations, locKeys);
    const from = fromPart ? bestMatch(fromPart, data.locations, locKeys) : undefined;
    if (from && to && from.id !== to.id) {
      intent.fromLocationId = from.id;
      intent.toLocationId = to.id;
      intent.kind ??= "transfer";
    } else if (to) {
      intent.locationId = to.id;
    }
  }
  if (!intent.locationId && !intent.toLocationId) {
    const m = norm.match(/ (?:في|على|علي|من) (.+)$/);
    const loc = m ? bestMatch(m[1] as string, data.locations, locKeys) : undefined;
    if (loc) intent.locationId = loc.id;
  }

  // الصنف: نبحث في الجملة بعد حذف جزء المواقع لتقليل الالتباس
  const itemPart = norm.split(/ (?:في|على|علي|من|الي|الى) /)[0] ?? norm;
  intent.variant =
    bestMatch(itemPart, data.variants, (v) => ({ code: v.sku, words: v.label })) ??
    bestMatch(norm, data.variants, (v) => ({ code: v.sku, words: v.label }));

  // الكمية: أول عدد خارج رمز الصنف وأرقام اسمه (60 في "كرتون 60×40" ليس كمية) ورموز المواقع (A2)
  let rest = ` ${norm} `;
  if (intent.variant) {
    rest = rest.replace(intent.variant.sku.toLowerCase(), " ");
    for (const n of normalizeArabic(intent.variant.label).match(/\d+(?:\.\d+)?/g) ?? []) {
      rest = rest.replace(new RegExp(`(?<![\\d.])${escapeRe(n)}(?![\\d.])`), " ");
    }
  }
  for (const l of data.locations) {
    rest = rest.replace(new RegExp(`(?<![a-z0-9])${escapeRe(l.code.toLowerCase())}(?![a-z0-9])`, "g"), " ");
  }
  const quantity = parseArabicNumber(rest);
  if (quantity !== null && quantity > 0) intent.quantity = quantity;
  return intent;
}
