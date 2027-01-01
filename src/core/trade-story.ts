// يوم في محل من هذه المهنة، بأربع شاشات من النظام: تُضيف، تبحث، تنفّذ، وتعرف ما ينقصك.
// الكلام مكتوب هنا، وكل ما على الشاشة محسوب: الخانات من القالب، والبضاعة من trade-goods، والنتائج من محرك بحث النظام نفسه.
import { SearchIndex } from "@/lib/search/engine";
import { resolveForm, type FormId, type ResolvedField } from "./customization";
import { customizationOf } from "./customization-snapshot";
import { factsOf } from "./item-facts";
import { getPreset } from "./presets";
import type { GalleryTemplate } from "./template-gallery";
import { goodsOf, type GoodsItem, type GoodsValue, type GoodsVariant } from "./trade-goods";

/** say: ما يحدث في المحل. does: ما يفعله النظام. */
interface Words { readonly say: string; readonly does: string }
interface Script {
  /** الصنف الذي يُضاف أمام الزائر. */
  readonly item: number;
  readonly add: Words;
  /** ما يكتبه صاحب المحل في خانة البحث. */
  readonly ask: string;
  readonly find: Words;
  readonly act: Words & { readonly show: "reservation" | "rma" | "receiving" | "lots" };
  readonly low: Words;
}

