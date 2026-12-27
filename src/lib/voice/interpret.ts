// تفسير الأوامر الصوتية لحركات المخزون: نوع الحركة، الصنف، الموقع/المواقع، والكمية.
//   «استلام عشرين كرتون شحن في منطقة الاستلام» · «انقل تلات خوذ صفرا من الاستلام لرف A2» · «جرد FILM-23 الكمية 107.75»
// الأسماء بمحرّك البحث نفسه (lib/search): لهجة وجموع وأخطاء سمع. دالة نقية تعمل دون اتصال، ونتيجتها اقتراح يؤكده المستخدم.
import { parseBasket } from "../search/basket";
import { SearchIndex } from "../search/engine";
import { digitizeWords } from "../search/spoken";
import { normalizeArabic, rawWords } from "../search/text";

export { normalizeArabic } from "../search/text";

/** أول عدد في النص: أرقاماً («12.5») أو كلمات («خمسة وعشرين»، «عشرة ونص»). أرقام الرموز (A2) والمقاسات (60×40) ليست كمية. */
export function parseArabicNumber(text: string): number | null {
  const plain = normalizeArabic(text)
    .replace(/[a-z0-9-]*[a-z][a-z0-9-]*/g, " ")
    .replace(/\d+(?:\.\d+)?(?:\s*[x×*]\s*\d+(?:\.\d+)?)+/g, " ");
  const n = digitizeWords(rawWords(plain)).find((w) => /^\d+(?:\.\d+)?$/.test(w));
  return n === undefined ? null : Number(n);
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

const KIND_WORDS: readonly [VoiceKind, ReadonlySet<string>][] = (
  [
    ["return_in", "مرتجع ارجاع مردود رجعنا رجعلي رجع"],
    ["receipt", "استلام استلم استلمت استلمنا توريد وارد ادخال ادخل دخل دخلنا وصل وصلنا وصلنى اجانا"],
    ["issue", "صرف اصرف صرفت بيع بعت بعنا اخراج اخرج تسليم سلم سلمت طلع طلعنا"],
    ["transfer", "نقل انقل نقلت نقلنا تحويل حول ودي وديت"],
    ["count", "جرد اجرد عد عديت عدينا"],
  ] as const
).map(([kind, words]) => [kind, new Set(words.split(" ").map(normalizeArabic))]);

const variantIndexes = new WeakMap<readonly VoiceVariant[], SearchIndex<VoiceVariant>>();
const locationIndexes = new WeakMap<readonly VoiceLocation[], SearchIndex<VoiceLocation>>();
function cached<T extends object>(cache: WeakMap<readonly T[], SearchIndex<T>>, items: readonly T[], fields: (item: T) => { name: string; codes: (string | null)[] }): SearchIndex<T> {
  let index = cache.get(items);
  if (!index) cache.set(items, (index = new SearchIndex(items, fields)));
  return index;
}

const compact = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** رمز لاتيني قيل ضمن الجملة («FILM 23»، «A2»): يعيد صاحبه والجملة بلا الرمز. */
function byCode<T>(text: string, items: readonly T[], codeOf: (item: T) => string): { item: T; rest: string } | null {
  const codes = new Map(items.map((i) => [compact(codeOf(i)), i]));
  for (const run of text.matchAll(/[a-z0-9]+(?:[\s-]+[a-z0-9]+)*/g)) {
    const parts = [...run[0].matchAll(/[a-z0-9]+/g)];
    for (let size = parts.length; size > 0; size--) {
      for (let i = 0; i + size <= parts.length; i++) {
        const code = parts.slice(i, i + size).map((p) => p[0]).join("");
        const item = /[a-z]/.test(code) || code.length >= 6 ? codes.get(code) : undefined;
        if (!item || code.length < 2) continue;
        const from = run.index + parts[i]!.index;
        const last = parts[i + size - 1]!;
        return { item, rest: `${text.slice(0, from)} ${text.slice(run.index + last.index + last[0].length)}` };
      }
    }
  }
  return null;
}

export function interpretVoice(transcript: string, data: { variants: readonly VoiceVariant[]; locations: readonly VoiceLocation[] }): VoiceIntent {
  const intent: VoiceIntent = { transcript };
  const variants = cached(variantIndexes, data.variants, (v) => ({ name: v.label, codes: [v.sku] }));
  const places = cached(locationIndexes, data.locations, (l) => ({ name: l.name, codes: [l.code, l.path] }));
  const placeIn = (text: string): string | undefined => byCode(text, data.locations, (l) => l.code)?.item.id ?? places.search(text, 1).find((h) => h.score >= 0.5)?.item.id;

  // نوع الحركة = أول فعل في الجملة («الاستلام» المعرّفة اسم موقع غالباً، فلا تُحتسب)
  const words = normalizeArabic(transcript).split(" ");
  const verb = words.findIndex((w) => KIND_WORDS.some(([, set]) => set.has(w) || (w.startsWith("و") && set.has(w.slice(1)))));
  if (verb >= 0) {
    const w = words[verb]!;
    intent.kind = KIND_WORDS.find(([, set]) => set.has(w) || set.has(w.slice(1)))![0];
    words.splice(verb, 1);
  }
  // «لرف A2» = «إلى رف A2»
  const norm = words.join(" ").replace(/(^| )ل(?=(?:رف|منطق|خان|مستود|ارض|ممر|مخزن))/g, "$1الي ");

  // «من … إلى …» للنقل؛ وإلا «في / على / إلى» لموقع واحد
  let item = norm;
  const [before, ...after] = norm.split(/ (?:الي|لعند|ل) /);
  if (after.length) {
    const at = before!.lastIndexOf(" من ");
    const to = placeIn(after.join(" "));
    const from = at >= 0 ? placeIn(before!.slice(at + 4)) : undefined;
    if (to) item = from ? before!.slice(0, at) : before!;
    if (from && to && from !== to) {
      intent.fromLocationId = from;
      intent.toLocationId = to;
      intent.kind ??= "transfer";
    } else if (to) intent.locationId = to;
  }
  if (!intent.locationId && !intent.toLocationId) {
    for (const m of [...norm.matchAll(/ (?:في|فى|علي|من|ب) /g)].reverse()) {
      const id = placeIn(norm.slice(m.index + m[0].length));
      if (!id) continue;
      intent.locationId = id;
      item = norm.slice(0, m.index);
      break;
    }
  }

  // الصنف والكمية: رمز منطوق، وإلا سلة من صنف واحد تفصل عدد القطع عن أرقام الاسم (60 في «كرتون 60×40» ليس كمية)
  const code = byCode(item, data.variants, (v) => v.sku);
  if (code) {
    intent.variant = code.item;
    const n = parseArabicNumber(code.rest);
    if (n !== null && n > 0) intent.quantity = n;
    return intent;
  }
  const line = parseBasket(item, variants).lines[0] ?? parseBasket(norm, variants).lines[0];
  if (line) intent.variant = line.item;
  const n = line ? (line.counted ? line.quantity : null) : parseArabicNumber(item);
  if (n !== null && n > 0) intent.quantity = n;
  return intent;
}
