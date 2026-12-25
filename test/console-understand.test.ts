// فهم أوامر مالك المنصة بالكلام: جمل كما تُقال فعلاً (فصحى وشامية وأخطاء سمع) ← أوامر مهيكلة لكل زبون.
import { describe, expect, it } from "vitest";
import { SITE_WORDS } from "../src/core/console/lexicon";
import { ROOM_TIPS, customerTips } from "../src/core/console/tips";
import { ago, clock, dayLabel } from "../src/core/console/when";
import { FEATURES } from "../src/core/features";
import { durationEnd, readDuration, readNumber, tokenize } from "../src/core/console/text";
import { mentionedCustomers, understand, type Directory, type Op, type Understood } from "../src/core/console/understand";

const dir: Directory = {
  site: "warehouse",
  customers: [
    { ref: "w1", site: "warehouse", no: 1, name: "ألبسة الربيع" },
    { ref: "w2", site: "warehouse", no: 2, name: "عالم الكهرباء" },
    { ref: "w3", site: "warehouse", no: 3, name: "بيت الخشب" },
    { ref: "w4", site: "warehouse", no: 4, name: "مستودع الفرات" },
    { ref: "w5", site: "warehouse", no: 5, name: "ماهر" },
    { ref: "w25", site: "warehouse", no: 25, name: "دار الزجاج" },
    { ref: "h3", site: "homeware", no: 3, name: "بيت النحاس" },
    { ref: "h7", site: "homeware", no: 7, name: "الأنوار" },
    { ref: "a7", site: "accounting", no: 7, name: "دكان الحي" },
  ],
  templates: [
    { id: "t1", name: "متجر ألبسة" },
    { id: "t2", name: "أدوات منزلية" },
  ],
  fieldsOf: () => [
    { form: "template", id: "core:name", label: "اسم الصنف", defaultLabel: "اسم الصنف" },
    { form: "template", id: "core:category", label: "الفئة", defaultLabel: "الفئة" },
    { form: "template", id: "core:brand", label: "الماركة", defaultLabel: "العلامة التجارية" },
    { form: "template", id: "core:base_price", label: "السعر الأساسي", defaultLabel: "السعر الأساسي" },
    { form: "template", id: "attr:fabric", label: "نوع القماش", defaultLabel: "نوع القماش" },
    { form: "variant", id: "core:barcode", label: "الباركود", defaultLabel: "الباركود" },
    { form: "variant", id: "core:reorder_point", label: "حد إعادة الطلب", defaultLabel: "حد إعادة الطلب" },
    { form: "location", id: "core:parent_id", label: "الموقع الأب", defaultLabel: "الموقع الأب" },
  ],
};

/** صورة مختصرة: «w1: +accounting +shipping». */
function brief(u: Understood): string[] {
  const op = (o: Op): string => {
    switch (o.t) {
      case "feature":
        return `${o.on ? "+" : "-"}${o.id}${o.for ? `@${o.for.days ?? o.for.end}` : ""}`;
      case "features_all":
        return `${o.on ? "+" : "-"}*${o.except.length ? `!${o.except.join(",")}` : ""}`;
      case "field":
        return `${o.form}/${o.id}${o.hidden !== undefined ? (o.hidden ? ":hide" : ":show") : ""}${o.required !== undefined ? (o.required ? ":req" : ":opt") : ""}${o.label !== undefined ? `=${o.label}` : ""}`;
      case "custom":
        return `new ${o.form} «${o.label}» ${o.type}${o.required ? " req" : ""}${o.options.length ? ` [${o.options.join("|")}]` : ""}`;
      case "template":
        return `tpl ${o.id}`;
      case "copy":
        return `copy ${o.from}`;
      case "billing":
        return `${o.action}${o.for ? `@${o.for.days ?? o.for.end}` : ""}`;
      case "contact":
        return `tel ${o.phone}`;
      case "note":
        return `note «${o.text}»`;
      case "reset":
        return `reset ${o.what}`;
      default:
        return o.t;
    }
  };
  return u.groups.map((g) => `${g.refs.join("+")}: ${g.ops.map(op).join(" ")}`);
}
const say = (text: string, over: Partial<Directory> = {}) => understand(text, { ...dir, ...over });

