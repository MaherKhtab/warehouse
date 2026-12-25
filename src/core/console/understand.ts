// فهم أمر مالك المنصة: «زبون رقم 1 ضيف المحاسبة والشحن واحذف الحجوزات من زبون 4».
// دالة نقية: نص + دليل الزبائن ← أوامر مهيكلة لكل زبون، وما لم يُفهم مع اقتراحات. لا تنفّذ شيئاً:
// الخدمة (services/console.ts) تعاين الأثر على بيانات كل زبون وتطلب الموافقة.
//
// القاعدة عند الشك: لا نخمّن بصمت. الاسم المشترك بين زبونين، والكلمة غير المعروفة، والخانة الموجودة
// في نموذجين تُعرض كسؤال، ومعها جملة مصحّحة جاهزة (fix) يعيد الواجهة إرسالها كما هي.
import { isFormId, type CustomFieldType, type FormId } from "../customization";
import type { EditionId } from "../editions";
import { FEATURES, featureLabel, type FeatureId } from "../features";
import {
  ALL_WORDS, CUSTOMER_WORDS, DEFAULT_WORDS, EXCEPT_WORDS, FEATURE_MARK, FEATURE_WORDS, FIELD_MARK, FIELD_WORDS, FILLER, FORM_WORDS,
  HIDDEN_WORDS, LIKE_WORDS, NEGATION, NEW_WORDS, NUMBER_WORDS, OPTIONAL_WORDS, OPTIONS_WORDS, REQUIRED_WORDS, SITE_WORDS, SUBSCRIPTION_WORDS,
  TARGET_PREPS, TEMPLATE_MARK, THIS_WORDS, TRIAL_WORDS, TYPE_WORDS, VISIBLE_WORDS, phraseIndex, verbOf, type Phrase, type Verb,
} from "./lexicon";
import { bareWords, close, isWord, joinPhones, readDuration, readNumber, readOrdinal, shapes, tokenize, wordSet, type Duration, type Tok } from "./text";

// ── المدخلات ──

export interface DirectoryEntry {
  /** مرجع فريد عبر المواقع: «warehouse:<uuid>». */
  readonly ref: string;
  readonly site: EditionId;
  readonly no: number;
  readonly name: string;
}

export interface FieldEntry {
  readonly form: FormId;
  /** core:brand | attr:size | cf:supplier_ref */
  readonly id: string;
  readonly label: string;
  readonly defaultLabel: string;
}

export interface Directory {
  readonly customers: readonly DirectoryEntry[];
  /** الزبون المفتوح الآن في اللوحة: «ضيف المحاسبة» بلا اسم تخصه. */
  readonly current?: string | null;
  /** الموقع المفتوح: «زبون 3» يعني زبون هذا الموقع إن تكرر الرقم في موقع آخر. */
  readonly site?: EditionId | null;
  readonly templates?: readonly { id: string; name: string }[];
  /** خانات زبون (بتسمياته الخاصة). تُستدعى للزبائن المقصودين فقط. */
  readonly fieldsOf?: (ref: string) => readonly FieldEntry[];
}

// ── المخرجات ──

export type Op =
  | { readonly t: "feature"; readonly id: FeatureId; readonly on: boolean; readonly for?: Duration }
  | { readonly t: "features_all"; readonly on: boolean; readonly except: readonly FeatureId[] }
  | { readonly t: "field"; readonly form: FormId; readonly id: string; readonly hidden?: boolean; readonly required?: boolean; readonly label?: string | null }
  | { readonly t: "custom"; readonly form: FormId; readonly label: string; readonly type: CustomFieldType; readonly required: boolean; readonly options: readonly string[] }
  | { readonly t: "template"; readonly id: string; readonly name: string }
  | { readonly t: "copy"; readonly from: string }
  | { readonly t: "undo" }
  | { readonly t: "reset"; readonly what: "all" | "features" | "fields" }
  | { readonly t: "billing"; readonly action: "renew" | "suspend" | "extend" | "end_trial"; readonly for?: Duration }
  | { readonly t: "contact"; readonly phone: string }
  | { readonly t: "note"; readonly text: string };

export type Question =
  | { readonly q: "status"; readonly refs: readonly string[] }
  | { readonly q: "who"; readonly feature: FeatureId; readonly has: boolean }
  | { readonly q: "ending"; readonly what: "trial" | "subscription" | "any"; readonly days: number }
  | { readonly q: "state"; readonly state: "suspended" | "expired" | "trial" | "active" | "inactive" }
  | { readonly q: "count" }
  | { readonly q: "last"; readonly refs: readonly string[] }
  | { readonly q: "requests" }
  | { readonly q: "compare"; readonly refs: readonly [string, string] };

/** شيء لم يُفهم أو يحتمل أكثر من معنى. */
export interface Doubt {
  readonly kind: "no_customer" | "unknown_customer" | "which_customer" | "unknown_feature" | "unknown_field" | "which_field" | "or_field" | "missing" | "unclear";
  readonly text: string;
  /** يمنع التنفيذ (المعلومة ناقصة)؛ غيره تنبيه يمكن تجاهله. */
  readonly blocking: boolean;
  /** جمل مصحّحة جاهزة للاختيار. */
  readonly fixes: readonly { readonly label: string; readonly say: string }[];
  /** لميزة غير موجودة: عنوان الطلب الذي يمكن تسجيله، ولمن. */
  readonly request?: { readonly title: string; readonly refs: readonly string[] };
}

export interface Group {
  readonly refs: readonly string[];
  readonly ops: readonly Op[];
}

export interface Understood {
  readonly text: string;
  readonly kind: "change" | "question" | "unclear";
  readonly groups: readonly Group[];
  readonly question: Question | null;
  readonly doubts: readonly Doubt[];
  /** ما قُرئ على وجه التقريب: «الجرض» قرأتها «الجرد الدوري». */
  readonly notes: readonly string[];
}

// ── الفهارس (تُبنى مرة) ──

