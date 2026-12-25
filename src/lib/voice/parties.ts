// أوامر الزبائن بالصوت: سند قبض أو دفع بجملة واحدة، وزبون جديد باسمه ورقمه. دوال نقية، ونتيجتها اقتراح يؤكده المستخدم.
//   «قبضت من أبو أحمد خمسين ألف» · «دفعت لمعمل النور ميتين دولار» · «صرفت كهربا تلاتين ألف»
//   «زبون جديد محلات الياسمين رقمه 0944 300 400»
import { readNumbers } from "./calculator";
import { normalizeArabic } from "./interpret";

export interface Named {
  id: string;
  name: string;
}
export interface CashBox extends Named {
  currency: string | null;
}

export interface VoucherIntent {
  kind: "receipt" | "payment";
  /** party:<id> أو account:<id> كما ينتظره نموذج السند. */
  target: string;
  targetName: string;
  amount: number;
  usd: boolean;
  cashAccountId: string;
}
export type VoucherReading = { ok: true; intent: VoucherIntent } | { ok: false; problem: string };

const set = (...w: string[]) => new Set(w.map(normalizeArabic));
// «دفعت» = أنا دفعت (صرف)، و«دفع أبو أحمد» = هو دفع لي (قبض)
const RECEIPT = set("قبضت", "قبض", "اقبض", "استلمت", "استلم", "وصلني", "وصلتني", "اجاني", "إجاني", "دفع", "دفعلي", "سدد", "سددلي", "عطاني", "أعطاني");
const PAYMENT = set("دفعت", "ادفع", "صرفت", "صرف", "اصرف", "سددت", "عطيت", "أعطيت");
/** كلمات لا تميّز شخصاً عن آخر وحدها. */
const COMMON = set("أبو", "ابو", "أم", "محل", "محلات", "شركة", "مؤسسة", "معمل", "الحاج", "السيد", "من", "إلى", "على", "في", "عند", "لي");
const EXPENSE = set("كهربا", "كهرباء", "مي", "ماء", "إيجار", "ايجار", "أجار", "أجور", "اجرة", "راتب", "رواتب", "مصروف", "مصاريف", "بنزين", "مازوت", "انترنت", "نقل", "ضيافة", "صيانة");

const split = (s: string) => normalizeArabic(s).replace(/[^\p{L}\p{N}.\s]/gu, " ").split(/\s+/).filter(Boolean);
/** جذور الكلمة المسموعة: بلا «ل/لـ/و/ب» الملتصقة ولا «ال» التعريف. */
function stems(word: string): string[] {
  const out = [word];
  for (const p of ["لل", "ال", "ل", "و", "ب"]) if (word.startsWith(p) && word.length - p.length >= 3) out.push(word.slice(p.length));
  return out.flatMap((w) => (w.startsWith("ال") && w.length > 4 ? [w, w.slice(2)] : [w]));
}

