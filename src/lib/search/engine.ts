// محرّك البحث في الأصناف والأسماء: فهرس في الذاكرة يعمل فوراً ودون اتصال، ويتحمّل اللهجة والخطأ الإملائي وترتيب الكلمات.
// كل كلمة في السؤال تُقارَن بمفردات المتجر نفسه: مطابقة تامة، ثم الأصل والمرادف، ثم بداية الكلمة، ثم النطق، ثم أقرب إملاء.
// الكلمة النادرة تزن أكثر من الشائعة، والأعداد (المقاس والسعة) لا تُقبل تقريباً: «24» ليست «26».
import { fixKeyboardLayout } from "../numbers";
import { dictatedDigits, spokenCodes } from "./spoken";
import { editDistance, isStopWord, latinSkeleton, normalizeArabic, rawWords, rootOf, soundOf, wordsOf } from "./text";

export interface SearchFields {
  /** ما يقوله الناس: اسم الصنف أو الشخص. */
  name: string;
  /** رموز تُكتب أو تُمسح: الرمز، الباركود، الهاتف. تُطابق كاملة أو من بدايتها. */
  codes?: readonly (string | null | undefined)[];
  /** سياق يساعد ولا يكفي: الفئة، العلامة، المقاس. */
  extra?: readonly (string | null | undefined)[];
}

export interface Hit<T> {
  readonly item: T;
  /** 0..1: ‏1 = كل الكلمات مطابقة تماماً. */
  readonly score: number;
  /** رمز أو باركود مطابق تماماً. */
  readonly exact: boolean;
}

interface Doc<T> {
  item: T;
  /** الكلمة ← وزن خانتها (الاسم 1، السياق أقل). */
  terms: Map<string, number>;
  codes: string[];
  words: number;
  order: number;
}

/** الرمز بلا فواصل. */
const compact = (s: string) => normalizeArabic(s).replace(/[^\p{L}\p{N}]/gu, "");
/** ومعه صيغته بلا أصفار بادئة: القارئ يعطي 12 خانة لباركود سُجّل بـ13، والعكس. */
const forms = (code: string): string[] => {
  const bare = code.replace(/^0+(?=\d{7,}$)/, "");
  return bare === code ? [code] : [code, bare];
};
const isNumber = (w: string) => /^\d+(?:\.\d+)?$/.test(w);

/** أكبر خطأ إملائي مقبول بحسب طول الكلمة. */
const allowed = (len: number) => (len <= 3 ? 0 : len <= 5 ? 1 : len <= 8 ? 2 : 3);

interface Term {
  root: string;
  sound: string;
  latin: string;
  number: boolean;
}

export class SearchIndex<T> {
  readonly #docs: Doc<T>[] = [];
  readonly #vocabulary = new Map<string, Term>();
  readonly #df = new Map<string, number>();
  readonly #similar = new Map<string, readonly (readonly [string, number])[]>();