describe("numbers and durations as spoken", () => {
  it.each([
    ["١٢", 12], ["خمسة وعشرين", 25], ["تلاتة", 3], ["ثلاثة عشر", 13], ["مية وخمسين", 150], ["اتنعش", 12], ["لتلاتة", 3],
  ])("%s → %d", (text, n) => expect(readNumber(tokenize(text), 0)?.value).toBe(n));

  it("reads two separate numbers, not one", () => {
    expect(readNumber(tokenize("واحد وتلاتة"), 0)).toEqual({ value: 1, used: 1 });
  });

  it.each([
    ["أسبوع", 7], ["أسبوعين", 14], ["لمدة 3 أيام", 3], ["تلات أسابيع", 21], ["شهر", 30], ["لشهرين", 60], ["نص شهر", 15], ["سنة", 365],
  ])("%s → %d days", (text, days) => expect(readDuration(tokenize(text), 0)?.value.days).toBe(days));

  it("reads «لآخر الشهر» as the last second of the month in Damascus", () => {
    const d = readDuration(tokenize("لآخر الشهر"), 0)!.value;
    expect(d).toMatchObject({ days: null, end: "month" });
    // 25 كانون الأول 23:30 بتوقيت غرينتش = 26 بدمشق؛ نهاية كانون الأول بدمشق = 20:59:59Z
    expect(durationEnd(d, new Date("2026-12-25T23:30:00Z")).toISOString()).toBe("2026-12-31T20:59:59.000Z");
  });
});

describe("add and remove features by customer number", () => {
  it.each<[string, string[]]>([
    ["زبون رقم 1 ضيف المحاسبة والشحن", ["w1: +accounting +shipping"]],
    ["ضيف ميزة المحاسبة لزبون رقم ١", ["w1: +accounting"]],
    ["احذف الحجوزات من الزبون 4", ["w4: -reservations"]],
    ["زبون 1 ضيف المحاسبة والشحن، واحذف الحجوزات من زبون 4", ["w1: +accounting +shipping", "w4: -reservations"]],
    ["ضيف الجرد الدوري والأطقم وبرج المراقبة للعميل التاني", ["w2: +cycle_counts +kits +control_tower"]],
    ["شيل الشحن من بيت الخشب", ["w3: -shipping"]],
    ["ضيف المحاسبة لألبسة الربيع", ["w1: +accounting"]],
    ["ضيف المحاسبة للزبون 1 و 2 و3", ["w1+w2+w3: +accounting"]],
    ["اقفل برج المراقبة عند زبون خمسة وعشرين", ["w25: -control_tower"]],
    ["لزبون 1 ضيف المحاسبة ولزبون 2 ضيف الشحن", ["w1: +accounting", "w2: +shipping"]],
    ["ضيف المحاسبة واحذف الشحن لزبون 2", ["w2: +accounting -shipping"]],
    ["ضيفله المحاسبة لزبون 3 وشيلو منه الحجر", ["w3: +accounting -quarantine"]],
    ["فعّل العمل بدون إنترنت لماهر", ["w5: +offline"]],
    ["زبون 4 خلي المحاسبة مفعلة", ["w4: +accounting"]],
    ["ضيف إعادة التعبئة ووحدات القياس لزبون 1", ["w1: +replenishment +uom"]],
    ["رجّع المحاسبة لزبون 1", ["w1: +accounting"]],
    ["شيل الشحن من 4", ["w4: -shipping"]],
    ["زبون واحد ضيف التقارير", ["w1: +analytics"]],
  ])("%s", (text, expected) => expect(brief(say(text))).toEqual(expected));

  it("uses the open customer when none is named", () => {
    expect(brief(say("ضيف المحاسبة والشحن", { current: "w2" }))).toEqual(["w2: +accounting +shipping"]);
  });

  it("asks which customer when none is named and none is open", () => {
    const u = say("ضيف المحاسبة");
    expect(u.groups).toEqual([]);
    expect(u.doubts[0]).toMatchObject({ kind: "no_customer", blocking: true });
    expect(brief(say(u.doubts[0]!.fixes[0]!.say))).toEqual(["w1: +accounting"]);
  });

  it("adds everything except what is excluded", () => {
    expect(brief(say("ضيف كل الميزات لزبون 2 ما عدا المحاسبة والشحن"))).toEqual(["w2: +*!accounting,shipping"]);
  });

  it("targets all customers only when said explicitly", () => {
    expect(brief(say("ضيف المحاسبة لكل الزبائن في منزلي"))).toEqual(["h3+h7: +accounting"]);
    expect(say("ضيف المحاسبة لكل الزبائن").groups[0]?.refs).toHaveLength(9);
  });
});

describe("timed features", () => {
  it.each<[string, string[]]>([
    ["أعطِ زبون 2 المحاسبة أسبوعين", ["w2: +accounting@14"]],
    ["ضيف المحاسبة لزبون 2 لمدة 10 أيام", ["w2: +accounting@10"]],
    ["زبون 1 فعل الشحن لآخر الشهر", ["w1: +shipping@month"]],
  ])("%s", (text, expected) => expect(brief(say(text))).toEqual(expected));
});

