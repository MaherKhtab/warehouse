// سلة كاملة بجملة واحدة: «تنين طقم كاسات زرقا وتلات صحون كبيرة وغلاية» ← ثلاثة سطور بكمياتها.
// ما كان واضحاً يُضاف، وما التبس يُعرض باحتمالاته ليختار الكاشير. لا تخمين في فاتورة زبون. دالة نقية.
import type { SearchIndex } from "./engine";
import { digitizeWords } from "./spoken";
import { isStopWord, normalizeArabic, rawWords, rootOf } from "./text";

export interface BasketLine<T> {
  item: T;
  quantity: number;
  /** قيل العدد صراحةً؛ وإلا فالكمية 1 افتراضاً. */
  counted: boolean;
  /** ما سُمع لهذا السطر. */
  heard: string;
  /** الصنف مؤكد: لا شبيه له يقاربه. */
  sure: boolean;
  alternatives: T[];
}
export interface Basket<T> {
  lines: BasketLine<T>[];
  /** ما قيل ولم يُعرف له صنف. */
  unknown: string[];
}

const N = (s: string) => new Set(s.split(" ").map(normalizeArabic));
const isNum = (w: string | undefined): boolean => w !== undefined && /^\d+(?:\.\d+)?$/.test(w);
const SIZE = N("سم سنتي سانتي مم ملم لتر ليتر كغ كيلو متر واط وات بوصة انش");
const COUNT = N("حبة حبات قطعة قطع");
const LEAD = N("ضيف اضف ضيفلي زيد حط حطلي سجل سجلي بيع بعت بدي بدو بدها هات هاتلي عطيني كمان عدد معهم معه مع وكمان");
/** أوصاف تأتي بعد «و» وتبقى من الصنف نفسه: «أبيض وأسود». */
const DESCRIPTIVE = N("ازرق احمر اخضر اصفر ابيض اسود بني رمادي زهري برتقالي بنفسجي ذهبي بيج شفاف كبير صغير وسط طويل قصير");

/** «صحنين» ← صحن، «كاستين» ← كاسه. */
function dualOf(word: string, knows: (w: string) => number): string | null {
  if (word.length < 5 || !word.endsWith("ين")) return null;
  const stem = word.slice(0, -2);
  const singular = stem.endsWith("ت") ? `${stem.slice(0, -1)}ه` : stem;
  for (const s of [singular, stem]) if (s.length >= 3 && knows(s) >= 0.95 && knows(word) < 1) return s;
  return null;
}

export function parseBasket<T>(text: string, index: SearchIndex<T>): Basket<T> {
  const words = digitizeWords(rawWords(text)).filter((w) => w !== "و");
  const knows = (w: string) => index.knows(w);

  // 1) تقطيع الجملة إلى طلبات: عدد يليه اسم، أو «و» تليها كلمة تبدأ صنفاً آخر
  const parts: { qty: number | null; words: string[] }[] = [];
  let cur: { qty: number | null; words: string[] } = { qty: null, words: [] };
  const flush = () => {
    if (cur.words.length || cur.qty !== null) parts.push(cur);
    cur = { qty: null, words: [] };
  };
  const named = () => cur.words.some((w) => !isNum(w) && knows(w) >= 0.7);
  for (let i = 0; i < words.length; i++) {
    let w = words[i]!;
    if (LEAD.has(w) && !named()) continue;
    if (isNum(w)) {
      let k = i + 1;
      const unit = words[k];
      const size = unit !== undefined && SIZE.has(unit);
      if (!size && unit !== undefined && COUNT.has(unit) && words[k + 1] !== undefined && !isNum(words[k + 1]) && knows(words[k + 1]!) >= 0.7) k++; // «خمس حبات صابون»
      const noun = words[k];
      const startsItem = !size && noun !== undefined && !isNum(noun) && !COUNT.has(noun) && !DESCRIPTIVE.has(rootOf(noun)) && (knows(noun) >= 0.7 || dualOf(noun, knows) !== null);
      if (!cur.words.length && cur.qty === null && !size) {
        cur.qty = Number(w);
        i = k - 1;
        continue;
      }
      if (startsItem && named()) {
        flush();
        cur.qty = Number(w);
        i = k - 1;
        continue;
      }
      cur.words.push(w);
      continue;
    }
    if (w.startsWith("و") && w.length > 3 && !index.has(w)) {
      const rest = w.slice(1);
      const single = dualOf(rest, knows);
      if ((knows(rest) >= 0.9 || single) && !DESCRIPTIVE.has(rootOf(rest)) && named()) flush();
      w = rest;
    }
    const single = dualOf(w, knows);
    if (single && cur.qty === null && !named()) {
      cur.qty = 2;
      w = single;
    }
    cur.words.push(w);
  }
  flush();

  // 2) كل طلب إلى صنف
  const out: Basket<T> = { lines: [], unknown: [] };
  for (const part of parts) {
    let quantity = part.qty;
    // ما لا يعرفه المتجر يُذكر وحده، ولا يُسقط الصنف المذكور معه
    const strange = part.words.filter((w) => !isNum(w) && !isStopWord(w) && knows(w) < 0.5);
    let spoken = part.words.filter((w) => !strange.includes(w));
    if (!spoken.some((w) => !isNum(w) && !isStopWord(w))) spoken = part.words;
    else if (strange.length) out.unknown.push(strange.join(" "));
    let hits = index.search(spoken.join(" "), 8);
    // «كاسات تلاتة»، «كاسات عدد 3»: العدد في الآخر كمية إن لم يكن من اسم الصنف
    const last = spoken[spoken.length - 1];
    if (quantity === null && isNum(last) && spoken.length > 1) {
      const without = spoken.slice(0, -1).filter((w) => w !== "عدد");
      const alt = index.search(without.join(" "), 8);
      if (alt[0] && alt[0].score >= (hits[0]?.score ?? 0)) {
        quantity = Number(last);
        spoken = without;
        hits = alt;
      }
    }
    const heard = spoken.join(" ");
    const best = hits[0];
    if (!best || best.score < 0.42) {
      if (spoken.some((w) => !isStopWord(w) && !isNum(w))) out.unknown.push(heard);
      continue;
    }
    const second = hits[1]?.score ?? 0;
    out.lines.push({
      item: best.item,
      quantity: quantity && quantity > 0 ? quantity : 1,
      counted: quantity !== null && quantity > 0,
      heard,
      sure: best.exact || (best.score >= 0.6 && best.score - second >= 0.05),
      alternatives: hits.slice(0, 6).map((h) => h.item),
    });
  }
  return out;
}

