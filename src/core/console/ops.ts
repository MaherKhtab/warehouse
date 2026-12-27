// تطبيق أوامر مفهومة على لقطة إعدادات زبون واحد، بلا قاعدة بيانات: اللقطة بعد التغيير، وما هو كذلك أصلاً،
// وما مُنع مع سببه. ومعها صياغة النصوص: عنوان البطاقة، ما يُنطق، ورسالة واتساب للزبون.
import {
  FORM_FEATURES, FORM_IDS, FORM_LABELS, LABEL_MAX, PROTECTION_LABELS, normalizeFieldSettings, resolveForm, validateCustomFieldInput, type FieldSetting, type FormId, type ResolvedField,
} from "../customization";
import {
  canonicalSnapshot, customizationOf, dayMonth, featureOn, siteFeatures, withoutTimers,
  type CustomizationSnapshot, type FeatureTimer, type SnapshotChange, type SnapshotCustomField,
} from "../customization-snapshot";
import { editionHasFeature, type EditionDef } from "../editions";
import { FEATURES, OPT_IN_FEATURES, featureLabel, type FeatureId } from "../features";
import type { SectorPreset } from "../presets/types";
import { durationEnd } from "./text";
import type { Op } from "./understand";
import { normalizeArabic } from "../../lib/voice/interpret";

/** أوامر تغيّر إعدادات الزبون (غيرها: تراجع، اشتراك، تواصل، ملاحظة — تنفذها الخدمة). */
export type SettingOp = Extract<Op, { t: "feature" | "features_all" | "field" | "custom" | "template" | "copy" | "reset" }>;
export function isSettingOp(op: Op): op is SettingOp {
  return ["feature", "features_all", "field", "custom", "template", "copy", "reset"].includes(op.t);
}

export interface ApplyContext {
  readonly presets: readonly SectorPreset[];
  readonly edition: EditionDef;
  readonly now: Date;
  readonly template?: (id: string) => CustomizationSnapshot | null;
  readonly source?: (ref: string) => CustomizationSnapshot | null;
}

export interface Applied {
  readonly after: CustomizationSnapshot;
  readonly already: readonly string[];
  readonly refused: readonly string[];
  /** ما في القالب وليس في قسم الزبون: يُقال قبل الموافقة. */
  readonly absent: readonly string[];
}

// ── مفتاح خانة جديدة من اسمها العربي ──

const LETTERS: Readonly<Record<string, string>> = {
  ا: "a", ب: "b", ت: "t", ث: "th", ج: "j", ح: "h", خ: "kh", د: "d", ذ: "dh", ر: "r", ز: "z", س: "s", ش: "sh", ص: "s", ض: "d", ط: "t", ظ: "z",
  ع: "a", غ: "gh", ف: "f", ق: "q", ك: "k", ل: "l", م: "m", ن: "n", ه: "h", و: "w", ي: "y", ء: "",
};

/** «رقم الهيكل» ← rqm_hykl. ثابت بعد الإنشاء ولا يراه العميل. */
export function keyFromLabel(label: string, taken: (key: string) => boolean): string {
  const base =
    normalizeArabic(label)
      .split(/\s+/)
      .map((w) => (w.startsWith("ال") && w.length > 4 ? w.slice(2) : w))
      .map((w) => [...w].map((ch) => LETTERS[ch] ?? (/[a-z0-9]/.test(ch) ? ch : "")).join(""))
      .filter(Boolean)
      .join("_")
      .replace(/^[^a-z]+/, "")
      .slice(0, 34) || "field";
  const root = base.length < 2 ? `${base}_x` : base;
  if (!taken(root)) return root;
  for (let i = 2; ; i++) if (!taken(`${root}_${i}`)) return `${root}_${i}`;
}

// ── التطبيق ──

function setTimer(timers: Partial<Record<FeatureId, FeatureTimer>>, id: FeatureId, timer: FeatureTimer | null) {
  if (timer) timers[id] = timer;
  else delete timers[id];
}