describe("three sites", () => {
  it("prefers the open site, and an explicit site wins", () => {
    expect(brief(say("شيل الشحن من زبون 3"))).toEqual(["w3: -shipping"]);
    expect(brief(say("شيل الشحن من زبون 3 في منزلي"))).toEqual(["h3: -shipping"]);
    expect(brief(say("زبون منزلي رقم 3 ضيف المحاسبة"))).toEqual(["h3: +accounting"]);
  });

  it("asks when a number exists in two sites and neither is open", () => {
    const u = say("ضيف الشحن لزبون 7");
    expect(u.doubts[0]).toMatchObject({ kind: "which_customer", blocking: true });
    expect(u.doubts[0]!.fixes.map((f) => f.label)).toEqual(["الأنوار (موقع منزلي)", "دكان الحي (موقع المحاسبة)"].map((x) => x.replace("موقع منزلي", "منزلي")));
    expect(brief(say(u.doubts[0]!.fixes[1]!.say))).toEqual(["a7: +shipping"]);
  });

  it("does not mistake the accounting feature for the accounting site", () => {
    expect(brief(say("ضيف المحاسبة لزبون 7 في منزلي"))).toEqual(["h7: +accounting"]);
  });
});

describe("fields", () => {
  it.each<[string, string[]]>([
    ["أخفِ الباركود عند زبون 1", ["w1: variant/core:barcode:hide"]],
    ["خبي خانة نوع القماش من زبون 1", ["w1: template/attr:fabric:hide"]],
    ["احذف خانة الباركود من زبون 1", ["w1: variant/core:barcode:hide"]],
    ["أظهر الباركود عند زبون 1", ["w1: variant/core:barcode:show"]],
    ["خلي الفئة إلزامية عند زبون 1", ["w1: template/core:category:req"]],
    ["خلي الماركة مو إلزامية لزبون 1", ["w1: template/core:brand:opt"]],
    ["خلي الفئة والماركة اختيارية لزبون 1", ["w1: template/core:category:opt template/core:brand:opt"]],
    ["زبون 1 سمّي الفئة القسم", ["w1: template/core:category=القسم"]],
    ["غيّر اسم الماركة إلى البراند العالمي عند زبون 1", ["w1: template/core:brand=البراند العالمي"]],
  ])("%s", (text, expected) => expect(brief(say(text))).toEqual(expected));

  it("creates a new field with its type, options and form", () => {
    expect(brief(say("ضيف خانة رقم الهيكل نص إلزامية لزبون 1"))).toEqual(["w1: new template «رقم الهيكل» text req"]);
    expect(brief(say("ضيف خانة جديدة اسمها تاريخ الصيانة نوعها تاريخ بنموذج النسخة لزبون 1"))).toEqual(["w1: new variant «تاريخ الصيانة» date"]);
    expect(brief(say("زبون 1 ضيف خانة الجودة خياراتها ممتاز، جيد جداً، وسط"))).toEqual(["w1: new template «الجودة» select [ممتاز|جيد جداً|وسط]"]);
  });

  it("re-shows an existing field instead of duplicating it", () => {
    expect(brief(say("ضيف خانة الباركود لزبون 1"))).toEqual(["w1: variant/core:barcode:show"]);
  });

  it("offers the field meaning when «شيل الباركود» could mean either", () => {
    const u = say("شيل الباركود من زبون 1");
    expect(brief(u)).toEqual(["w1: -labels"]);
    const alt = u.doubts.find((d) => d.kind === "or_field")!;
    expect(alt.blocking).toBe(false);
    expect(brief(say(alt.fixes[0]!.say))).toEqual(["w1: variant/core:barcode:hide"]);
  });
});