  constructor(items: readonly T[], read: (item: T) => SearchFields) {
    items.forEach((item, order) => {
      const f = read(item);
      const terms = new Map<string, number>();
      const add = (text: string | null | undefined, weight: number) => {
        for (const w of text ? wordsOf(text) : []) if (!isStopWord(w)) terms.set(w, Math.max(terms.get(w) ?? 0, weight));
      };
      add(f.name, 1);
      for (const x of f.extra ?? []) add(x, 0.7);
      const codes = (f.codes ?? []).filter((c): c is string => Boolean(c)).flatMap((c) => forms(compact(c)));
      for (const w of terms.keys()) {
        this.#df.set(w, (this.#df.get(w) ?? 0) + 1);
        if (!this.#vocabulary.has(w)) this.#vocabulary.set(w, { root: rootOf(w), sound: soundOf(w), latin: latinSkeleton(w), number: isNumber(w) });
      }
      this.#docs.push({ item, terms, codes, words: terms.size, order });
    });
  }

  get size(): number {
    return this.#docs.length;
  }

  /** هل الكلمة (أو قريب منها) من مفردات هذا المتجر؟ يُستعمل لاختيار أفضل ما سمعه الميكروفون. */
  knows(word: string): number {
    return this.#matches(word)[0]?.[1] ?? 0;
  }

  /** الكلمة بعينها مكتوبة في أحد الأصناف. */
  has(word: string): boolean {
    return this.#vocabulary.has(word);
  }

  /** مفردات المتجر الشبيهة بكلمة، بدرجة 0..1، الأقرب أولاً. */
  #matches(word: string): readonly (readonly [string, number])[] {
    const cached = this.#similar.get(word);
    if (cached) return cached;
    const out: [string, number][] = [];
    const number = isNumber(word);
    const root = rootOf(word);
    const sound = soundOf(word);
    const latin = latinSkeleton(word);
    const arabic = /[\u0600-\u06ff]/.test(word);
    for (const [term, t] of this.#vocabulary) {
      let s = 0;
      if (term === word) s = 1;
      else if (number || t.number) s = number && t.number && Number(term) === Number(word) ? 1 : 0;
      else if (t.root === root) s = 0.95;
      else {
        const a = root.length >= 3 ? root : word;
        const b = t.root;
        if (a.length >= 2 && b.startsWith(a)) s = 0.72 + 0.2 * (a.length / b.length);
        else if (a.length >= 4 && b.length >= 3 && a.startsWith(b)) s = 0.7;
        else if (a.length >= 3 && b.includes(a)) s = 0.66;
        if (s < 0.8) {
          const max = allowed(Math.max(a.length, b.length));
          const d = max ? editDistance(a, b, max) : max + 1;
          // الحرف الأول المختلف يعني غالباً كلمة أخرى
          if (d <= max) s = Math.max(s, (0.86 - 0.16 * d) * (a[0] === b[0] ? 1 : 0.86));
          if (sound.length >= 2 && sound === t.sound && Math.abs(a.length - b.length) <= 3) s = Math.max(s, sound.length >= 3 ? 0.8 : 0.6);
          // عربي مقابل إنجليزي: «تيفال» و Tefal
          if (latin.length >= 3 && arabic !== /[\u0600-\u06ff]/.test(term) && editDistance(latin, t.latin, latin.length >= 5 ? 1 : 0) <= (latin.length >= 5 ? 1 : 0)) s = Math.max(s, 0.82);
        }
      }
      if (s >= 0.5) out.push([term, s]);
    }
    out.sort((x, y) => y[1] - x[1]);
    const top = out.slice(0, 40);
    if (this.#similar.size > 4000) this.#similar.clear();
    this.#similar.set(word, top);
    return top;
  }

  /** البحث بنص واحد. يعيد الأفضل أولاً؛ وعند التساوي بترتيب القائمة الأصلي. */
  search(query: string, limit = 50): Hit<T>[] {
    const raw = query.trim();
    if (!raw) return [];
    // 1) رمز أو باركود: مكتوباً، أو من قارئ بلوحة مفاتيح عربية، أو مُهجّى حرفاً حرفاً، أو مُملى رقماً رقماً
    const said = rawWords(raw);
    const codes = [...new Set([compact(raw), compact(fixKeyboardLayout(raw) ?? ""), dictatedDigits(said) ?? "", ...spokenCodes(said)].flatMap(forms))].filter((c) => c.length >= 2);
    const exact: Hit<T>[] = [];
    const partial = new Map<Doc<T>, number>();
    for (const d of this.#docs) {
      for (const c of codes) {
        if (d.codes.includes(c)) {
          exact.push({ item: d.item, score: 1, exact: true });
          break;
        }
        if (c.length >= 3 && d.codes.some((x) => x.startsWith(c))) partial.set(d, 0.9);
        else if (c.length >= 4 && d.codes.some((x) => x.includes(c))) partial.set(d, Math.max(partial.get(d) ?? 0, 0.75));
      }
    }
    if (exact.length) return exact.slice(0, limit);

    // 2) الكلمات
    const asked = [...new Set(wordsOf(raw))].filter((w) => !isStopWord(w));
    const scores = new Map<Doc<T>, number>(partial);
    if (asked.length) {
      const n = Math.max(this.#docs.length, 1);
      const parts = asked.map((w) => {
        const matches = this.#matches(w);
        const df = matches.length ? Math.max(this.#df.get(matches[0]![0]) ?? 1, 1) : 1;
        return { similar: new Map(matches), weight: isNumber(w) ? 0.8 : 1 + Math.log(1 + n / df) / Math.log(1 + n), number: isNumber(w) };
      });
      const total = parts.reduce((s, p) => s + p.weight, 0);
      const wordy = parts.some((p) => !p.number);
      for (const d of this.#docs) {
        let sum = 0;
        let hits = 0;
        let wordHits = 0;
        for (const p of parts) {
          let best = 0;
          if (p.similar.size) for (const [term, w] of d.terms) best = Math.max(best, (p.similar.get(term) ?? 0) * w);
          if (best > 0) {
            hits++;
            if (!p.number) wordHits++;
            sum += p.weight * best;
          }
        }
        if (!hits || (wordy && !wordHits)) continue; // رقم وحده لا يكفي حين قيل اسم
        const coverage = hits / parts.length;
        // اسم قصير طابقناه كله أقرب من اسم طويل طابقنا كلمة منه
        const tight = 0.92 + 0.08 * Math.min(1, hits / Math.max(d.words, 1));
        const score = (sum / total) * (0.55 + 0.45 * coverage) * tight;
        if (score > (scores.get(d) ?? 0)) scores.set(d, score);
      }
    }
    const ranked = [...scores].map(([d, score]) => ({ d, score })).sort((a, b) => b.score - a.score || a.d.order - b.d.order);
    if (!ranked.length) return [];
    // ما هو أبعد كثيراً عن الأفضل ضجيج لا نتيجة
    const floor = Math.max(0.34, ranked[0]!.score * 0.62);
    return ranked.filter((r) => r.score >= floor).slice(0, limit).map((r) => ({ item: r.d.item, score: Math.min(1, r.score), exact: false }));
  }

  /**
   * أفضل ما سمعه الميكروفون: المتعرّف يعطي عدة احتمالات، والصحيح منها غالباً ما يطابق مفردات هذا المتجر.
   * يعيد ترتيب الاحتمالات بحسب نتائجها هنا، مع ميل خفيف لترتيب المتعرّف.
   */
  best(alternatives: readonly string[]): { text: string; hits: Hit<T>[] } {
    let win = { text: alternatives[0] ?? "", hits: [] as Hit<T>[], value: -1 };
    alternatives.forEach((text, i) => {
      const hits = this.search(text);
      const value = (hits[0]?.score ?? 0) - i * 0.03;
      if (value > win.value) win = { text, hits, value };
    });
    return { text: win.text, hits: win.hits };
  }
}