const SCRIPTS: Readonly<Record<string, Script>> = {
  clothing: {
    item: 0, ask: "عباية أسود",
    add: { say: "وصلت قمصان جديدة", does: "المقاس واللون إلزاميان، فلا تدخل قطعة ناقصة البيانات." },
    find: { say: "زبونة تسأل عن عباية سوداء", does: "تكتب سؤالها كما هو، فترى كل مقاس وكم بقي منه." },
    act: { show: "rma", say: "زبون يريد مقاساً أكبر", does: "تسجّل المرتجع ومعه نوعه وسببه." },
    low: { say: "ماذا تطلب من المعمل؟", does: "المقاسات التي قلّت أمامك، ومعها الكمية المقترحة." },
  },
  food: {
    item: 0, ask: "جبنة",
    add: { say: "وصلت جبنة بيضاء", does: "تختار «مبرّدة»، فتظهر خانة الحرارة المطلوبة." },
    find: { say: "سوبر ماركت يسأل عن الجبنة", does: "الكمية والسعر ومدة الصلاحية من أول حرف." },
    act: { show: "lots", say: "طلبية جاهزة للتحضير", does: "القائمة تبدأ بالأقرب انتهاءً، فيخرج القديم قبل الجديد." },
    low: { say: "ماذا تطلب غداً؟", does: "الأصناف التي نزلت تحت الحد، ومعها الكمية المقترحة." },
  },
  "auto-parts": {
    item: 3, ask: "هايلوكس 2018",
    add: { say: "وصلك ضوء مستعمل", does: "تختار «مستعملة»، فتظهر خانة تصف حالتها." },
    find: { say: "زبون معه هايلوكس 2018", does: "تكتبها كما قالها، فتظهر القطعة التي تركب على سنته." },
    act: { show: "reservation", say: "ورشة تحجز رديتر", does: "تحجزه باسمها ومعه رقم الشاسيه، فلا يُباع لغيرها." },
    low: { say: "ماذا ينقص الرفوف؟", does: "القطع التي قلّت، ومعها الكمية المقترحة للطلب." },
  },
  "moto-parts": {
    item: 0, ask: "YBR125 2015",
    add: { say: "وصلت رفارف جديدة", does: "تختار «قطع خارجية»، فتظهر الجهة وحالة الدهان." },
    find: { say: "زبون معه YBR موديل 2015", does: "تكتبها كما قالها، فتظهر قطع دراجته من كل الأقسام." },
    act: { show: "rma", say: "مرآة رجعت لأنها للجهة الأخرى", does: "تسجّل المرتجع وسببه، فتعود القطعة إلى رفها." },
    low: { say: "ماذا ينقص كل قسم؟", does: "القطع التي قلّت، ومعها الكمية المقترحة للطلب." },
  },
  phones: {
    item: 0, ask: "ساعة ذكية",
    add: { say: "وصلت أجهزة مجمركة", does: "تؤشّر «مجمرك»، فتظهر خانة رقم البيان." },
    find: { say: "زبون يسأل عن ساعة", does: "الموديل والحالة والسعر، وكم بقي منها." },
    act: { show: "rma", say: "سماعة رجعت بعطل", does: "وصف العطل إلزامي مع كل مرتجع، فتعرف ماذا تعالج." },
    low: { say: "أي إكسسوار قارب على النفاد؟", does: "القائمة جاهزة، ومعها الكمية المقترحة." },
  },
  building: {
    item: 0, ask: "كبل 2.5",
    add: { say: "وصلت لفّات كبل", does: "القسم والقياس إلزاميان، والبيع بالمتر." },
    find: { say: "كهربائي يسأل عن كبل 2.5", does: "ترى كم متراً عندك وسعر المتر." },
    act: { show: "reservation", say: "متعهد يحجز 80 متراً", does: "الحجز باسمه وباسم الورشة، والمتاح ينقص فوراً." },
    low: { say: "ماذا تطلب من المعمل؟", does: "ما نزل تحت الحد، ومعه الكمية المقترحة." },
  },
  beauty: {
    item: 0, ask: "عطر خشبي",
    add: { say: "ركّبت عطراً جديداً", does: "تختار «تركيب»، فتظهر خانة نسبة الزيت." },
    find: { say: "زبون يسأل عن عطر خشبي", does: "كل حجم بسعره، وكم بقي منه." },
    act: { show: "lots", say: "طلبية لصالون تجميل", does: "القائمة تبدأ بالأقرب انتهاءً، فيخرج القديم قبل الجديد." },
    low: { say: "ماذا ينقص الواجهة؟", does: "الأحجام التي قلّت، ومعها الكمية المقترحة." },
  },
  distribution: {
    item: 1, ask: "عصير",
    add: { say: "صنف جديد بالكرتونة", does: "الوحدة كرتونة، وكم قطعة داخلها خانة إلزامية." },
    find: { say: "مندوب يسأل عن العصير", does: "الكمية والسعر من أول كلمة." },
    act: { show: "receiving", say: "شاحنة بضاعة مستوردة", does: "الشاحنة والسائق ورقم البيان مع أمر الاستلام نفسه." },
    low: { say: "ماذا تطلب من المعامل؟", does: "الأصناف التي نزلت تحت الحد، ومعها الكمية المقترحة." },
  },
  homeware: {
    item: 0, ask: "طنجرة غرانيت",
    add: { say: "وصل طقم كاسات", does: "تؤشّر «قابل للكسر»، فتظهر طريقة التغليف." },
    find: { say: "زبونة تسأل عن طنجرة", does: "كل قياس ولون بسعره، وكم بقي منه." },
    act: { show: "rma", say: "مزهرية رجعت مشروخة", does: "تسجّلها ومعها أين انكسرت." },
    low: { say: "ماذا ينقص الرفوف؟", does: "ما قلّ من كل لون وقياس، ومعه الكمية المقترحة." },
  },
  appliances: {
    item: 0, ask: "غسالة 8",
    add: { say: "وصلت غسالات", does: "تؤشّر «يحتاج تركيباً»، فتظهر أجرة التركيب." },
    find: { say: "زبون يريد غسالة 8 كيلو", does: "السعة والسعر، وكم جهازاً عندك." },
    act: { show: "reservation", say: "حجز سخان مع توصيل", does: "عنوان الزبون وهاتفه إلزاميان، فالتوصيل بلا اتصالات." },
    low: { say: "ماذا تطلب قبل الموسم؟", does: "الأجهزة التي قلّت، ومعها الكمية المقترحة." },
  },
  furnishing: {
    item: 0, ask: "كنبة رمادي",
    add: { say: "كنبة تفصيل حسب الطلب", does: "تؤشّر «تفصيل»، فتظهر مدة التجهيز بالأيام." },
    find: { say: "زبون يسأل عن كنبة رمادية", does: "الأبعاد والسعر، وكم قطعة في المعرض." },
    act: { show: "reservation", say: "الزبون اعتمد الكنبة", does: "الحجز ومعه موعد التسليم وعنوانه." },
    low: { say: "ماذا ينقص المعرض؟", does: "القطع التي قلّت، ومعها الكمية المقترحة." },
  },
};