describe("billing, templates, copy, undo", () => {
  it.each<[string, string[]]>([
    ["مدّد تجربة زبون 2 أسبوع", ["w2: extend@7"]],
    ["مدد زبون 2", ["w2: extend"]],
    ["جدّد اشتراك زبون 1", ["w1: renew"]],
    ["وقف زبون 5", ["w5: suspend"]],
    ["أوقف اشتراك بيت الخشب", ["w3: suspend"]],
    ["وقف الحجوزات عند زبون 5", ["w5: -reservations"]],
    ["طبّق قالب متجر ألبسة على زبون 4", ["w4: tpl t1"]],
    ["انسخ إعدادات زبون 1 لزبون 5", ["w5: copy w1"]],
    ["خلي زبون 5 مثل زبون 1", ["w5: copy w1"]],
    ["تراجع عن آخر تغيير لزبون 2", ["w2: undo"]],
    ["الغي آخر تعديل عند زبون 2", ["w2: undo"]],
    ["رجّع زبون 1 للافتراضي", ["w1: reset all"]],
    ["رقم واتساب زبون 1 هو 0985414993", ["w1: tel 0985414993"]],
    ["واتساب زبون 3 هو 0985 414 993", ["w3: tel 0985414993"]],
    ["زبون 1 ضيف خانة رقم البيان بنموذج الاستلام", ["w1: new receiving «رقم البيان» text"]],
    ["زبون 1 ضيف خانة الفرع بالحجز", ["w1: new reservation «الفرع» text"]],
    ["رقم زبون 1 واتساب +963 985-414-993", ["w1: tel 963985414993"]],
    ["ملاحظة لزبون 2: وعدته بخصم على التجديد", ["w2: note «وعدته بخصم على التجديد»"]],
  ])("%s", (text, expected) => expect(brief(say(text))).toEqual(expected));
});

describe("questions", () => {
  it.each<[string, unknown]>([
    ["شو عند زبون 3؟", { q: "status", refs: ["w3"] }],
    ["زبون 3", { q: "status", refs: ["w3"] }],
    ["مين ما عنده المحاسبة؟", { q: "who", feature: "accounting", has: false }],
    ["مين عنده الشحن", { q: "who", feature: "shipping", has: true }],
    ["مين بتخلص تجربته هالأسبوع؟", { q: "ending", what: "trial", days: 7 }],
    ["مين بيخلص اشتراكه خلال شهر", { q: "ending", what: "subscription", days: 30 }],
    ["مين خلص اشتراكه", { q: "state", state: "expired" }],
    ["مين موقوف", { q: "state", state: "suspended" }],
    ["كم زبون عندي؟", { q: "count" }],
    ["شو آخر تغيير عند زبون 1", { q: "last", refs: ["w1"] }],
    ["شو أكثر طلبات الزبائن", { q: "requests" }],
    ["شو الفرق بين زبون 1 وزبون 2", { q: "compare", refs: ["w1", "w2"] }],
  ])("%s", (text, expected) => {
    const u = say(text);
    expect(u.kind).toBe("question");
    expect(u.question).toEqual(expected);
  });
});

describe("when it does not understand", () => {
  it("never guesses an unknown feature; it offers to record the request", () => {
    const u = say("ضيف ميزة التوصيل المنزلي لزبون 1");
    expect(u.groups).toEqual([]);
    const d = u.doubts.find((x) => x.kind === "unknown_feature")!;
    expect(d).toMatchObject({ blocking: true, request: { title: "التوصيل المنزلي", refs: ["w1"] } });
  });

  it("does the understood part and reports the rest", () => {
    const u = say("ضيف المحاسبة والتوصيل لزبون 1");
    expect(brief(u)).toEqual(["w1: +accounting"]);
    expect(u.doubts.find((x) => x.kind === "unknown_feature")).toMatchObject({ blocking: false, request: { title: "التوصيل" } });
  });

  it("tolerates a misheard word and says how it read it", () => {
    const u = say("ضيف المحاسبه والموجاات لزبون 1");
    expect(brief(u)).toEqual(["w1: +accounting +waves"]);
    expect(u.notes.join(" ")).toContain("الموجات");
  });

  it("rejects a number that does not exist", () => {
    const u = say("ضيف المحاسبة لزبون 88");
    expect(u.groups).toEqual([]);
    expect(u.doubts[0]).toMatchObject({ kind: "unknown_customer", blocking: true });
    expect(u.doubts[0]!.text).toContain("88");
  });

  it("asks which one when two customers share a name", () => {
    const twins = [...dir.customers, { ref: "w9", site: "warehouse" as const, no: 9, name: "ماهر" }];
    const u = say("ضيف المحاسبة لزبون ماهر", { customers: twins });
    expect(u.groups).toEqual([]);
    expect(u.doubts[0]!.fixes.map((f) => f.label)).toEqual(["رقم 5 — ماهر", "رقم 9 — ماهر"]);
    expect(brief(say(u.doubts[0]!.fixes[1]!.say, { customers: twins }))).toEqual(["w9: +accounting"]);
  });

  it("«تطبيق» is a noun unless a template follows", () => {
    const u = say("زبون 1 ضيف ميزة تطبيق التوصيل");
    expect(u.doubts).toHaveLength(1);
    expect(u.doubts[0]).toMatchObject({ kind: "unknown_feature", request: { title: "تطبيق التوصيل", refs: ["w1"] } });
    expect(brief(say("تطبيق قالب متجر ألبسة على زبون 1"))).toEqual(["w1: tpl t1"]);
  });

  it("explains itself for noise", () => {
    expect(say("صباح الخير").doubts[0]).toMatchObject({ kind: "unclear", blocking: true });
    expect(say("").kind).toBe("unclear");
  });
});