const FEATURE_INDEX = phraseIndex<FeatureId>(FEATURES.map((f) => [f.id, [f.label, ...FEATURE_WORDS[f.id]]] as const));
const FORM_INDEX = phraseIndex<FormId>((Object.entries(FORM_WORDS) as [FormId, readonly string[]][]).map(([k, v]) => [k, v] as const));
const TYPE_INDEX = phraseIndex<CustomFieldType>((Object.entries(TYPE_WORDS) as [CustomFieldType, readonly string[]][]).map(([k, v]) => [k, v] as const));
const SITE_INDEX = phraseIndex<EditionId>((Object.entries(SITE_WORDS) as [EditionId, readonly string[]][]).map(([k, v]) => [k, v] as const));

const OPT_WORDS = wordSet("او أو و");
const FROM = wordSet("من عن");
const TO = wordSet("الى إلى على ل لل");
const LAST = wordSet("آخر اخر");
const CHANGE = wordSet("تغيير تعديل شي شيء أمر عملية");
const CHANGES = wordSet("تغييرات تعديلات أوامر عمليات");
const EVERY_FEATURE = wordSet("ميزات خواص شي شيء");
const WHO = wordSet("مين من");
const HAVE = wordSet("عنده عندو عندها عندهم معه معو مفعل مفعلة يملك");
const END = wordSet("تخلص بتخلص بيخلص خلص تنتهي بتنتهي ينتهي خلصت انتهت انتهى منتهي قربت");
const FIELD_INTENT: ReadonlySet<Verb> = new Set(["hide", "show", "make", "rename"]);

function matchAt<T>(toks: readonly Tok[], i: number, index: readonly Phrase<T>[]): { value: T; used: number } | null {
  for (const p of index) {
    if (i + p.words.length > toks.length) continue;
    if (p.words.every((w, k) => shapes((toks[i + k] as Tok).n).includes(w))) return { value: p.value, used: p.words.length };
  }
  return null;
}

/** مطابقة تقريبية لكلمة واحدة (خطأ سمع أو كتابة). */
function nearWord<T>(t: Tok, index: readonly Phrase<T>[]): Phrase<T> | null {
  let best: Phrase<T> | null = null;
  for (const p of index) {
    if (p.words.length !== 1) continue;
    const w = p.words[0] as string;
    if (shapes(t.n).some((s) => close(s, w))) {
      best = p;
      break;
    }
  }
  return best;
}

// ── 1) الزبائن المقصودون ──

interface Target {
  readonly refs: readonly string[];
  readonly from: number;
  readonly to: number;
}

function nameIndex(customers: readonly DirectoryEntry[]): Phrase<string>[] {
  return customers
    .map((c) => ({ words: bareWords(c.name), value: c.ref }))
    .filter((p) => p.words.length > 0)
    .sort((a, b) => b.words.length - a.words.length || b.words.join("").length - a.words.join("").length);
}