/** الاسم المسموع بين الأسماء. التعادل بين اثنين = غامض: لا نخمّن في مال الناس. */
export function matchName<T extends Named>(text: string, list: readonly T[]): { item: T | null; ambiguous: T[] } {
  const heard = new Set(split(text).flatMap(stems));
  const scored = list
    .map((item) => {
      const words = split(item.name).map((w) => (w.startsWith("ال") && w.length > 4 ? w.slice(2) : w));
      const hit = words.filter((w) => heard.has(w));
      const strong = hit.some((w) => !COMMON.has(w));
      return { item, score: strong ? hit.length + hit.length / words.length : 0 };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored[0]) return { item: null, ambiguous: [] };
  const top = scored.filter((x) => x.score === scored[0]!.score);
  return top.length === 1 ? { item: top[0]!.item, ambiguous: [] } : { item: null, ambiguous: top.map((x) => x.item) };
}

export function interpretVoucher(
  text: string,
  ctx: { parties: readonly Named[]; accounts: readonly Named[]; expenseAccountId?: string; cash: readonly CashBox[] },
): VoucherReading {
  const words = split(text);
  const kind = words.some((w) => PAYMENT.has(w)) ? "payment" : words.some((w) => RECEIPT.has(w)) ? "receipt" : null;
  if (!kind) return { ok: false, problem: "ابدأ بـ«قبضت من…» أو «دفعت لـ…»." };

  const party = matchName(text, ctx.parties);
  if (party.ambiguous.length) return { ok: false, problem: `أكثر من اسم يطابق: ${party.ambiguous.map((p) => p.name).join("، ")}. قل الاسم كاملاً.` };
  let target: { ref: string; name: string } | null = party.item ? { ref: `party:${party.item.id}`, name: party.item.name } : null;
  if (!target) {
    const account = matchName(text, ctx.accounts).item;
    if (account) target = { ref: `account:${account.id}`, name: account.name };
    else if (kind === "payment" && ctx.expenseAccountId && words.flatMap(stems).some((w) => EXPENSE.has(w))) {
      target = { ref: `account:${ctx.expenseAccountId}`, name: ctx.accounts.find((a) => a.id === ctx.expenseAccountId)?.name ?? "مصاريف" };
    }
  }
  if (!target) return { ok: false, problem: "لم أجد هذا الاسم بين زبائنك ومورديك. أضفه أولاً أو قله كما هو مسجّل." };

  // أرقام قد تكون جزءاً من الاسم («أبو ستة») لا تُحسب مبلغاً
  const nameWords = new Set(split(target.name));
  const numbers = readNumbers(text.split(/\s+/).filter((w) => !nameWords.has(normalizeArabic(w))).join(" ")).filter((n) => n > 0);
  if (numbers.length !== 1) return { ok: false, problem: numbers.length ? "سمعت أكثر من رقم. قل المبلغ مرة واحدة." : "لم أسمع المبلغ." };

  const usd = words.some((w) => /^(ب|ال|بال)?دولار(ات)?$/.test(w));
  const box = ctx.cash.find((c) => (usd ? c.currency === "USD" : !c.currency));
  if (!box) return { ok: false, problem: usd ? "لا يوجد صندوق دولار. أنشئه من «الصناديق والعملات»." : "لا يوجد صندوق بالعملة الأساسية." };
  return { ok: true, intent: { kind, target: target.ref, targetName: target.name, amount: numbers[0]!, usd, cashAccountId: box.id } };
}

export interface PartyIntent {
  kind: "customer" | "supplier";
  name: string;
  phone: string | null;
}

const PARTY_LEAD = set("ضيف", "أضف", "اضف", "سجل", "سجّل", "زبون", "زبونة", "عميل", "مورد", "جديد", "جديدة", "اسمه", "اسمها", "اسم", "باسم");
const PHONE_WORDS = set("رقمه", "رقمها", "رقم", "هاتف", "هاتفه", "هاتفها", "تلفون", "تلفونه", "موبايل", "موبايله", "جوال", "جواله", "ورقمه", "ورقمها", "ورقم");

export function interpretParty(text: string): PartyIntent | null {
  const words = text.trim().split(/\s+/);
  const norm = words.map(normalizeArabic);
  const cut = norm.findIndex((w, i) => PHONE_WORDS.has(w) || (/^\+?\d{4,}$/.test(w) && i > 0));
  let start = 0;
  while (start < norm.length && PARTY_LEAD.has(norm[start]!)) start++;
  const name = words.slice(start, cut < 0 ? undefined : cut).join(" ").trim();
  if (name.length < 2) return null;
  const digits = cut < 0 ? "" : norm.slice(cut).join("").replace(/[^\d+]/g, "");
  return { kind: norm.slice(0, start).includes(normalizeArabic("مورد")) ? "supplier" : "customer", name, phone: digits.length >= 6 ? digits : null };
}