it("finds the mentioned customers before the full reading", () => {
  expect(mentionedCustomers("ضيف المحاسبة لزبون 1 وشيل الشحن من بيت الخشب", dir)).toEqual(["w1", "w3"]);
  expect(mentionedCustomers("ضيف المحاسبة", { ...dir, current: "w2" })).toEqual(["w2"]);
});

// الأزرار الجاهزة ترسل جملاً: كل جملة يعرضها النظام يجب أن يفهمها النظام نفسه
describe("every ready-made sentence is understood", () => {
  const at = (text: string) => understand(text, { ...dir, current: "w2" });

  it.each(FEATURES.map((f) => [f.label, f.id] as const))("dial tick «%s»", (label, id) => {
    expect(brief(at(`ضيف ميزة ${label}`))).toEqual([`w2: +${id}`]);
    expect(brief(at(`اقفل ميزة ${label}`))).toEqual([`w2: -${id}`]);
  });

  it("customer tips, in every state", () => {
    for (const status of ["active", "trial", "trial_ended", "suspended", "expired"] as const) {
      for (const tip of customerTips({ status, changed: true, noAccounting: true, hasPhone: true })) {
        const u = at(tip.replace("…", " رقم الشاسيه للأصناف"));
        expect([tip, u.kind, u.doubts.filter((d) => d.blocking).map((d) => d.text)]).toEqual([tip, tip.endsWith("؟") ? "question" : "change", []]);
        expect(u.question && "refs" in u.question ? u.question.refs : (u.groups[0]?.refs ?? [])).toEqual(["w2"]);
      }
    }
    expect(brief(at("رقمه واتساب 0985 414 993"))).toEqual(["w2: tel 0985414993"]);
  });

  it("subscription and template buttons", () => {
    expect(["جدّد اشتراكه", "فعّل اشتراكه", "مدّد تجربته أسبوع", "انهِ تجربته", "وقّف اشتراكه", "طبّق قالب متجر ألبسة"].map((t) => brief(at(t))[0])).toEqual(["w2: renew", "w2: renew", "w2: extend@7", "w2: end_trial", "w2: suspend", "w2: tpl t1"]);
  });

  it("room tips", () => {
    for (const tip of ROOM_TIPS) {
      const u = understand(tip.replace("…", " الشحن"), dir);
      expect([tip, u.kind]).toEqual([tip, tip.endsWith("…") ? "change" : "question"]);
    }
  });

  it("the site words used in ready-made commands pick the right site", () => {
    expect(brief(say(`جدّد اشتراك زبون 7 في ${SITE_WORDS.homeware[0]}`))).toEqual(["h7: renew"]);
    expect(brief(say(`جدّد اشتراك زبون 7 في ${SITE_WORDS.accounting[0]}`))).toEqual(["a7: renew"]);
    expect(brief(understand(`مدّد تجربة زبون 3 في ${SITE_WORDS.warehouse[0]} أسبوع`, { ...dir, site: "homeware" }))).toEqual(["w3: extend@7"]);
  });
});

describe("times in the room", () => {
  const now = new Date("2026-12-25T09:00:00Z"); // 12:00 دمشق
  it("speaks like a person", () => {
    expect(["2026-12-25T08:59:30Z", "2026-12-25T08:40:00Z", "2026-12-25T05:00:00Z", "2026-12-24T20:30:00Z", "2026-12-22T09:00:00Z", "2026-12-04T09:00:00Z", "2026-09-20T09:00:00Z"].map((t) => ago(t, now))).toEqual(["الآن", "20 د", "4 س", "أمس", "3 أيام", "3 أسابيع", "3 أشهر"]);
  });
  it("cuts the day at midnight in Damascus, not in London", () => {
    expect(dayLabel("2026-12-24T21:30:00Z", now)).toBe("اليوم");
    expect(clock("2026-12-24T21:30:00Z")).toBe("00:30");
    expect(dayLabel("2026-12-24T20:30:00Z", now)).toBe("أمس");
    expect(dayLabel("2026-12-18T10:00:00Z", now)).toBe("18 كانون الأول");
  });
});