export function applyOps(before: CustomizationSnapshot, ops: readonly SettingOp[], ctx: ApplyContext): Applied {
  let s = canonicalSnapshot(before);
  const already: string[] = [];
  const refused: string[] = [];
  const absent: string[] = [];

  const feature = (id: FeatureId, on: boolean, until: Date | null, quiet = false) => {
    const name = `«${featureLabel(id)}»`;
    if (!editionHasFeature(ctx.edition, id)) {
      if (!quiet) refused.push(`ميزة ${name} ليست ضمن «${ctx.edition.name}»`);
      return;
    }
    const isOn = featureOn(s, id, ctx.edition);
    const timer = s.timers?.[id];
    const timers: Partial<Record<FeatureId, FeatureTimer>> = { ...s.timers };
    const features = { ...s.features };
    if (on && isOn) {
      if (until && !timer) {
        if (!quiet) already.push(`${name} مفعّلة عنده أصلاً بلا موعد انتهاء`);
        return;
      }
      if (!until && !timer) {
        if (!quiet) already.push(`${name} مفعّلة عنده أصلاً`);
        return;
      }
      // كانت مؤقتة: موعد جديد، أو دائمة
      setTimer(timers, id, until && timer ? { at: until.toISOString(), then: timer.then } : null);
      features[id] = true;
    } else if (!on && !isOn) {
      if (!quiet) already.push(`${name} مقفلة عنده أصلاً`);
      return;
    } else {
      setTimer(timers, id, on && until ? { at: until.toISOString(), then: s.features[id] ?? null } : null);
      features[id] = on;
    }
    s = canonicalSnapshot({ ...s, features, timers });
  };

  const field = (form: FormId, id: string, patch: { hidden?: boolean; required?: boolean; label?: string | null }) => {
    const current = resolveForm(form, ctx.presets, customizationOf(s)).find((f) => f.id === id);
    if (id.startsWith("cf:")) {
      const key = id.slice(3);
      const cf = s.customFields.find((x) => x.form === form && x.key === key);
      if (!cf) {
        refused.push("الخانة غير موجودة عند هذا الزبون");
        return;
      }
      const next: SnapshotCustomField = {
        ...cf,
        active: patch.hidden === undefined ? cf.active : !patch.hidden,
        required: patch.required === undefined ? cf.required : patch.required && cf.type !== "boolean",
        label: patch.label ?? cf.label,
      };
      if (JSON.stringify(next) === JSON.stringify(cf)) already.push(`خانة «${cf.label}» كذلك أصلاً`);
      else s = canonicalSnapshot({ ...s, customFields: s.customFields.map((x) => (x === cf ? next : x)) });
      return;
    }
    if (!current) {
      refused.push("هذه الخانة ليست في نماذج هذا الزبون");
      return;
    }
    const why = refusal(current, patch);
    if (why) {
      refused.push(`خانة «${current.label}»: ${why}`);
      return;
    }
    const same =
      (patch.hidden === undefined || patch.hidden === current.hidden) &&
      (patch.required === undefined || patch.required === current.required) &&
      (patch.label === undefined || (patch.label ?? current.defaultLabel) === current.label);
    if (same) {
      already.push(`خانة «${current.label}» كذلك أصلاً`);
      return;
    }
    const old = s.settings.find((x) => x.form === form && x.fieldKey === id);
    // خانة مخفية لا تكون إلزامية: جعلها إلزامية يظهرها، وإخفاؤها يسقط الإلزام
    const hidden = patch.required === true ? false : (patch.hidden ?? old?.hidden ?? false);
    const next: FieldSetting = {
      form,
      fieldKey: id,
      hidden,
      required: hidden ? null : (patch.required ?? old?.required ?? null),
      label: patch.label === undefined ? (old?.label ?? null) : patch.label,
      sortOrder: old?.sortOrder ?? null,
    };
    const normalized = normalizeFieldSettings(form, ctx.presets, [next]);
    if (!normalized.ok) {
      refused.push(...normalized.errors);
      return;
    }
    s = canonicalSnapshot({ ...s, settings: [...s.settings.filter((x) => x !== old), ...normalized.rows] });
  };

  const custom = (op: Extract<SettingOp, { t: "custom" }>) => {
    const twin = s.customFields.find((x) => x.form === op.form && normalizeArabic(x.label) === normalizeArabic(op.label));
    if (twin) {
      if (twin.active) already.push(`خانة «${twin.label}» موجودة عنده أصلاً`);
      else s = canonicalSnapshot({ ...s, customFields: s.customFields.map((x) => (x === twin ? { ...x, active: true } : x)) });
      return;
    }
    const known = resolveForm(op.form, ctx.presets, customizationOf(s));
    if (known.some((f) => normalizeArabic(f.label) === normalizeArabic(op.label))) {
      already.push(`خانة «${op.label}» موجودة عنده أصلاً`);
      return;
    }
    const keys = s.customFields.map((x) => ({ form: x.form, key: x.key }));
    const key = keyFromLabel(op.label, (k) => keys.some((x) => x.form === op.form && x.key === k) || known.some((f) => f.key === k));
    const r = validateCustomFieldInput(
      { form: op.form, key, label: op.label.slice(0, LABEL_MAX), type: op.type, required: op.required, options: op.options.join("\n") },
      keys,
      ctx.presets,
    );
    if (!r.ok) {
      refused.push(...r.errors);
      return;
    }
    s = canonicalSnapshot({ ...s, customFields: [...s.customFields, { ...r.value, active: true }] });
  };

  /** لقطة قالب أو زبون آخر: خاناتها المخصصة تُضاف، وما عند الزبون وليس فيها يُؤرشف (قيمه محفوظة). */
  const replaceWith = (other: CustomizationSnapshot | null, missing: string) => {
    if (!other) {
      refused.push(missing);
      return;
    }
    const plain = withoutTimers(other);
    const has = new Set(plain.customFields.map((f) => `${f.form}/${f.key}`));
    const archived = s.customFields.filter((f) => !has.has(`${f.form}/${f.key}`)).map((f) => ({ ...f, active: false }));
    s = canonicalSnapshot({ settings: plain.settings, customFields: [...plain.customFields, ...archived], features: plain.features });
  };

  for (const op of ops) {
    switch (op.t) {
      case "feature":
        feature(op.id, op.on, op.on && op.for ? durationEnd(op.for, ctx.now) : null);
        break;
      case "features_all":
        for (const id of siteFeatures(ctx.edition)) if (!op.except.includes(id)) feature(id, op.on, null, true);
        break;
      case "field":
        field(op.form, op.id, { hidden: op.hidden, required: op.required, label: op.label });
        break;
      case "custom":
        custom(op);
        break;
      case "template":
        {
          // وحدة مدفوعة فُتحت له (المحاسبة) لا يقفلها قالب لا يذكرها
          const found = ctx.template?.(op.id) ?? null;
          const t = found && inEditionForms(found, ctx.edition, absent);
          const paid = Object.fromEntries([...OPT_IN_FEATURES].filter((id) => s.features[id] === true && t?.features[id] === undefined).map((id) => [id, true]));
          const timers = Object.fromEntries(Object.entries(s.timers ?? {}).filter(([id]) => id in paid));
          replaceWith(t, `القالب «${op.name}» لم يعد موجوداً`);
          if (t) s = canonicalSnapshot({ ...s, features: { ...s.features, ...paid }, timers });
        }
        break;
      case "copy":
        replaceWith(ctx.source?.(op.from) ?? null, "الزبون المصدر غير موجود");
        break;
      case "reset":
        s = canonicalSnapshot({
          settings: op.what === "features" ? s.settings : [],
          customFields: op.what === "all" ? s.customFields.map((f) => ({ ...f, active: false })) : s.customFields,
          features: op.what === "fields" ? s.features : {},
          ...(op.what === "fields" ? { timers: s.timers } : {}),
        });
        break;
    }
  }
  return { after: s, already, refused, absent };
}