/** أفضل ما سمعه الميكروفون لسلة: الأكثر أصنافاً مؤكدة، ثم الأقل كلاماً غير مفهوم. */
export function bestBasket<T>(alternatives: readonly string[], index: SearchIndex<T>): { text: string; basket: Basket<T> } {
  const read = alternatives.map((text) => ({ text, basket: parseBasket(text, index) }));
  const value = (r: (typeof read)[number]) => r.basket.lines.reduce((s, l) => s + (l.sure ? 2 : 1), 0) - r.basket.unknown.length;
  return read.reduce((a, b) => (value(b) > value(a) ? b : a), { text: alternatives[0] ?? "", basket: { lines: [], unknown: [] } });
}

export type PosCommand = { type: "clear" } | { type: "undo" } | { type: "pay" } | { type: "total" } | { type: "mode"; mode: "cash" | "credit" } | { type: "discount"; amount: number };

/** أوامر الكاشير: «فرّغ السلة»، «احذف الأخير»، «خصم خمسة آلاف»، «آجل»، «أتمم البيع». */
export function posCommand(text: string): PosCommand | null {
  const words = digitizeWords(rawWords(text));
  const line = words.join(" ");
  if (/^(فرغ|فضي|امسح|شيل|الغي) (السله|الكل|كل شي|الفاتوره|كلو|كله)$/.test(line)) return { type: "clear" };
  if (/^(احذف|شيل|امسح|الغي|بلا) (ال)?(اخير|اخر واحد|اخر صنف|اخر شي|الصنف الاخير)$/.test(line)) return { type: "undo" };
  if (/^(اتمم|تمم|كمل|خلص|نفذ|رحل|سجل)( لي)? (البيع|الفاتوره|البيعه|العمليه|الدفع)$/.test(line) || /^(بيع|ادفع|حاسب)$/.test(line)) return { type: "pay" };
  if (/^(كم|قديش|شقد|اديش|كام)( صار| طلع| كل| ال)?( ال)?(مجموع|المجموع|حساب|الحساب|اجمالي|الاجمالي|الكل|كله)?$/.test(line)) return { type: "total" };
  if (/^(ال)?(دفع )?(نقدي|كاش|نقدا|قبض)$/.test(line)) return { type: "mode", mode: "cash" };
  if (/^(ال)?(دفع )?(اجل|دين|بالدين|عالحساب|علي الحساب|علي حساب)$/.test(line)) return { type: "mode", mode: "credit" };
  const discount = /^(?:اعمل |حط |نزل )?(?:خصم|حسم|تنزيل|نزل) (\d+(?:\.\d+)?)(?: ليره| ليرات)?$/.exec(line);
  return discount ? { type: "discount", amount: Number(discount[1]) } : null;
}