function findTargets(toks: readonly Tok[], dir: Directory, text: string): { targets: Target[]; doubts: Doubt[]; used: Set<number> } {
  const targets: Target[] = [];
  const doubts: Doubt[] = [];
  const used = new Set<number>();
  const names = nameIndex(dir.customers);
  const take = (from: number, to: number) => {
    for (let k = from; k < to; k++) used.add(k);
  };
  /** موقع مذكور بعد الزبون: «زبون 3 في منزلي». */
  const siteAt = (i: number): { site: EditionId; used: number } | null => {
    for (const skip of [0, 1]) {
      if (skip === 1 && !isWord(toks[i], wordSet("في من عند تبع بموقع بنظام"))) break;
      const m = matchAt(toks, i + skip, SITE_INDEX);
      if (m) return { site: m.value, used: m.used + skip };
    }
    return null;
  };
  const byNumber = (no: number, site: EditionId | null, from: number, to: number): string | null => {
    const all = dir.customers.filter((c) => c.no === no && (!site || c.site === site));
    const here = !site && dir.site ? all.filter((c) => c.site === dir.site) : [];
    const pick = all.length === 1 ? all[0] : here.length === 1 ? here[0] : null;
    if (pick) return pick.ref;
    if (all.length === 0) {
      const nos = dir.customers.map((c) => c.no);
      doubts.push({
        kind: "unknown_customer",
        blocking: true,
        text: nos.length ? `لا يوجد زبون رقم ${no}. الأرقام الموجودة من ${Math.min(...nos)} إلى ${Math.max(...nos)}.` : "لا يوجد زبائن بعد.",
        fixes: [],
      });
      return null;
    }
    const first = toks[from] as Tok;
    const last = toks[to - 1] as Tok;
    doubts.push({
      kind: "which_customer",
      blocking: true,
      text: `الرقم ${no} موجود في أكثر من موقع. أيهم تقصد؟`,
      fixes: all.map((c) => ({ label: `${c.name} (${SITE_WORDS[c.site][0]})`, say: `${text.slice(0, first.start)}زبون ${no} في ${SITE_WORDS[c.site][0]}${text.slice(last.end)}` })),
    });
    return null;
  };

  for (let i = 0; i < toks.length; i++) {
    if (used.has(i)) continue;
    const t = toks[i] as Tok;

    // «كل الزبائن [في منزلي]»
    if (isWord(t, ALL_WORDS) && isWord(toks[i + 1], CUSTOMER_WORDS)) {
      const site = siteAt(i + 2);
      const to = i + 2 + (site?.used ?? 0);
      targets.push({ refs: dir.customers.filter((c) => !site || c.site === site.site).map((c) => c.ref), from: i, to });
      take(i, to);
      continue;
    }
    // «هذا الزبون»
    if (isWord(t, THIS_WORDS) && isWord(toks[i + 1], CUSTOMER_WORDS) && dir.current) {
      targets.push({ refs: [dir.current], from: i, to: i + 2 });
      take(i, i + 2);
      continue;
    }

    const marker = isWord(t, CUSTOMER_WORDS);
    const numberMark = !marker && isWord(t, NUMBER_WORDS) && readNumber(toks, i + 1) !== null;
    if (marker || numberMark) {
      let k = i + 1;
      let site = marker ? siteAt(k) : null;
      if (site) k += site.used;
      if (isWord(toks[k], NUMBER_WORDS)) k++;
      const refs: string[] = [];
      let any = false;
      for (;;) {
        const at = k;
        const num = readNumber(toks, k);
        const ord = num ? null : readOrdinal(toks[k]);
        const value = num?.value ?? ord;
        if (value === null || value === undefined) break;
        // «ضيف لزبون 1 3 ميزات»: عدد بلا واو ولا فاصلة بعد الأول ليس زبوناً آخر
        if (any && !(toks[at] as Tok).brk && !/^و/.test((toks[at] as Tok).n) && !isWord(toks[at - 1], wordSet("و رقم زبون"))) break;
        k += num?.used ?? 1;
        const after = siteAt(k);
        if (after) {
          site = after;
          k += after.used;
        }
        any = true;
        const ref = byNumber(value, site?.site ?? null, i, k);
        if (ref && !refs.includes(ref)) refs.push(ref);
        // «1 و 3»، «1، وزبون 3»، «1 ورقم 3»
        let j = k;
        if (toks[j]?.n === "و") j++;
        while (isWord(toks[j], CUSTOMER_WORDS) || isWord(toks[j], NUMBER_WORDS)) j++;
        const more = readNumber(toks, j) ?? (readOrdinal(toks[j]) !== null ? { used: 1 } : null);
        const joined = toks[k] !== undefined && ((toks[k] as Tok).brk || /^و/.test((toks[k] as Tok).n));
        // «زبون 1 وعشرين يوم»: مدة لا زبون
        if (!more || !joined || readDuration(toks, j)) break;
        k = j;
      }
      if (any) {
        targets.push({ refs, from: i, to: k });
        take(i, k);
        i = k - 1;
        continue;
      }
      if (marker) {
        // بعد «زبون»: اسم متجر
        const named = matchAt(toks, i + 1, names);
        if (named) {
          const same = dir.customers.filter((c) => bareWords(c.name).join(" ") === bareWords(dir.customers.find((x) => x.ref === named.value)!.name).join(" "));
          if (same.length > 1) {
            const first = toks[i] as Tok;
            const last = toks[i + named.used] as Tok;
            doubts.push({
              kind: "which_customer",
              blocking: true,
              text: `أكثر من زبون باسم «${same[0]!.name}». أيهم تقصد؟`,
              fixes: same.map((c) => ({ label: `رقم ${c.no} — ${c.name}`, say: `${text.slice(0, first.start)}زبون رقم ${c.no}${text.slice(last.end)}` })),
            });
            take(i, i + 1 + named.used);
            targets.push({ refs: [], from: i, to: i + 1 + named.used });
          } else {
            targets.push({ refs: [named.value], from: i, to: i + 1 + named.used });
            take(i, i + 1 + named.used);
          }
          i += named.used;
          continue;
        }
      }
    }
  }

  // اسم متجر بلا كلمة «زبون»: «ضيف المحاسبة لألبسة الربيع». اسم من كلمة واحدة يحتاج حرف جر حتى لا يُخلط بميزة.
  for (let i = 0; i < toks.length; i++) {
    if (used.has(i)) continue;
    const m = matchAt(toks, i, names);
    if (!m || Array.from({ length: m.used }, (_, k) => used.has(i + k)).some(Boolean)) continue;
    const prep = /^(?:لل|ل|ب)/.test((toks[i] as Tok).n) || isWord(toks[i - 1], wordSet("عند من على ل الى لـ عن مع"));
    if (m.used === 1 && !prep && i !== 0) continue;
    if (m.used === 1 && matchAt(toks, i, FEATURE_INDEX)) continue;
    const entry = dir.customers.find((c) => c.ref === m.value)!;
    const same = dir.customers.filter((c) => bareWords(c.name).join(" ") === bareWords(entry.name).join(" "));
    if (same.length > 1) {
      const first = toks[i] as Tok;
      const last = toks[i + m.used - 1] as Tok;
      doubts.push({
        kind: "which_customer",
        blocking: true,
        text: `أكثر من زبون باسم «${entry.name}». أيهم تقصد؟`,
        fixes: same.map((c) => ({ label: `رقم ${c.no} — ${c.name}`, say: `${text.slice(0, first.start)}لزبون رقم ${c.no}${text.slice(last.end)}` })),
      });
      targets.push({ refs: [], from: i, to: i + m.used });
    } else {
      targets.push({ refs: [m.value], from: i, to: i + m.used });
    }
    for (let k = i; k < i + m.used; k++) used.add(k);
    i += m.used - 1;
  }
  if (targets.length === 0 && doubts.length === 0) {
    for (let i = 1; i < toks.length; i++) {
      const num = readNumber(toks, i);
      if (!num || readDuration(toks, i) || !(isWord(toks[i - 1], wordSet("من عند ل لـ على الى")) || /^ل\d+$/.test((toks[i] as Tok).n))) continue;
      const ref = byNumber(num.value, null, i, i + num.used);
      targets.push({ refs: ref ? [ref] : [], from: i, to: i + num.used });
      take(i, i + num.used);
      break;
    }
  }
  targets.sort((a, b) => a.from - b.from);
  return { targets, doubts, used };
}

// ── 2) الأسئلة ──