/** قسم لا يملك نموذجاً (المحاسبة بلا حجوزات ولا استلام): خاناته في القالب لا تُكتب، فالبطاقة لا تعد بما لن يظهر. */
function inEditionForms(t: CustomizationSnapshot, edition: EditionDef, absent: string[]): CustomizationSnapshot {
  const has = (form: FormId) => FORM_FEATURES[form] === undefined || editionHasFeature(edition, FORM_FEATURES[form]);
  const used = new Set([...t.settings, ...t.customFields].map((x) => x.form));
  for (const f of FORM_IDS) if (used.has(f) && !has(f)) absent.push(`«${FORM_LABELS[f]}» ليس في قسم ${edition.name}، فلا تُضاف خاناته.`);
  return { ...t, settings: t.settings.filter((x) => has(x.form)), customFields: t.customFields.filter((x) => has(x.form)) };
}

function refusal(f: ResolvedField, patch: { hidden?: boolean; required?: boolean }): string | null {
  if (patch.hidden && !f.canHide) return f.protection ? PROTECTION_LABELS[f.protection] : "لا تُخفى";
  if (patch.required !== undefined && patch.required !== f.required && !f.canToggleRequired) return f.protection ? PROTECTION_LABELS[f.protection] : "إلزامها ثابت";
  return null;
}