export interface ShownField {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly unit: string | null;
  readonly checked: boolean;
  readonly required: boolean;
  /** فتحها شرط: هي ما يميّز نظامنا، فتُبرز. */
  readonly opened: boolean;
}
export interface FoundRow { readonly name: string; readonly facts: readonly string[]; readonly price: number; readonly qty: number; readonly unit: string }
export type Scene =
  | { readonly kind: "form"; readonly title: string; readonly fields: readonly ShownField[]; readonly button: string; readonly done: string }
  | { readonly kind: "search"; readonly title: string; readonly query: string; readonly rows: readonly FoundRow[] }
  | { readonly kind: "doc"; readonly title: string; readonly item: string; readonly qty: string; readonly fields: readonly ShownField[]; readonly button: string; readonly done: string; readonly left: { readonly from: number; readonly to: number } | null }
  | { readonly kind: "lots"; readonly title: string; readonly item: string; readonly customer: string; readonly need: number; readonly lots: readonly { code: string; days: number; have: number; take: number }[] }
  | { readonly kind: "low"; readonly title: string; readonly rows: readonly { name: string; have: number; min: number; order: number; unit: string }[] };
export interface StoryStep extends Words { readonly scene: Scene }

const show = (f: ResolvedField, v: GoodsValue): string => {
  if (v === true) return "نعم";
  if (typeof v === "object") return `${v.length} × ${v.width} × ${v.height}`;
  if (typeof v === "string" && /^\+\d+$/.test(v)) return `بعد ${v.slice(1)} يوماً`;
  return f.def?.options?.find((o) => o.value === v)?.label ?? String(v);
};
const shown = (f: ResolvedField, v: GoodsValue): ShownField => ({
  key: f.id, label: f.label, value: show(f, v), unit: f.def?.unit ?? null, checked: v === true, required: f.required, opened: f.custom?.rules?.when !== undefined,
});

/** خمس خانات تكفي الشاشة: الاسم، ثم ما يميّز المهنة، ولا تسقط خانة مشروطة ولا التي فتحتها. */
const ROOM = 5;