function readQuestion(toks: readonly Tok[], targets: readonly Target[], used: ReadonlySet<number>, dir: Directory): Question | null {
  const rest = toks.filter((_, i) => !used.has(i));
  const first = rest[0];
  if (!first) return null;
  const has = (words: ReadonlySet<string>) => rest.some((t) => isWord(t, words));
  const asks = verbOf(first.n) === "ask" || isWord(first, wordSet("مين كم شو قديش")) || (isWord(first, LAST) && isWord(rest[1], CHANGES));
  const refs = targets.flatMap((t) => t.refs);
  if (!asks) return null;

  const feature = (() => {
    for (let i = 0; i < toks.length; i++) {
      if (used.has(i)) continue;
      const m = matchAt(toks, i, FEATURE_INDEX);
      if (m) return m.value;
    }
    return null;
  })();
  if (has(wordSet("طلب طلبات الطلبات مطلوب"))) return { q: "requests" };
  if (refs.length === 2 && has(wordSet("فرق الفرق قارن"))) return { q: "compare", refs: [refs[0] as string, refs[1] as string] };
  const who = isWord(first, WHO) || (isWord(first, wordSet("كم قديش")) && toks.some((t) => isWord(t, CUSTOMER_WORDS)));
  const ending = has(END) || (has(TRIAL_WORDS) && who) || (has(SUBSCRIPTION_WORDS) && who);
  if (who && feature && !ending) {
    const neg = rest.some((t) => isWord(t, NEGATION));
    return { q: "who", feature, has: !neg };
  }
  if (who || has(END)) {
    if (has(wordSet("موقوف موقوفة موقفين متوقف"))) return { q: "state", state: "suspended" };
    if (has(wordSet("نايم ساكت خامل متوقفين")) || (rest.some((t) => isWord(t, NEGATION)) && has(wordSet("استعمل استخدم دخل فتح بيستعمل يستعمل يستخدم")))) return { q: "state", state: "inactive" };
    if (ending) {
      const past = has(wordSet("خلص خلصت انتهت انتهى منتهي منتهية"));
      const what = has(TRIAL_WORDS) ? "trial" : has(SUBSCRIPTION_WORDS) ? "subscription" : "any";
      if (past) return { q: "state", state: "expired" };
      let days = 7;
      for (let i = 0; i < toks.length; i++) {
        const d = used.has(i) ? null : readDuration(toks, i);
        if (d?.value.days) {
          days = d.value.days;
          break;
        }
      }
      if (has(wordSet("اليوم"))) days = 1;
      if (has(wordSet("بكرا بكرة غدا"))) days = 2;
      return { q: "ending", what, days };
    }
    if (has(TRIAL_WORDS)) return { q: "state", state: "trial" };
    if (has(wordSet("مشترك مشتركين فعال نشط"))) return { q: "state", state: "active" };
    if (toks.some((t) => isWord(t, CUSTOMER_WORDS)) || has(wordSet("عندي"))) return { q: "count" };
  }
  const about = refs.length > 0 ? refs : dir.current ? [dir.current] : [];
  if (has(LAST) || has(wordSet("عملت غيرت صار تغير"))) return { q: "last", refs: about };
  if (about.length > 0) return { q: "status", refs: about };
  if (has(wordSet("زبائن عملاء متاجر")) || toks.some((t) => isWord(t, CUSTOMER_WORDS))) return { q: "count" };
  return null;
}

// ── 3) الأوامر ──

interface Clause {
  readonly verb: Verb;
  readonly at: number;
  readonly from: number;
  readonly to: number;
}

/** أقرب الميزات اسماً لعبارة غير معروفة (للاقتراح). */
function suggestFeatures(words: readonly string[]): FeatureId[] {
  const scored = FEATURES.map((f) => {
    const pool = [f.label, f.description, ...FEATURE_WORDS[f.id]].flatMap(bareWords);
    const hit = words.filter((w) => w.length > 2 && pool.some((p) => p === w || close(p, w) || (w.length > 3 && p.length > 3 && (p.startsWith(w) || w.startsWith(p))))).length;
    return { id: f.id, hit };
  });
  return scored.filter((s) => s.hit > 0).sort((a, b) => b.hit - a.hit).slice(0, 3).map((s) => s.id);
}