// ── الصياغة ──

/** عدد مع معدوده: 1 ميزة واحدة، 2 ميزتين، 3–10 ميزات، 11+ ميزة. */
export function counted(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  const tail = n % 100;
  return `${n} ${tail >= 3 && tail <= 10 ? few : many}`;
}
export const featuresCount = (n: number) => counted(n, "ميزة واحدة", "ميزتين", "ميزات", "ميزة");
export const changesCount = (n: number) => counted(n, "تغييراً واحداً", "تغييرين", "تغييرات", "تغييراً");
export const daysCount = (n: number) => counted(n, "يوم واحد", "يومان", "أيام", "يوماً");
/** بعد حرف جر أو ظرف: «بعد يومين»، «خلال 7 أيام». */
export const daysAfter = (n: number) => counted(n, "يوم واحد", "يومين", "أيام", "يوماً");

const list = (items: readonly string[]) => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join("، ")} و${items[items.length - 1]}`);

export interface ChangeSplit {
  readonly added: readonly FeatureId[];
  readonly removed: readonly FeatureId[];
  readonly retimed: readonly FeatureId[];
  readonly rest: readonly SnapshotChange[];
}

export function splitChanges(changes: readonly SnapshotChange[], after: CustomizationSnapshot, edition: EditionDef): ChangeSplit {
  const added: FeatureId[] = [];
  const removed: FeatureId[] = [];
  const retimed: FeatureId[] = [];
  const rest: SnapshotChange[] = [];
  for (const c of changes) {
    if (c.scope !== "feature") {
      rest.push(c);
      continue;
    }
    const [, id, part] = c.id.split(":") as [string, FeatureId, string | undefined];
    if (part === "until") retimed.push(id);
    else (featureOn(after, id, edition) ? added : removed).push(id);
  }
  return { added, removed, retimed, rest };
}

/** عنوان بطاقة الموافقة: «سأضيف ميزتين لألبسة الربيع». */
export function planTitle(split: ChangeSplit, customer: string): string {
  const { added, removed, retimed, rest } = split;
  const name = (id: FeatureId) => `«${featureLabel(id)}»`;
  const parts: string[] = [];
  if (added.length) parts.push(added.length === 1 ? `سأضيف ${name(added[0]!)}` : `سأضيف ${featuresCount(added.length)}`);
  if (removed.length) parts.push(removed.length === 1 ? `سأقفل ${name(removed[0]!)}` : `سأقفل ${featuresCount(removed.length)}`);
  if (retimed.length) parts.push(`سأغيّر موعد ${retimed.length === 1 ? name(retimed[0]!) : featuresCount(retimed.length)}`);
  if (rest.length) parts.push(parts.length ? `سأجري ${changesCount(rest.length)} في الخانات` : rest.length === 1 ? "سأعدّل الخانات" : `سأجري ${changesCount(rest.length)} في الخانات`);
  const joined = parts.length > 1 ? `${parts[0]} ${parts.slice(1).map((p) => `و${p.replace(/^سأ/, "أ")}`).join(" ")}` : (parts[0] ?? "لا شيء يتغيّر");
  return `${joined} عند ${customer}`;
}

/** ما يُنطق قبل الموافقة: قصير، بلا رموز. */
export function planSpeech(split: ChangeSplit, no: number, customer: string): string {
  const { added, removed, retimed, rest } = split;
  const names = (ids: readonly FeatureId[]) => (ids.length <= 3 ? list(ids.map(featureLabel)) : featuresCount(ids.length));
  const parts = [
    ...(added.length ? [`أضيف ${names(added)}`] : []),
    ...(removed.length ? [`أقفل ${names(removed)}`] : []),
    ...(retimed.length ? [`أغيّر موعد ${names(retimed)}`] : []),
    ...rest.slice(0, 2).map((c) => c.text.replace(/[«»]/g, "")),
    ...(rest.length > 2 ? [`و${changesCount(rest.length - 2)} أخرى`] : []),
  ];
  return `زبون ${no}، ${customer}. ${parts.join("، ")}. أنفّذ؟`;
}

/** جملة النتيجة: «تم. عند ألبسة الربيع الآن المحاسبة والشحن.» */
export function doneText(split: ChangeSplit, customer: string): string {
  const { added, removed, retimed, rest } = split;
  const names = (ids: readonly FeatureId[]) => (ids.length <= 4 ? list(ids.map((i) => `«${featureLabel(i)}»`)) : featuresCount(ids.length));
  const parts = [
    ...(added.length ? [`فُعّلت ${names(added)}`] : []),
    ...(removed.length ? [`أُقفلت ${names(removed)}`] : []),
    ...(retimed.length ? [`تغيّر موعد ${names(retimed)}`] : []),
    ...(rest.length === 1 ? [rest[0]!.text] : rest.length > 1 ? [`${changesCount(rest.length)} في الخانات`] : []),
  ];
  return `تم عند ${customer}: ${parts.join("، ")}.`;
}

/** رسالة واتساب للزبون عمّا تغيّر في متجره. لا تذكر ما أُقفل بصيغة تجارية؛ تذكره كما هو. */
export function whatsappText(split: ChangeSplit, after: CustomizationSnapshot, customer: string): string {
  const lines: string[] = [];
  for (const id of split.added) {
    const until = after.timers?.[id]?.at;
    const about = FEATURES.find((f) => f.id === id)?.description;
    lines.push(`• فُعّلت ميزة «${featureLabel(id)}»${until ? ` حتى ${dayMonth(until)}` : ""}${about ? `: ${about}` : ""}`);
  }
  for (const id of split.retimed) {
    const until = after.timers?.[id]?.at;
    lines.push(until ? `• ميزة «${featureLabel(id)}» متاحة لك حتى ${dayMonth(until)}` : `• ميزة «${featureLabel(id)}» صارت دائمة عندك`);
  }
  for (const id of split.removed) lines.push(`• أُوقفت ميزة «${featureLabel(id)}»`);
  if (split.rest.length) lines.push(split.rest.length === 1 ? `• ${split.rest[0]!.text}` : "• حُدّثت خانات النماذج لتناسب عملك");
  return [`مرحباً، حدّثنا نظامك «${customer}»:`, "", ...lines, "", "حدّث الصفحة لترى التغيير. لأي سؤال نحن حاضرون.", "— فريق كايروس"].join("\n");
}