export function storyOf(t: GalleryTemplate): readonly StoryStep[] {
  const script = SCRIPTS[t.id];
  if (!script) throw new Error(`لا قصة لمهنة ${t.id}`);
  const goods = goodsOf(t.id);
  const preset = getPreset(t.sector);
  const custom = customizationOf(t.snapshot);
  const fields = (form: FormId) => resolveForm(form, [preset], custom).filter((f) => !f.hidden);
  const [ofItem, ofVariant] = [fields("template"), fields("variant")];
  const unit = (i: GoodsItem) => preset.units.find((u) => u.id === (i.unit ?? preset.defaultUnit))?.label ?? "";
  const filled = (list: readonly ResolvedField[], values: Readonly<Record<string, GoodsValue>>) =>
    list.flatMap((f) => (values[f.key] === undefined || values[f.key] === false ? [] : [shown(f, values[f.key]!)]));
  const variantText = (v: GoodsVariant | undefined) => filled(ofVariant, v?.a ?? {}).filter((f) => f.key !== "attr:pack_size").map((f) => (f.unit ? `${f.value} ${f.unit}` : f.value)).join(" ");
  const nameOf = (item: number, variant = 0) => [goods.items[item]!.name, variantText(goods.items[item]!.variants[variant])].filter(Boolean).join(" ");
  const document = (form: FormId, values: Readonly<Record<string, GoodsValue>>) => filled(fields(form), values);

  const rows: (FoundRow & { words: string; codes: readonly string[]; min: number })[] = goods.items.flatMap((i) => {
    const f = factsOf(ofItem, i.a ?? {}, i.cf ?? {});
    return i.variants.map((v) => ({ name: [i.name, variantText(v)].filter(Boolean).join(" "), facts: f.line, words: f.words, codes: f.codes, price: i.price, qty: v.qty, unit: unit(i), min: v.min ?? 0 }));
  });
  const found = new SearchIndex(rows, (r) => ({ name: r.name, codes: r.codes, extra: [r.words] })).search(script.ask, 3).map((h) => h.item);

  const it = goods.items[script.item]!;
  const all = [...filled(ofItem, { name: it.name, ...(it.unit ? { unit: unit(it) } : {}), ...(it.brand ? { brand: it.brand } : {}), ...it.a, ...it.cf }), ...filled(ofVariant, it.variants[0]!.a ?? {})];
  const opened = all.find((f) => f.opened);
  const gate = opened && ofItem.find((f) => f.id === opened.key)?.custom?.rules?.when?.field;
  const must = (f: ShownField) => f.key === "core:name" || f === opened || f.key === gate;
  const own = all.filter((f) => !must(f)).sort((a, b) => Number(b.required) - Number(a.required)).slice(0, ROOM - all.filter(must).length);
  const add: Scene = { kind: "form", title: "صنف جديد", fields: all.filter((f) => must(f) || own.includes(f)), button: "حفظ الصنف", done: "حُفظ الصنف" };

  const { reservation: r, rma, receiving } = goods;
  const stock = goods.items[r.item]!.variants[r.variant ?? 0]!;
  const qty = (n: number, i: number) => `${n} ${unit(goods.items[i]!)}`;
  const acts: Record<Script["act"]["show"], () => Scene> = {
    reservation: () => ({ kind: "doc", title: "حجز لطلب", item: nameOf(r.item, r.variant), qty: qty(r.qty, r.item), fields: document("reservation", { customer: r.customer, ...r.cf }), button: "حجز", done: "حُجزت الكمية", left: { from: stock.qty, to: stock.qty - r.qty } }),
    rma: () => ({ kind: "doc", title: "مرتجع جديد", item: nameOf(rma.item, rma.variant), qty: qty(rma.qty, rma.item), fields: document("rma", { customer: rma.customer, reason: rma.reason, ...rma.cf }), button: "تسجيل المرتجع", done: "سُجّل المرتجع", left: null }),
    receiving: () => ({ kind: "doc", title: "أمر استلام", item: nameOf(receiving!.lines[0]!.item), qty: qty(receiving!.lines[0]!.qty, receiving!.lines[0]!.item), fields: document("receiving", { supplier: receiving!.supplier, ...receiving!.cf }), button: "إنشاء الأمر", done: "أُنشئ أمر الاستلام", left: null }),
    lots: () => {
      let need = r.qty;
      const lots = [...stock.lots!].sort((a, b) => a[1] - b[1]).map(([code, days, have]) => {
        const take = Math.min(need, have);
        need -= take;
        return { code, days, have, take };
      });
      return { kind: "lots", title: "قائمة تجهيز", item: nameOf(r.item, r.variant), customer: r.customer, need: r.qty, lots };
    },
  };
  // الكمية المقترحة كما يحسبها النظام: ضعف الحد ناقص الرصيد (listLowStock)
  const low = rows.filter((x) => x.qty < x.min).slice(0, 3).map((x) => ({ name: x.name, have: x.qty, min: x.min, order: x.min * 2 - x.qty, unit: x.unit }));
  return [
    { ...script.add, scene: add },
    { ...script.find, scene: { kind: "search", title: "الأصناف", query: script.ask, rows: found } },
    { say: script.act.say, does: script.act.does, scene: acts[script.act.show]() },
    { ...script.low, scene: { kind: "low", title: "أصناف تحتاج إعادة طلب", rows: low } },
  ];
}