export function understand(text: string, dir: Directory): Understood {
  const clean = joinPhones(text.trim().slice(0, 500));
  const toks = tokenize(clean);
  const empty: Understood = { text: clean, kind: "unclear", groups: [], question: null, doubts: [], notes: [] };
  if (toks.length === 0) return empty;

  const { targets, doubts, used } = findTargets(toks, dir, clean);
  const notes: string[] = [];

  const question = readQuestion(toks, targets, used, dir);
  if (question && !doubts.some((d) => d.blocking)) return { ...empty, kind: "question", question };

  // حدود الجمل: كل فعل يبدأ جملة حتى الفعل التالي. الكلمة التي هي جزء من اسم ميزة ليست فعلاً («إعادة التعبئة»).
  const clauses: Clause[] = [];
  const covered = new Set<number>();
  for (let i = 0; i < toks.length; i++) {
    if (used.has(i) || covered.has(i)) continue;
    const m = matchAt(toks, i, FEATURE_INDEX);
    if (m && m.used > 1) for (let k = i; k < i + m.used; k++) covered.add(k);
  }
  for (let i = 0; i < toks.length; i++) {
    if (used.has(i) || covered.has(i)) continue;
    const v = verbOf((toks[i] as Tok).n);
    if (!v || v === "ask") continue;
    // «غيّر اسم/تسمية»، «طبق قالب»، «ارجع عن»: كلمة واحدة تكفي لبداية الجملة
    if (v === "note" && !isWord(toks[i], wordSet("ملاحظة دون دوّن")) && !toks.slice(i, i + 3).some((t) => isWord(t, wordSet("ملاحظة")))) continue;
    if (v === "contact" && !toks.some((t) => /\d{7,}/.test(t.n))) continue;
    // «تطبيق توصيل» اسم لا أمر، إلا إن تبعه قالب: «تطبيق قالب كذا»
    if (v === "apply" && isWord(toks[i], wordSet("تطبيق")) && !toks.slice(i + 1, i + 3).some((t) => isWord(t, TEMPLATE_MARK))) continue;
    clauses.push({ verb: v, at: i, from: i + 1, to: toks.length });
  }
  for (let k = 0; k < clauses.length - 1; k++) clauses[k] = { ...(clauses[k] as Clause), to: (clauses[k + 1] as Clause).at };

  if (clauses.length === 0) {
    if (doubts.length > 0) return { ...empty, doubts };
    const refs = targets.flatMap((t) => t.refs);
    // «زبون 3» وحدها: اعرض حالته
    if (refs.length > 0 && toks.every((_, i) => used.has(i) || isWord(toks[i], FILLER))) return { ...empty, kind: "question", question: { q: "status", refs } };
    return {
      ...empty,
      doubts: [{ kind: "unclear", blocking: true, text: "لم أفهم المطلوب. ابدأ بفعل مثل: ضيف، احذف، أخفِ، سمِّ، مدّد، تراجع.", fixes: [] }],
    };
  }

  // توزيع الزبائن على الجمل: ما قبل أول فعل يعمّ الجميع؛ وما وقع مباشرة قبل فعل («... ولزبون 2 ضيف») يخص ما بعده
  const lead = targets.filter((t) => t.from < (clauses[0] as Clause).at);
  const own = clauses.map((c) => targets.filter((t) => t.from >= c.from && t.from < c.to));
  for (let k = 0; k < clauses.length - 1; k++) {
    const mine = own[k] as Target[];
    const last = mine[mine.length - 1];
    if (last && last.to === (clauses[k + 1] as Clause).at && (mine.length > 1 || lead.length > 0) && (own[k + 1] as Target[]).length === 0) {
      mine.pop();
      (own[k + 1] as Target[]).push(last);
    }
  }
  const refsOf = (list: readonly Target[]) => [...new Set(list.flatMap((t) => t.refs))];
  const resolved: (string[] | null)[] = own.map((list) => (list.length ? refsOf(list) : null));
  if (lead.length) {
    for (let k = 0; k < resolved.length && resolved[k] === null; k++) resolved[k] = refsOf(lead);
  }
  for (let k = 1; k < resolved.length; k++) resolved[k] ??= resolved[k - 1] ?? null;
  for (let k = resolved.length - 2; k >= 0; k--) resolved[k] ??= resolved[k + 1] ?? null;

  const customer = (ref: string) => dir.customers.find((c) => c.ref === ref);
  const groups = new Map<string, { refs: string[]; ops: Op[] }>();
  const push = (refs: readonly string[], ops: readonly Op[]) => {
    if (ops.length === 0 || refs.length === 0) return;
    const key = [...refs].sort().join("|");
    const g = groups.get(key) ?? { refs: [...refs], ops: [] };
    g.ops.push(...ops);
    groups.set(key, g);
  };

  let askedCustomer = false;
  clauses.forEach((c, k) => {
    let refs = resolved[k] ?? (dir.current ? [dir.current] : []);
    const ambiguous = (own[k] as Target[]).some((t) => t.refs.length === 0) || (lead.some((t) => t.refs.length === 0) && (own[k] as Target[]).length === 0);

    // «انسخ إعدادات زبون 1 لزبون 5» / «خلي زبون 5 مثل زبون 1»
    const likeAt = toks.findIndex((t, i) => i > c.at && i < c.to && isWord(t, LIKE_WORDS));
    if (c.verb === "copy" || (c.verb === "make" && likeAt > 0)) {
      const list = [...lead, ...(own[k] as Target[])].filter((t) => t.refs.length === 1);
      const split = c.verb === "copy" ? list : [...list].sort((a, b) => Number(a.from > likeAt) - Number(b.from > likeAt)).reverse();
      const from = split[0]?.refs[0];
      const to = split.slice(1).flatMap((t) => t.refs);
      const dest = to.length ? to : dir.current && from && dir.current !== from ? [dir.current] : [];
      if (!from || dest.length === 0) {
        doubts.push({ kind: "missing", blocking: true, text: "النسخ يحتاج زبونين: من أين وإلى أين؟ مثال: «انسخ إعدادات زبون 1 لزبون 5».", fixes: [] });
      } else push(dest, [{ t: "copy", from }]);
      return;
    }

    if (refs.length === 0 && !ambiguous) {
      if (!askedCustomer) {
        askedCustomer = true;
        doubts.push({
          kind: "no_customer",
          blocking: true,
          text: "لأي زبون؟ قل رقمه أو اسمه.",
          fixes: dir.customers.slice(0, 6).map((x) => ({ label: `${x.no} — ${x.name}`, say: `زبون رقم ${x.no} ${clean}` })),
        });
      }
      refs = [];
    }
    push(refs, readClause(c, refs));
  });

  function readClause(clause: Clause, refs: readonly string[]): Op[] {
    let c = clause;
    const ops: Op[] = [];
    const seen = new Set<number>([...used]);
    if (c.verb === "undo") {
      const names = toks.some((t, i) => i >= c.from && i < c.to && !used.has(i) && (matchAt(toks, i, FEATURE_INDEX) !== null || isWord(t, FIELD_MARK)));
      const back = toks.some((t, i) => i >= c.from && i < c.to && (isWord(t, LAST) || isWord(t, DEFAULT_WORDS)));
      if (names && !back) c = { ...c, verb: "add" };
    }
    const take = (from: number, n: number) => {
      for (let j = from; j < from + n; j++) seen.add(j);
    };
    const slice = () => toks.map((t, i) => ({ t, i })).filter(({ i }) => i >= c.from && i < c.to && !seen.has(i));
    const say = (i: number, n: number, by: string) => `${clean.slice(0, (toks[i] as Tok).start)}${by}${clean.slice((toks[i + n - 1] as Tok).end)}`;
    const inClause = (words: ReadonlySet<string>) => slice().find(({ t }) => isWord(t, words));

    // ملاحظة وتواصل: نص حر
    if (c.verb === "note") {
      const start = toks.findIndex((t, i) => i >= c.at && i < c.to && isWord(t, wordSet("ملاحظة")));
      const body = toks.filter((_, i) => i > Math.max(start, c.at) && i < c.to && !used.has(i));
      const textBody = body.length ? clean.slice((body[0] as Tok).start, (body[body.length - 1] as Tok).end).trim() : "";
      if (textBody) return [{ t: "note", text: textBody }];
      doubts.push({ kind: "missing", blocking: true, text: "ما نص الملاحظة؟", fixes: [] });
      return [];
    }
    const phone = toks.find((t, i) => i >= c.at && i < c.to && /^\d{8,15}$/.test(t.n) && !used.has(i));
    if (c.verb === "contact" || (phone && toks.some((t, i) => i >= c.at && i < c.to && verbOf(t.n) === "contact"))) {
      if (phone) return [{ t: "contact", phone: phone.n }];
    }

    // المدة أولاً حتى لا تُقرأ كلماتها شيئاً آخر
    let duration: Duration | undefined;
    for (const { i } of slice()) {
      if (seen.has(i)) continue;
      const d = readDuration(toks, i);
      if (d) {
        duration = d.value;
        take(i, d.used);
        break;
      }
    }

    // تراجع / إعادة للافتراضي
    const toDefault = inClause(DEFAULT_WORDS);
    if (c.verb === "undo" && !toDefault) return [{ t: "undo" }];
    if ((c.verb === "remove" || c.verb === "undo") && inClause(LAST) && inClause(CHANGE)) return [{ t: "undo" }];
    if (c.verb === "reset" || (toDefault && ["undo", "make", "add", "show"].includes(c.verb))) {
      return [{ t: "reset", what: inClause(FEATURE_MARK) ? "features" : inClause(FIELD_MARK) ? "fields" : "all" }];
    }

    // الاشتراك والتجربة
    const trial = inClause(TRIAL_WORDS);
    const sub = inClause(SUBSCRIPTION_WORDS);
    if (c.verb === "renew") return [{ t: "billing", action: "renew" }];
    if (c.verb === "extend" || (c.verb === "add" && trial && duration)) return [{ t: "billing", action: "extend", ...(duration ? { for: duration } : {}) }];
    if (trial && (c.verb === "remove" || c.verb === "suspend")) return [{ t: "billing", action: "end_trial" }];
    if (sub && (c.verb === "suspend" || c.verb === "remove")) return [{ t: "billing", action: "suspend" }];
    if (sub && c.verb === "add") return [{ t: "billing", action: "renew" }];

    // قالب
    const tplMark = inClause(TEMPLATE_MARK);
    if (tplMark || c.verb === "apply") {
      const index = phraseIndex((dir.templates ?? []).map((t) => [t.id, [t.name]] as const));
      for (const { i } of slice()) {
        const m = matchAt(toks, i, index);
        if (m) return [{ t: "template", id: m.value, name: dir.templates!.find((t) => t.id === m.value)!.name }];
      }
      doubts.push({
        kind: "missing",
        blocking: true,
        text: dir.templates?.length ? "أي قالب تقصد؟" : "لا توجد قوالب محفوظة بعد.",
        fixes: (dir.templates ?? []).slice(0, 5).map((t) => ({ label: t.name, say: `${clean} ${t.name}` })),
      });
      return [];
    }

    const forms = (() => {
      for (const { i } of slice()) {
        const m = matchAt(toks, i, FORM_INDEX);
        if (m) {
          take(i, m.used);
          return m.value;
        }
      }
      return null;
    })();

    // «كل الميزات ما عدا المحاسبة»
    const allAt = slice().find(({ t, i }) => isWord(t, ALL_WORDS) && isWord(toks[i + 1], EVERY_FEATURE));
    if (allAt && ["add", "remove", "suspend"].includes(c.verb)) {
      take(allAt.i, 2);
      const except: FeatureId[] = [];
      for (const { i } of slice()) {
        if (seen.has(i)) continue;
        const m = matchAt(toks, i, FEATURE_INDEX);
        if (m) {
          except.push(m.value);
          take(i, m.used);
        }
      }
      return [{ t: "features_all", on: c.verb === "add", except }];
    }

    const fields = refs.length ? (dir.fieldsOf?.(refs[0] as string) ?? []) : [];
    const fieldIndex = phraseIndex<string>(
      fields.map((f) => [`${f.form}/${f.id}`, [f.label, f.defaultLabel, ...(FIELD_WORDS[`${f.form}/${f.id}`] ?? [])]] as const),
    );
    const fieldMark = inClause(FIELD_MARK);
    if (fieldMark) take(fieldMark.i, 1);
    const wantsField = Boolean(fieldMark) || FIELD_INTENT.has(c.verb);

    /** الخانة عند i، مع مراعاة النموذج المذكور؛ وإن كانت في نموذجين يُسأل. */
    const fieldAt = (i: number): { form: FormId; id: string; used: number } | null => {
      const hits: { form: FormId; id: string; used: number }[] = [];
      let best = 0;
      for (const p of fieldIndex) {
        if (p.words.length < best || i + p.words.length > c.to) continue;
        if (!p.words.every((w, j) => !seen.has(i + j) && shapes((toks[i + j] as Tok).n).includes(w))) continue;
        const [form, ...rest] = p.value.split("/");
        if (!isFormId(form) || (forms && form !== forms)) continue;
        best = p.words.length;
        if (!hits.some((h) => h.form === form && h.id === rest.join("/"))) hits.push({ form, id: rest.join("/"), used: p.words.length });
      }
      const top = hits.filter((h) => h.used === best);
      if (top.length === 0) return null;
      if (top.length > 1) {
        const names = top.map((h) => ({ h, name: FORM_WORDS[h.form][0] as string }));
        doubts.push({
          kind: "which_field",
          blocking: false,
          text: `«${toks.slice(i, i + best).map((t) => t.raw).join(" ")}» موجودة في أكثر من نموذج. أخذت ${names[0]!.name}.`,
          fixes: names.slice(1).map(({ name }) => ({ label: name, say: `${clean} في ${name}` })),
        });
      }
      return top[0] as { form: FormId; id: string; used: number };
    };

    // إعادة التسمية: «سمّي الفئة القسم»، «غيّر اسم الماركة إلى البراند»
    if (c.verb === "rename" || (c.verb === "make" && inClause(wordSet("اسم اسمها اسمه تسمية")))) {
      const skip = wordSet("اسم تسمية خانة حقل اسمها اسمه");
      const list = slice().filter(({ t, i }) => !(isWord(t, skip) && !fieldAt(i)));
      const start = list[0];
      const f = start ? fieldAt(start.i) : null;
      if (start && f) {
        take(start.i, f.used);
        const rest = slice().filter(({ t, i }) => i >= start.i + f.used && !isWord(t, wordSet("الى إلى ل بـ ب ليصير تصير يصير صارت باسم لتصبح")) && !isWord(t, skip));
        while (rest.length > 1 && isWord(rest[rest.length - 1]?.t, TARGET_PREPS)) rest.pop();
        const body = rest.length ? clean.slice((rest[0] as { t: Tok }).t.start, (rest[rest.length - 1] as { t: Tok }).t.end) : "";
        // «لـالقسم» / «بالقسم»: حرف الجر الملتصق ليس من الاسم
        const label = body.replace(/^(?:لل|لـ|بـ)(?=\S)/, (m) => (m === "لل" ? "ال" : "")).trim();
        if (label) return [{ t: "field", form: f.form, id: f.id, label: label.slice(0, 60) }];
        doubts.push({ kind: "missing", blocking: true, text: "ما الاسم الجديد؟ مثال: «سمّي الفئة القسم».", fixes: [] });
        return [];
      }
      doubts.push({ kind: "unknown_field", blocking: true, text: "لم أجد هذه الخانة عند الزبون.", fixes: fieldFixes() });
      return [];
    }

    // خانة جديدة: «ضيف خانة رقم الهيكل نص إلزامية بنموذج الصنف»
    const isNewField = c.verb === "add" && fieldMark && (() => {
      const next = slice()[0];
      return !next || !fieldAt(next.i) || Boolean(inClause(NEW_WORDS));
    })();
    if (isNewField) {
      doubts.splice(doubts.findIndex((d) => d.kind === "which_field"), doubts.some((d) => d.kind === "which_field") ? 1 : 0);
      return newField(slice, take, forms);
    }

    // الإلزام والظهور لخانات: «خلي الماركة إلزامية»، «أخفِ الباركود»
    const req = inClause(REQUIRED_WORDS);
    const opt = inClause(OPTIONAL_WORDS);
    const hid = inClause(HIDDEN_WORDS);
    const vis = inClause(VISIBLE_WORDS);
    const negated = (at: number) => isWord(toks[at - 1], NEGATION);
    const setting: { hidden?: boolean; required?: boolean } | null =
      req ? { required: !negated(req.i) } : opt ? { required: false } : hid ? { hidden: !negated(hid.i) } : vis ? { hidden: negated(vis.i) }
        : c.verb === "hide" ? { hidden: true } : c.verb === "show" ? { hidden: false }
          : fieldMark && (c.verb === "remove" || c.verb === "suspend") ? { hidden: true } : fieldMark && c.verb === "add" ? { hidden: false } : null;
    for (const w of [req, opt, hid, vis]) {
      if (!w) continue;
      take(w.i, 1);
      if (negated(w.i)) take(w.i - 1, 1);
    }
    // «خلي المحاسبة مفعّلة/مقفلة»
    const on = inClause(wordSet("مفعل مفعلة شغالة شغال مفتوحة"));
    const off = inClause(wordSet("مقفل مقفلة مقفول معطلة معطل موقوفة"));
    for (const w of [on, off]) if (w) take(w.i, 1);
    const featureState: boolean | null = on ? !negated(on.i) : off ? negated(off.i) : c.verb === "add" || c.verb === "show" ? true : ["remove", "suspend", "hide"].includes(c.verb) ? false : null;

    const except = slice().find(({ t, i }) => isWord(t, EXCEPT_WORDS) && i > c.from)?.i ?? Number.POSITIVE_INFINITY;
    const unknown: { i: number; n: number }[] = [];
    for (const { t, i } of slice()) {
      if (seen.has(i) || i >= except) continue;
      if (wantsField) {
        const f = fieldAt(i);
        if (f && setting) {
          take(i, f.used);
          ops.push({ t: "field", form: f.form, id: f.id, ...setting });
          continue;
        }
      }
      const m = !fieldMark ? matchAt(toks, i, FEATURE_INDEX) : null;
      if (m && featureState !== null && i + m.used <= c.to) {
        take(i, m.used);
        if (!ops.some((o) => o.t === "feature" && o.id === m.value)) ops.push({ t: "feature", id: m.value, on: featureState, ...(featureState && duration ? { for: duration } : {}) });
        // «شيل الباركود»: ميزة الملصقات أم خانة الباركود؟ نختار الميزة ونعرض الاحتمال الآخر
        const word = toks.slice(i, i + m.used).map((x) => x.raw).join(" ");
        const alsoField = !featureState && fieldIndex.some((p) => p.words.length === m.used && p.words.every((w, j) => shapes((toks[i + j] as Tok).n).includes(w)));
        if (alsoField) {
          doubts.push({
            kind: "or_field",
            blocking: false,
            text: `فهمت «${word}» على أنها ميزة «${featureLabel(m.value)}».`,
            fixes: [{ label: `قصدت خانة «${word}» في النموذج`, say: say(c.at, 1, "أخفِ خانة") }],
          });
        }
        continue;
      }
      if (isWord(t, FILLER) || isWord(t, FEATURE_MARK) || isWord(t, OPT_WORDS) || isWord(t, FROM) || isWord(t, TO) || isWord(t, HAVE)) continue;
      const last = unknown[unknown.length - 1];
      if (last && last.i + last.n === i && !t.brk && !/^و./.test(t.n)) last.n += 1;
      else unknown.push({ i, n: 1 });
    }

    for (const u of unknown) {
      const words = toks.slice(u.i, u.i + u.n);
      const raw = clean.slice((words[0] as Tok).start, (words[words.length - 1] as Tok).end).replace(/^و(?=ال|[^\s]{3,})/, "");
      // خطأ سمع محتمل: كلمة واحدة قريبة من اسم معروف
      if (words.length === 1) {
        const near = !fieldMark && featureState !== null ? nearWord(words[0] as Tok, FEATURE_INDEX) : null;
        if (near && !ops.some((o) => o.t === "feature" && o.id === near.value)) {
          ops.push({ t: "feature", id: near.value, on: featureState as boolean, ...(featureState && duration ? { for: duration } : {}) });
          notes.push(`«${raw}» قرأتها «${featureLabel(near.value)}»`);
          continue;
        }
        const nearField = wantsField && setting ? nearWord(words[0] as Tok, fieldIndex) : null;
        if (nearField && setting) {
          const [form, ...rest] = nearField.value.split("/");
          if (isFormId(form)) {
            ops.push({ t: "field", form, id: rest.join("/"), ...setting });
            notes.push(`«${raw}» قرأتها خانة «${fields.find((f) => `${f.form}/${f.id}` === nearField.value)?.label ?? raw}»`);
            continue;
          }
        }
      }
      if (wantsField) {
        doubts.push({ kind: "unknown_field", blocking: ops.length === 0, text: `لا توجد خانة اسمها «${raw}» عند الزبون.`, fixes: fieldFixes() });
      } else {
        const near = suggestFeatures(bareWords(raw));
        doubts.push({
          kind: "unknown_feature",
          blocking: ops.length === 0,
          text: `«${raw}» ليست ميزة موجودة في النظام بعد.`,
          fixes: near.map((id) => ({ label: `تقصد «${featureLabel(id)}»؟`, say: say(u.i, u.n, featureLabel(id)) })),
          ...(featureState ? { request: { title: raw, refs } } : {}),
        });
      }
    }

    // فعل بلا مفعول: «وقف زبون 5»، «شغّل زبون 5» = الاشتراك نفسه
    if (ops.length === 0 && unknown.length === 0 && refs.length > 0) {
      if (c.verb === "suspend") return [{ t: "billing", action: "suspend" }];
      if (c.verb === "add" && isWord(toks[c.at], wordSet("فعل فعّل شغل شغّل افتح"))) return [{ t: "billing", action: "renew" }];
      doubts.push({ kind: "missing", blocking: true, text: `ماذا ${featureState === false ? "أحذف" : "أغيّر"} عند ${customer(refs[0] as string)?.name ?? "الزبون"}؟`, fixes: [] });
    }
    return ops;

    function fieldFixes() {
      return fields.slice(0, 5).map((f) => ({ label: f.label, say: `${(toks[c.at] as Tok).raw} خانة ${f.label}` }));
    }
  }

  function newField(slice: () => { t: Tok; i: number }[], take: (from: number, n: number) => void, form: FormId | null): Op[] {
    let type: CustomFieldType = "text";
    let typed = false;
    const optAt = slice().find(({ t, i }) => isWord(t, OPTIONS_WORDS) && i > 0);
    let options: string[] = [];
    if (optAt) {
      const rest = slice().filter(({ i }) => i > optAt.i);
      const parts: Tok[][] = [];
      for (const { t } of rest) {
        const joined = /^و./.test(t.n) && t.n.length > 2;
        if (isWord(t, OPT_WORDS)) {
          parts.push([]);
          continue;
        }
        if (parts.length === 0 || t.brk || joined) parts.push([]);
        (parts[parts.length - 1] as Tok[]).push(t);
      }
      options = parts
        .filter((p) => p.length > 0)
        .map((p, k) => {
          const s = clean.slice((p[0] as Tok).start, (p[p.length - 1] as Tok).end);
          return k > 0 && !(p[0] as Tok).brk && /^و/.test(s) ? s.slice(1) : s;
        });
      if (options.length) type = "select";
      take(optAt.i, toks.length - optAt.i);
    }
    const req = slice().find(({ t }) => isWord(t, REQUIRED_WORDS));
    const required = Boolean(req) && !isWord(toks[(req?.i ?? 0) - 1], NEGATION);
    if (req) take(req.i, 1);
    const o = slice().find(({ t }) => isWord(t, OPTIONAL_WORDS));
    if (o) take(o.i, 1);
    // النوع بعد «نوعها»، أو كلمة نوع في آخر الجملة: «رقم الهيكل نص» (لا «رقم» في أول الاسم)
    const kindAt = slice().find(({ t }) => isWord(t, wordSet("نوعها نوعه نوع")));
    const list = slice().filter(({ t }) => !isWord(t, NEW_WORDS));
    for (const { i } of kindAt ? list.filter((x) => x.i > kindAt.i) : list.slice(1)) {
      if (typed) break;
      const m = matchAt(toks, i, TYPE_INDEX);
      const tail = list[list.length - 1];
      if (m && (kindAt || (tail && i + m.used - 1 === tail.i))) {
        type = options.length ? "select" : m.value;
        typed = true;
        take(i, m.used);
      }
    }
    if (kindAt) take(kindAt.i, 1);
    const name = slice().filter(({ t }) => !isWord(t, NEW_WORDS));
    while (name.length > 1 && isWord(name[name.length - 1]?.t, TARGET_PREPS)) name.pop();
    const label = name.length ? clean.slice((name[0] as { t: Tok }).t.start, (name[name.length - 1] as { t: Tok }).t.end).trim() : "";
    if (!label) {
      doubts.push({ kind: "missing", blocking: true, text: "ما اسم الخانة الجديدة؟ مثال: «ضيف خانة رقم الهيكل».", fixes: [] });
      return [];
    }
    if (type === "select" && options.length === 0) {
      doubts.push({ kind: "missing", blocking: true, text: `ما خيارات «${label}»؟ مثال: «خياراتها ممتاز، جيد، وسط».`, fixes: [] });
      return [];
    }
    return [{ t: "custom", form: form ?? "template", label: label.slice(0, 60), type, required: type === "boolean" ? false : required, options }];
  }

  const list = [...groups.values()];
  return { text: clean, kind: list.length > 0 ? "change" : "unclear", groups: list, question: null, doubts, notes };
}

/** زبائن مذكورون في الجملة (لتحميل خاناتهم قبل الفهم الكامل). */
export function mentionedCustomers(text: string, dir: Directory): string[] {
  const clean = joinPhones(text.trim().slice(0, 500));
  const { targets } = findTargets(tokenize(clean), dir, clean);
  const refs = [...new Set(targets.flatMap((t) => t.refs))];
  return refs.length ? refs : dir.current ? [dir.current] : [];
}
