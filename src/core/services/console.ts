// غرفة التحكم: يفهم أمر مالك المنصة، يعاين أثره على كل زبون، ينفّذه بعد الموافقة، ويجيب عن أسئلته.
// يعمل على المواقع الثلاثة معاً: لكل موقع قاعدته واتصال مالك جداوله، ولا تعبر بيانات زبون من موقع إلى آخر.
//
// قاعدتان لا استثناء لهما:
//   1) لا شيء يُنفَّذ من الجملة مباشرة. previewCommand يعيد خطة وبصمة، وrunCommand يعيد حساب الخطة من الصفر
//      ويرفض إن تغيّرت بصمتها (تغيّر الزبون منذ المعاينة) — فلا يُنفَّذ إلا ما رآه المالك.
//   2) كل زبون في معاملته الخاصة، وكل تغيير في الإعدادات مراجعة قابلة للتراجع عنها (kind = command).
import { normalizePhone, whatsappLink } from "../accounting/whatsapp";
import { FORM_IDS, resolveForm, type FormId } from "../customization";
import {
  customizationOf, dayMonth, diffSnapshots, featureOn, parseSnapshot, sameSnapshot, siteFeatures,
  type CustomizationSnapshot, type SnapshotChange,
} from "../customization-snapshot";
import { DomainError } from "../db/errors";
import { assertUuid } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import type { EditionDef, EditionId } from "../editions";
import { isEditionId } from "../editions";
import { FEATURES, featureLabel, type FeatureId } from "../features";
import { LICENSE_DAYS, isSubscriptionStatus, type SubscriptionStatus } from "../license/certificate";
import type { SectorPreset } from "../presets/types";
import { GALLERY, GALLERY_PREFIX } from "../template-gallery";
import { applyOps, counted, daysAfter, daysCount, doneText, featuresCount, isSettingOp, planSpeech, planTitle, splitChanges, whatsappText, type ChangeSplit } from "../console/ops";
import { SITE_WORDS } from "../console/lexicon";
import { durationEnd, tokenize } from "../console/text";
import { mentionedCustomers, understand, type Directory, type Doubt, type FieldEntry, type Op, type Question, type Understood } from "../console/understand";
import { normalizeArabic } from "../../lib/voice/interpret";
import {
  REVISION_KIND_LABELS, adminEdit, applySnapshot, insertRevision, readSnapshot, tenantPresets,
  type AdminActor, type RevisionKind,
} from "./customization";
import { analyzeImpact } from "./customization-impact";
import { effectiveStatus, extendLicenseTx, subscriptionActionTx } from "./license";
import { adminGetTrialSettings, setTrialEndTx, trialActionTx, type TrialSettings } from "./trial";

const DAY = 86_400_000;

// ── المواقع والمراجع ──

export interface ConsoleSite {
  readonly id: EditionId;
  readonly edition: EditionDef;
  readonly admin: Database;
  /** الأقسام الثلاثة على قاعدة واحدة (scripts/sections.mjs): هذا الموقع يخص متاجر قسمه منها فقط. */
  readonly shared?: boolean;
}

/** متاجر قسم واحد من قاعدة مشتركة ($1). القاعدة نفسها في storeSection: ما كُتب للمتجر، وإلا بحسب قطاعه. */
const IN_SECTION = `($1::text IS NULL OR $1 = CASE WHEN t.settings->>'section' IN ('warehouse', 'homeware', 'accounting') THEN t.settings->>'section'
                                                   WHEN t.primary_sector = 'homeware' THEN 'homeware' ELSE 'warehouse' END)`;
const sectionOf = (site: ConsoleSite): string | null => (site.shared ? site.id : null);

/** موقع واحد لكل قاعدة بيانات: ما ليس لمتجر بعينه (القوالب، الحسابات، إعدادات التجربة) يُقرأ مرة. */
export function perDatabase(sites: readonly ConsoleSite[]): ConsoleSite[] {
  return sites.filter((s, i) => sites.findIndex((x) => x.admin === s.admin) === i);
}

/** مرجع زبون فريد عبر المواقع: «warehouse:<uuid>». */
export const refOf = (site: EditionId, tenantId: string): string => `${site}:${tenantId}`;

export function parseRef(ref: string): { site: EditionId; tenantId: string } {
  const [site, tenantId = ""] = ref.split(":");
  if (!isEditionId(site)) throw new DomainError("NOT_FOUND", "الموقع غير معروف");
  assertUuid(tenantId, "tenantId");
  return { site, tenantId };
}

function siteOf(sites: readonly ConsoleSite[], ref: string): { site: ConsoleSite; tenantId: string } {
  const { site, tenantId } = parseRef(ref);
  const s = sites.find((x) => x.id === site);
  if (!s) throw new DomainError("NOT_FOUND", "هذا الموقع غير موصول بغرفة التحكم");
  return { site: s, tenantId };
}

// ── بطاقات الزبائن ──

export type CustomerStatus = "active" | "trial" | "trial_ended" | "suspended" | "expired";

export interface CustomerCard {
  ref: string;
  site: EditionId;
  siteName: string;
  tenantId: string;
  no: number;
  name: string;
  slug: string;
  sectors: string[];
  status: CustomerStatus;
  statusText: string;
  tone: "ok" | "warn" | "bad";
  /** موعد انتهاء التجربة أو الاشتراك. */
  endsAt: string | null;
  daysLeft: number | null;
  features: Partial<Record<FeatureId, boolean>>;
  featuresOn: number;
  featuresTotal: number;
  settings: number;
  customFields: number;
  draft: boolean;
  last: { text: string; at: string } | null;
  activeAt: string | null;
  createdAt: string;
  owner: { name: string | null; email: string | null };
  whatsapp: string | null;
  openRequests: number;
  usage: { members: number; variants: number; movements: number };
}

interface CardRow {
  id: string; customer_no: number; name: string; slug: string; sectors: string[]; plan: string;
  trial_ends_at: Date | string | null; subscription_status: string; license_expires_at: Date | string; created_at: Date | string;
  features: Partial<Record<FeatureId, boolean>> | null; settings: number; custom_fields: number; draft: boolean;
  rev_summary: string | null; rev_command: string | null; rev_at: Date | string | null; log_summary: string | null; log_at: Date | string | null;
  active_at: Date | string | null; owner_name: string | null; owner_email: string | null; whatsapp: string | null; open_requests: number;
  members: number; variants: number; movements: number;
}

const iso = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();

export function customerStatus(
  r: { plan: string; trialEndsAt: Date | null; subscription: SubscriptionStatus; licenseExpiresAt: Date },
  trial: TrialSettings,
  now: Date,
): Pick<CustomerCard, "status" | "statusText" | "tone" | "endsAt" | "daysLeft"> {
  const effective = effectiveStatus(r.subscription, r.licenseExpiresAt, now.getTime());
  const left = (end: Date) => Math.max(0, Math.ceil((end.getTime() - now.getTime()) / DAY));
  if (effective === "suspended") return { status: "suspended", statusText: "موقوف", tone: "bad", endsAt: null, daysLeft: null };
  if (effective === "expired") return { status: "expired", statusText: `انتهى اشتراكه ${dayMonth(r.licenseExpiresAt)}`, tone: "bad", endsAt: iso(r.licenseExpiresAt), daysLeft: 0 };
  if (r.plan === "trial" && r.trialEndsAt) {
    const n = left(r.trialEndsAt);
    if (n === 0 && trial.enforced) return { status: "trial_ended", statusText: "انتهت تجربته", tone: "bad", endsAt: iso(r.trialEndsAt), daysLeft: 0 };
    return { status: "trial", statusText: `تجربة · ${daysCount(n)}`, tone: "warn", endsAt: iso(r.trialEndsAt), daysLeft: n };
  }
  const n = left(r.licenseExpiresAt);
  return { status: "active", statusText: `مشترك حتى ${dayMonth(r.licenseExpiresAt)}`, tone: n <= 5 ? "warn" : "ok", endsAt: iso(r.licenseExpiresAt), daysLeft: n };
}

/** زبائن موقع واحد، بأرقامهم الثابتة. */
export async function listSiteCustomers(site: ConsoleSite, now = new Date()): Promise<CustomerCard[]> {
  const trial = await adminGetTrialSettings(site.admin);
  const total = siteFeatures(site.edition);
  return site.admin.transaction(async (tx) => {
    const { rows } = await tx.query<CardRow>(
      `SELECT t.id, t.customer_no, t.name, t.slug, t.sectors, t.plan, t.trial_ends_at, t.subscription_status, t.license_expires_at, t.created_at,
              (SELECT jsonb_object_agg(x.feature, x.enabled) FROM tenant_features_now x WHERE x.tenant_id = t.id) AS features,
              (SELECT count(*)::int FROM tenant_field_settings s WHERE s.tenant_id = t.id) AS settings,
              (SELECT count(*)::int FROM tenant_custom_fields f WHERE f.tenant_id = t.id AND f.active) AS custom_fields,
              EXISTS (SELECT 1 FROM tenant_customization_drafts d WHERE d.tenant_id = t.id) AS draft,
              r.summary AS rev_summary, r.command AS rev_command, r.created_at AS rev_at, l.summary AS log_summary, l.created_at AS log_at,
              (SELECT max(m.recorded_at) FROM stock_movements m WHERE m.tenant_id = t.id) AS active_at,
              o.name AS owner_name, o.email AS owner_email, c.whatsapp,
              (SELECT count(*)::int FROM customer_requests q WHERE q.tenant_id = t.id AND q.status IN ('open', 'planned')) AS open_requests,
              (SELECT count(*)::int FROM memberships m WHERE m.tenant_id = t.id) AS members,
              (SELECT count(*)::int FROM product_variants v WHERE v.tenant_id = t.id) AS variants,
              (SELECT count(*)::int FROM stock_movements m WHERE m.tenant_id = t.id) AS movements
         FROM tenants t
         LEFT JOIN LATERAL (SELECT summary, command, created_at FROM tenant_customization_revisions x WHERE x.tenant_id = t.id ORDER BY seq DESC LIMIT 1) r ON true
         LEFT JOIN LATERAL (SELECT summary, created_at FROM customer_log x WHERE x.tenant_id = t.id ORDER BY created_at DESC LIMIT 1) l ON true
         LEFT JOIN LATERAL (SELECT u.name, u.email FROM memberships m JOIN auth."user" u ON u.id = m.user_id
                             WHERE m.tenant_id = t.id AND m.role = 'owner' ORDER BY m.created_at LIMIT 1) o ON true
         LEFT JOIN customer_contacts c ON c.tenant_id = t.id
        WHERE ${IN_SECTION}
        ORDER BY t.customer_no`,
      [sectionOf(site)],
    );
    return rows.map((r): CustomerCard => {
      const features = r.features ?? {};
      const revLast = r.rev_at && (!r.log_at || new Date(r.rev_at) >= new Date(r.log_at));
      return {
        ref: refOf(site.id, r.id),
        site: site.id,
        siteName: site.edition.name,
        tenantId: r.id,
        no: Number(r.customer_no),
        name: r.name,
        slug: r.slug,
        sectors: r.sectors,
        ...customerStatus(
          {
            plan: r.plan,
            trialEndsAt: r.trial_ends_at ? new Date(r.trial_ends_at) : null,
            subscription: isSubscriptionStatus(r.subscription_status) ? r.subscription_status : "suspended",
            licenseExpiresAt: new Date(r.license_expires_at),
          },
          trial,
          now,
        ),
        features,
        featuresOn: total.filter((f) => featureOn({ features }, f, site.edition)).length,
        featuresTotal: total.length,
        settings: Number(r.settings),
        customFields: Number(r.custom_fields),
        draft: r.draft,
        last: revLast ? { text: r.rev_command ?? (r.rev_summary as string), at: iso(r.rev_at as Date) } : r.log_at ? { text: r.log_summary as string, at: iso(r.log_at) } : null,
        activeAt: r.active_at ? iso(r.active_at) : null,
        createdAt: iso(r.created_at),
        owner: { name: r.owner_name, email: r.owner_email },
        whatsapp: r.whatsapp,
        openRequests: Number(r.open_requests),
        usage: { members: Number(r.members), variants: Number(r.variants), movements: Number(r.movements) },
      };
    });
  });
}

export interface SiteState {
  id: EditionId;
  name: string;
  /** سبب تعذر قراءة الموقع (قاعدة نائمة، أو لم تُرحَّل بعد)؛ بقية المواقع تعمل. */
  error: string | null;
}

/** كل زبائن كل المواقع. موقع متعطل لا يوقف غيره. */
export async function listCustomers(sites: readonly ConsoleSite[], now = new Date()): Promise<{ customers: CustomerCard[]; sites: SiteState[] }> {
  const results = await Promise.all(
    sites.map(async (s) => {
      try {
        return { site: s, cards: await listSiteCustomers(s, now), error: null };
      } catch (e) {
        const text = e instanceof Error ? e.message : String(e);
        return { site: s, cards: [] as CustomerCard[], error: /does not exist|undefined (?:table|column)/i.test(text) ? "لم يُحدَّث هذا الموقع بعد" : "تعذر الاتصال بقاعدته الآن" };
      }
    }),
  );
  return {
    customers: results.flatMap((r) => r.cards),
    sites: results.map((r) => ({ id: r.site.id, name: r.site.edition.name, error: r.error })),
  };
}

// ── الحالة الحالية لزبون ──

interface Base {
  card: CustomerCard;
  site: ConsoleSite;
  presets: SectorPreset[];
  live: CustomizationSnapshot;
  draft: CustomizationSnapshot | null;
}

async function loadBase(tx: SqlClient, site: ConsoleSite, card: CustomerCard): Promise<Base> {
  const live = await readSnapshot(tx, card.tenantId);
  const { rows } = await tx.query<{ snapshot: unknown }>("SELECT snapshot FROM tenant_customization_drafts WHERE tenant_id = $1", [card.tenantId]);
  return { card, site, presets: tenantPresets(card.sectors), live, draft: rows[0] ? parseSnapshot(rows[0].snapshot) : null };
}

/** خانات زبون بتسمياته الخاصة، ومنها المخفية والمؤرشفة (حتى تعود بالكلام). */
function fieldEntries(base: Base): FieldEntry[] {
  const s = base.draft ?? base.live;
  const shown = FORM_IDS.flatMap((form: FormId) =>
    resolveForm(form, base.presets, customizationOf(s)).map((f) => ({ form, id: f.id, label: f.label, defaultLabel: f.defaultLabel })),
  );
  const archived = s.customFields.filter((f) => !f.active).map((f) => ({ form: f.form, id: `cf:${f.key}`, label: f.label, defaultLabel: f.label }));
  return [...shown, ...archived];
}

interface SiteTemplate {
  id: string;
  name: string;
  snapshot: CustomizationSnapshot;
}

async function listTemplates(sites: readonly ConsoleSite[]): Promise<SiteTemplate[]> {
  const all = await Promise.all(
    perDatabase(sites).map((s) =>
      s.admin
        .transaction((tx) => tx.query<{ id: string; name: string; snapshot: unknown }>("SELECT id, name, snapshot FROM customization_templates ORDER BY name"))
        .then((r) => r.rows.map((t) => ({ id: `${s.id}:${t.id}`, name: t.name, snapshot: parseSnapshot(t.snapshot) })))
        .catch(() => [] as SiteTemplate[]),
    ),
  );
  const saved = all.flat();
  // قوالب المهن الجاهزة، إلا ما حفظ المالك قالباً باسمه: نسخته أولى
  const names = new Set(saved.map((t) => normalizeArabic(t.name)));
  const ready = GALLERY.filter((g) => sites.some((s) => g.sites.includes(s.id)) && !names.has(normalizeArabic(g.name)));
  return [...saved, ...ready.map((g) => ({ id: `${GALLERY_PREFIX}${g.id}`, name: g.name, snapshot: g.snapshot }))];
}

// ── الخطة ──

export interface PlanItem {
  tone: "add" | "remove" | "edit" | "billing";
  title: string;
  detail: string | null;
  group: string | null;
  feature?: FeatureId;
}

export interface PlannedCustomer {
  ref: string;
  no: number;
  name: string;
  siteName: string;
  title: string;
  items: PlanItem[];
  already: string[];
  refused: string[];
  warnings: string[];
  /** لهذا الزبون مسودة مفتوحة: الأمر يُضاف إليها ولا يصله حتى تُنشر. */
  toDraft: boolean;
  /** للقرص: ما سيُضاء وما سيُطفأ. */
  dial: { on: FeatureId[]; off: FeatureId[] };
}

export interface PlanReply {
  kind: "plan";
  text: string;
  /** بصمة ما عُرض: التنفيذ يصلح لهذه الخطة وحدها. */
  token: string;
  title: string;
  speech: string;
  customers: PlannedCustomer[];
  doubts: Doubt[];
  notes: string[];
  /** لا يُقبل بالصوت: له أثر على بيانات، أو اشتراك، أو أكثر من زبون. */
  mustClick: boolean;
  /** تغيّر الزبون منذ المعاينة السابقة، فهذه خطة جديدة تحتاج موافقة. */
  changed?: boolean;
}

export interface DoubtReply {
  kind: "doubt";
  text: string;
  speech: string;
  doubts: Doubt[];
  notes: string[];
}

export interface NothingReply {
  kind: "nothing";
  text: string;
  speech: string;
  lines: string[];
}

export interface AnswerReply {
  kind: "answer";
  text: string;
  title: string;
  speech: string;
  lines: string[];
  rows: { ref: string; no: number; name: string; siteName: string; detail: string }[];
}

export interface DoneReply {
  kind: "done";
  text: string;
  speech: string;
  customers: {
    ref: string;
    no: number;
    name: string;
    message: string;
    toDraft: boolean;
    /** ما سُجّل في محادثته (مراجعة إعدادات أو سطر سجل). */
    entryIds: string[];
    whatsapp: { href: string; text: string; hasNumber: boolean } | null;
    dial: { on: FeatureId[]; off: FeatureId[] };
  }[];
  failed: { no: number; name: string; message: string }[];
}

export type ConsoleReply = PlanReply | DoubtReply | NothingReply | AnswerReply;

export interface ConsoleContext {
  current?: string | null;
  site?: EditionId | null;
}

type BillingOp = Extract<Op, { t: "billing" }>;

interface Step {
  base: Base;
  /** الإعدادات بعد التغيير (null = لا تغيير في الإعدادات). */
  after: CustomizationSnapshot | null;
  before: CustomizationSnapshot;
  restoreOf: string | null;
  billing: { op: BillingOp; end: Date | null; item: PlanItem }[];
  phone: string | null;
  note: string | null;
  split: ChangeSplit | null;
  ops: readonly Op[];
  view: PlannedCustomer;
}

/** بصمة نص (53 بت): لكشف تغيّر الخطة لا للأمان — الإجراء نفسه محصور بمالك المنصة على الخادم. */
function fingerprint(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    a = Math.imul(a ^ ch, 2654435761);
    b = Math.imul(b ^ ch, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

function settingItems(split: ChangeSplit, after: CustomizationSnapshot): PlanItem[] {
  const about = (id: FeatureId) => FEATURES.find((f) => f.id === id);
  const until = (id: FeatureId) => after.timers?.[id]?.at;
  return [
    ...split.added.map((id): PlanItem => ({ tone: "add", title: `${featureLabel(id)}${until(id) ? ` حتى ${dayMonth(until(id) as string)}` : ""}`, detail: about(id)?.description ?? null, group: about(id)?.group ?? null, feature: id })),
    ...split.retimed.map((id): PlanItem => ({ tone: "edit", title: until(id) ? `${featureLabel(id)} حتى ${dayMonth(until(id) as string)}` : `${featureLabel(id)} بلا موعد انتهاء`, detail: null, group: about(id)?.group ?? null, feature: id })),
    ...split.removed.map((id): PlanItem => ({ tone: "remove", title: featureLabel(id), detail: about(id)?.description ?? null, group: about(id)?.group ?? null, feature: id })),
    ...split.rest.map((c: SnapshotChange): PlanItem => ({ tone: /^(?:إخفاء|أرشفة|حذف)/.test(c.text) ? "remove" : /^(?:إظهار|خانة مخصصة جديدة|إعادة تفعيل)/.test(c.text) ? "add" : "edit", title: c.text, detail: null, group: null })),
  ];
}

/** الحالة قبل آخر تغيير ما زال سارياً: «تراجع» مرتين يرجع خطوتين، ولا يدور بين حالتين. */
async function undoTarget(tx: SqlClient, tenantId: string): Promise<{ id: string; before: CustomizationSnapshot } | null> {
  const { rows } = await tx.query<{ id: string; seq: number; kind: string; restored_from: string | null; before: unknown }>(
    "SELECT id, seq, kind, restored_from, before FROM tenant_customization_revisions WHERE tenant_id = $1 ORDER BY seq DESC LIMIT 60",
    [tenantId],
  );
  let i = 0;
  while (rows[i]?.kind === "restore" && rows[i]?.restored_from) {
    const undone = rows.findIndex((r) => r.id === rows[i]?.restored_from);
    if (undone < 0) return null;
    i = undone + 1;
  }
  const r = rows[i];
  return r ? { id: r.id, before: parseSnapshot(r.before) } : null;
}

function billingItem(op: BillingOp, card: CustomerCard, trial: TrialSettings, now: Date): { item: PlanItem; end: Date | null } | { refuse: string } {
  const ends = card.endsAt ? new Date(card.endsAt) : now;
  const onTrial = card.status === "trial" || card.status === "trial_ended";
  switch (op.action) {
    case "renew": {
      const from = card.status === "active" && ends > now ? ends : now;
      const end = new Date(from.getTime() + LICENSE_DAYS * DAY);
      return { end: null, item: { tone: "billing", title: card.status === "suspended" ? `إعادة تفعيله وتجديد ${LICENSE_DAYS} يوماً` : `تجديد الاشتراك ${LICENSE_DAYS} يوماً`, detail: `حتى ${dayMonth(end)}${onTrial ? "، ويصبح مشتركاً مدفوعاً" : ""}`, group: "الاشتراك" } };
    }
    case "suspend":
      if (card.status === "suspended") return { refuse: "اشتراكه موقوف أصلاً" };
      return { end: null, item: { tone: "billing", title: "إيقاف الاشتراك الآن", detail: "يُغلق الموقع عليه فوراً، وبياناته كلها محفوظة", group: "الاشتراك" } };
    case "end_trial":
      if (!onTrial) return { refuse: "ليس في فترة تجربة" };
      return { end: null, item: { tone: "billing", title: "إنهاء التجربة الآن", detail: "يُغلق الموقع عليه فوراً حتى تفعّل اشتراكه", group: "الاشتراك" } };
    case "extend": {
      if (card.status === "suspended") return { refuse: "اشتراكه موقوف. قل «جدّد» لإعادة تفعيله" };
      const from = ends > now ? ends : now;
      const days = op.for ? op.for.days : onTrial ? trial.days : LICENSE_DAYS;
      const end = days !== null ? new Date(from.getTime() + days * DAY) : durationEnd(op.for!, now);
      if (end <= ends) return { refuse: `موعده الحالي ${dayMonth(ends)} أبعد من ذلك` };
      return { end, item: { tone: "billing", title: onTrial ? "تمديد التجربة" : "تمديد الاشتراك", detail: `ينتهي ${dayMonth(end)} بدل ${dayMonth(ends)}`, group: "الاشتراك" } };
    }
  }
}

async function buildSteps(
  sites: readonly ConsoleSite[],
  u: Understood,
  cards: ReadonlyMap<string, CustomerCard>,
  bases: Map<string, Base>,
  templates: readonly SiteTemplate[],
  now: Date,
): Promise<Step[]> {
  // أوامر الزبون الواحد تُجمع بترتيب ذكرها ولو توزعت على جمل
  const byRef = new Map<string, Op[]>();
  for (const g of u.groups) for (const ref of g.refs) byRef.set(ref, [...(byRef.get(ref) ?? []), ...g.ops]);
  const need = async (ref: string): Promise<Base | null> => {
    const have = bases.get(ref);
    if (have) return have;
    const card = cards.get(ref);
    if (!card) return null;
    const { site } = siteOf(sites, ref);
    const base = await site.admin.transaction((tx) => loadBase(tx, site, card));
    bases.set(ref, base);
    return base;
  };

  const steps: Step[] = [];
  const trials = new Map<EditionId, TrialSettings>();
  for (const [ref, ops] of byRef) {
    const base = await need(ref);
    if (!base) continue;
    const { card, site } = base;
    const already: string[] = [];
    const refused: string[] = [];
    const absent: string[] = [];
    const items: PlanItem[] = [];
    let before = base.draft ?? base.live;
    let after = before;
    let restoreOf: string | null = null;

    if (ops.some((o) => o.t === "undo")) {
      const target = await site.admin.transaction((tx) => undoTarget(tx, card.tenantId));
      if (!target) refused.push("لا يوجد تغيير سابق أتراجع عنه");
      else {
        before = base.live;
        after = target.before;
        restoreOf = target.id;
      }
    }
    const settings = ops.filter(isSettingOp);
    if (settings.length && !restoreOf) {
      for (const o of settings) if (o.t === "copy") await need(o.from);
      const r = applyOps(before, settings, {
        presets: base.presets,
        edition: site.edition,
        now,
        template: (id) => templates.find((t) => t.id === id)?.snapshot ?? null,
        source: (from) => bases.get(from)?.live ?? null,
      });
      after = r.after;
      already.push(...r.already);
      refused.push(...r.refused);
      absent.push(...r.absent);
    }

    const changes = diffSnapshots(before, after, base.presets, site.edition);
    const split = splitChanges(changes, after, site.edition);
    const settingsChanged = !sameSnapshot(before, after) && changes.length > 0;
    if (settingsChanged) items.push(...settingItems(split, after));
    if (settings.length && !restoreOf && !settingsChanged && already.length === 0 && refused.length === 0) already.push("إعداداته كذلك أصلاً");
    if (restoreOf && !settingsChanged) already.push("إعداداته مطابقة لما قبل آخر تغيير");

    const billing: Step["billing"] = [];
    for (const op of ops.filter((o): o is BillingOp => o.t === "billing")) {
      if (!trials.has(site.id)) trials.set(site.id, await adminGetTrialSettings(site.admin));
      const r = billingItem(op, card, trials.get(site.id)!, now);
      if ("refuse" in r) refused.push(r.refuse);
      else {
        items.push(r.item);
        billing.push({ op, end: r.end, item: r.item });
      }
    }

    let phone: string | null = null;
    const contact = ops.find((o): o is Extract<Op, { t: "contact" }> => o.t === "contact");
    if (contact) {
      phone = normalizePhone(contact.phone);
      if (!phone) refused.push(`«${contact.phone}» ليس رقم هاتف صالحاً`);
      else if (phone === card.whatsapp) {
        already.push("هذا الرقم محفوظ له أصلاً");
        phone = null;
      } else items.push({ tone: "edit", title: `رقم واتساب ${contact.phone}`, detail: "يُستعمل للرسائل الجاهزة بعد كل تغيير", group: null });
    }
    const note = ops.filter((o): o is Extract<Op, { t: "note" }> => o.t === "note").map((o) => o.text).join("\n") || null;
    if (note) items.push({ tone: "edit", title: "ملاحظة", detail: note, group: null });

    const warnings = settingsChanged
      ? (await site.admin.transaction((tx) => analyzeImpact(tx, card.tenantId, before, after, base.presets, site.edition))).map((w) => w.text).concat(absent)
      : [];
    const title = settingsChanged
      ? restoreOf ? `سأتراجع عن آخر تغيير عند ${card.name}` : planTitle(split, card.name)
      : billing.length ? `${items[0]!.title} لـ${card.name}` : note ? `ملاحظة على ${card.name}` : phone ? `رقم واتساب ${card.name}` : card.name;

    steps.push({
      base, before, after: settingsChanged ? after : null, restoreOf, billing, phone, note, split: settingsChanged ? split : null, ops,
      view: {
        ref, no: card.no, name: card.name, siteName: card.siteName, title, items, already, refused, warnings,
        toDraft: settingsChanged && base.draft !== null && !restoreOf,
        dial: { on: [...split.added, ...split.retimed], off: [...split.removed] },
      },
    });
  }
  return steps;
}

const hasWork = (s: Step) => s.after !== null || s.billing.length > 0 || s.phone !== null || s.note !== null;

function planToken(text: string, steps: readonly Step[]): string {
  // اللقطات قبل التغيير وحالة الاشتراك والأوامر نفسها. المواعيد المحسوبة («أسبوعين من الآن») ليست فيها: تتغير كل لحظة.
  return fingerprint(
    JSON.stringify([
      normalizeArabic(text),
      steps.map((s) => [s.view.ref, s.before, s.ops, s.restoreOf, s.base.draft !== null, s.base.card.status, s.base.card.endsAt, s.base.card.whatsapp]),
    ]),
  );
}

interface Prepared {
  u: Understood;
  steps: Step[];
  cards: Map<string, CustomerCard>;
}

async function prepare(sites: readonly ConsoleSite[], text: string, ctx: ConsoleContext, now: Date): Promise<Prepared> {
  const { customers } = await listCustomers(sites, now);
  const cards = new Map(customers.map((c) => [c.ref, c]));
  const current = ctx.current && cards.has(ctx.current) ? ctx.current : null;
  const templates = /قالب|باقة|باقه|طبق|طبّق/.test(text) ? await listTemplates(sites) : [];
  const bases = new Map<string, Base>();
  const dir: Directory = {
    customers: customers.map((c) => ({ ref: c.ref, site: c.site, no: c.no, name: c.name })),
    current,
    site: ctx.site ?? (current ? parseRef(current).site : sites.length === 1 ? sites[0]!.id : null),
    templates: templates.map((t) => ({ id: t.id, name: t.name })),
    fieldsOf: (ref) => {
      const b = bases.get(ref);
      return b ? fieldEntries(b) : [];
    },
  };
  // خانات الزبائن المذكورين تُحمَّل قبل الفهم الكامل (بتسمياتهم الخاصة)
  for (const ref of mentionedCustomers(text, dir).slice(0, 12)) {
    const { site } = siteOf(sites, ref);
    bases.set(ref, await site.admin.transaction((tx) => loadBase(tx, site, cards.get(ref)!)));
  }
  const u = understand(text, dir);
  const steps = u.kind === "change" && !u.doubts.some((d) => d.blocking) ? await buildSteps(sites, u, cards, bases, templates, now) : [];
  return { u, steps, cards };
}

function planReply(text: string, u: Understood, steps: readonly Step[]): PlanReply | NothingReply | DoubtReply {
  const work = steps.filter(hasWork);
  if (work.length === 0) {
    const lines = steps.flatMap((s) => [...s.view.already, ...s.view.refused].map((l) => (steps.length > 1 ? `${s.view.no} — ${s.view.name}: ${l}` : l)));
    if (lines.length === 0) return { kind: "doubt", text, speech: u.doubts[0]?.text ?? "لم أفهم المطلوب.", doubts: [...u.doubts], notes: [...u.notes] };
    return { kind: "nothing", text, speech: lines[0]!.replace(/[«»]/g, ""), lines };
  }
  const first = work[0]!;
  const many = work.length > 1;
  const risky = work.some((s) => s.view.warnings.length > 0 || s.billing.length > 0 || s.restoreOf !== null || s.ops.some((o) => ["copy", "template", "reset", "features_all"].includes(o.t)));
  const customersText = counted(work.length, "زبون واحد", "زبونين", "زبائن", "زبوناً");
  return {
    kind: "plan",
    text,
    token: planToken(text, steps),
    title: many ? `تغييرات عند ${customersText}` : first.view.title,
    speech: many
      ? `تغييرات عند ${customersText}. راجعها على الشاشة ثم وافق.`
      : first.split && !first.restoreOf && first.billing.length === 0
        ? planSpeech(first.split, first.view.no, first.view.name)
        : `${first.view.title.replace(/[«»]/g, "")}. راجعه على الشاشة ثم وافق.`,
    customers: steps.map((s) => s.view),
    doubts: [...u.doubts],
    notes: [...u.notes],
    mustClick: many || risky,
  };
}

/** يفهم الجملة ويعيد ما سيحدث (أو الجواب، أو ما لم يُفهم). لا يغيّر شيئاً. */
export async function previewCommand(sites: readonly ConsoleSite[], text: string, ctx: ConsoleContext = {}, now = new Date()): Promise<ConsoleReply> {
  const { u, steps, cards } = await prepare(sites, text, ctx, now);
  if (u.kind === "question" && u.question) return answer(sites, u.text, u.question, [...cards.values()], now);
  if (steps.length === 0) return { kind: "doubt", text: u.text, speech: u.doubts[0]?.text ?? "لم أفهم المطلوب.", doubts: [...u.doubts], notes: [...u.notes] };
  return planReply(u.text, u, steps);
}

/** يطبّق قالباً باسمه على زبون بمعرّفه (حساب أُنشئ للتو): بالمحرك نفسه، فيظهر في محادثته ويُتراجع عنه. false = لم يُطبَّق. */
export async function applyTemplateNamed(site: ConsoleSite, tenantId: string, name: string, actor?: AdminActor): Promise<boolean> {
  const say = `طبّق قالب ${name}`;
  const ctx: ConsoleContext = { current: refOf(site.id, tenantId) };
  const plan = await previewCommand([site], say, ctx);
  if (plan.kind !== "plan" || plan.customers.length !== 1) return false;
  const done = await runCommand([site], say, plan.token, ctx, actor);
  return done.kind === "done" && done.failed.length === 0 && done.customers.length === 1;
}

class StalePlan extends Error {}

/**
 * ينفّذ ما عُرض. يعيد حساب الخطة من الصفر: إن اختلفت بصمتها أعادها للموافقة من جديد ولم ينفّذ شيئاً.
 * كل زبون في معاملته: فشل زبون لا يلغي غيره، ويُذكر بالاسم.
 */
export async function runCommand(
  sites: readonly ConsoleSite[],
  text: string,
  token: string,
  ctx: ConsoleContext = {},
  actor?: AdminActor,
  now = new Date(),
): Promise<DoneReply | ConsoleReply> {
  const { u, steps } = await prepare(sites, text, ctx, now);
  const work = steps.filter(hasWork);
  if (work.length === 0 || planToken(u.text, steps) !== token) {
    const fresh = steps.length ? planReply(u.text, u, steps) : { kind: "doubt" as const, text: u.text, speech: "لم أفهم المطلوب.", doubts: [...u.doubts], notes: [...u.notes] };
    return fresh.kind === "plan" ? { ...fresh, changed: true } : fresh;
  }
  const done: DoneReply["customers"] = [];
  const failed: DoneReply["failed"] = [];
  for (const s of work) {
    const { card, site } = s.base;
    try {
      // معاملة واحدة لكل زبون: إعداداته واشتراكه وسجله معاً، أو لا شيء منها
      const { ids, drafted } = await site.admin.transaction(async (tx) => {
        const { revision, drafted } = s.after ? await applySettings(tx, s, u.text, actor) : { revision: null, drafted: false };
        return { ids: [...(revision ? [revision.id] : []), ...(await applyRecords(tx, s, u.text, actor))], drafted };
      });
      done.push(outcome(s, ids, drafted));
    } catch (e) {
      failed.push({ no: card.no, name: card.name, message: e instanceof StalePlan ? "تغيّرت إعداداته أثناء التنفيذ؛ أعد الأمر" : e instanceof DomainError ? e.message : "تعذر التنفيذ" });
      if (!(e instanceof StalePlan) && !(e instanceof DomainError)) console.error("console command failed", site.id, card.tenantId, e);
    }
  }
  const speech = failed.length ? `نُفّذ عند ${done.length} وتعذر عند ${failed.length}.` : done.length === 1 ? done[0]!.message.replace(/[«»]/g, "") : `تم عند ${counted(done.length, "زبون واحد", "زبونين", "زبائن", "زبوناً")}.`;
  return { kind: "done", text: u.text, speech, customers: done, failed };
}

async function applySettings(outer: SqlClient, s: Step, command: string, actor?: AdminActor) {
  const { site, card, presets } = s.base;
  const after = s.after as CustomizationSnapshot;
  // adminEdit يفتح معاملته؛ هنا يعمل داخل معاملة الزبون القائمة
  const inside: Database = { transaction: (fn) => fn(outer) };
  const { revision, drafted } = await adminEdit(
    inside,
    card.tenantId,
    actor,
    s.restoreOf ? "restore" : "command",
    async (tx) => {
      // صف الزبون مقفل الآن: ما بُنيت عليه الخطة هو الحالي حتماً، وإلا لا تنفيذ
      if (!sameSnapshot(await readSnapshot(tx, card.tenantId), s.before)) throw new StalePlan();
      await applySnapshot(tx, card.tenantId, after, presets);
    },
    { mode: s.restoreOf ? "live" : "auto", command, edition: site.edition, ...(s.restoreOf ? { restoredFrom: s.restoreOf } : {}) },
  );
  return { revision, drafted };
}

async function logCustomer(
  tx: SqlClient,
  tenantId: string,
  entry: { kind: "billing" | "request" | "message" | "note"; summary: string; command?: string | null; data?: Record<string, unknown> },
  actor?: AdminActor,
): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    "INSERT INTO customer_log (tenant_id, kind, summary, command, data, actor) VALUES ($1, $2, $3, $4, $5::jsonb, $6) RETURNING id",
    [tenantId, entry.kind, entry.summary.slice(0, 300), entry.command?.trim().slice(0, 500) || null, JSON.stringify(entry.data ?? {}), actor?.email?.slice(0, 320) ?? null],
  );
  return rows[0]?.id ?? "";
}

/** الاشتراك ورقم التواصل والملاحظات. يعيد معرّفات ما سُجّل في محادثته. */
async function applyRecords(tx: SqlClient, s: Step, command: string, actor?: AdminActor): Promise<string[]> {
  const { card } = s.base;
  const ids: string[] = [];
  for (const b of s.billing) {
    const onTrial = card.status === "trial" || card.status === "trial_ended";
    if (b.op.action === "renew" || b.op.action === "suspend") await subscriptionActionTx(tx, card.tenantId, b.op.action);
    else if (b.op.action === "end_trial") await trialActionTx(tx, card.tenantId, "end_now");
    else if (onTrial) await setTrialEndTx(tx, card.tenantId, b.end as Date);
    else await extendLicenseTx(tx, card.tenantId, b.end as Date);
    const summary = `${b.item.title}${b.item.detail ? `: ${b.item.detail}` : ""}`;
    ids.push(await logCustomer(tx, card.tenantId, { kind: "billing", summary, command, data: { action: b.op.action, until: b.end?.toISOString() ?? null } }, actor));
  }
  if (s.phone) {
    await tx.query("INSERT INTO customer_contacts (tenant_id, whatsapp) VALUES ($1, $2) ON CONFLICT (tenant_id) DO UPDATE SET whatsapp = EXCLUDED.whatsapp", [card.tenantId, s.phone]);
    ids.push(await logCustomer(tx, card.tenantId, { kind: "note", summary: "حُفظ رقم واتساب له", command }, actor));
  }
  if (s.note) ids.push(await logCustomer(tx, card.tenantId, { kind: "note", summary: s.note, command }, actor));
  return ids;
}

function billingMessage(s: Step): string {
  const b = s.billing[0]!;
  const detail = b.item.detail ?? "";
  if (b.op.action === "suspend") return `مرحباً، أُوقف اشتراك «${s.view.name}» مؤقتاً. بياناتك كلها محفوظة. تواصل معنا لإعادة التفعيل.\n— فريق كايروس`;
  if (b.op.action === "end_trial") return `مرحباً، انتهت الفترة التجريبية لـ«${s.view.name}». بياناتك محفوظة، ونفعّل اشتراكك متى أردت.\n— فريق كايروس`;
  if (b.op.action === "renew") return `مرحباً، تم تجديد اشتراك «${s.view.name}» ${detail.split("،")[0]}. شكراً لثقتك.\n— فريق كايروس`;
  return `مرحباً، مُدّدت المدة لـ«${s.view.name}» حتى ${dayMonth(b.end as Date)}.\n— فريق كايروس`;
}

function outcome(s: Step, entryIds: string[], drafted: boolean): DoneReply["customers"][number] {
  const { card } = s.base;
  const parts = [
    ...(s.after && s.split ? [s.restoreOf ? `رجعت إعدادات ${card.name} إلى ما قبل آخر تغيير.` : drafted ? `حُفظ في مسودة ${card.name}، ولن يصله حتى تنشرها.` : doneText(s.split, card.name)] : []),
    ...s.billing.map(({ item: i }) => `${i.title} عند ${card.name}${i.detail ? `: ${i.detail}` : ""}.`),
    ...(s.phone ? [`حُفظ رقم واتساب ${card.name}.`] : []),
    ...(s.note ? [`سُجّلت الملاحظة على ${card.name}.`] : []),
  ];
  // رسالة للزبون فقط حين وصله شيء فعلاً
  const text = s.after && s.split && !drafted ? whatsappText(s.split, s.after, card.name) : s.billing.length ? billingMessage(s) : null;
  return {
    ref: s.view.ref,
    no: card.no,
    name: card.name,
    message: parts.join(" "),
    toDraft: drafted,
    entryIds,
    whatsapp: text ? { href: whatsappLink(s.phone ?? card.whatsapp, text), text, hasNumber: Boolean(s.phone ?? card.whatsapp) } : null,
    dial: drafted ? { on: [], off: [] } : s.view.dial,
  };
}

// ── الأسئلة ──

function rowsOf(cards: readonly CustomerCard[], detail: (c: CustomerCard) => string): AnswerReply["rows"] {
  return cards.map((c) => ({ ref: c.ref, no: c.no, name: c.name, siteName: c.siteName, detail: detail(c) }));
}

const customersCount = (n: number) => (n === 0 ? "لا أحد" : counted(n, "زبون واحد", "زبونان", "زبائن", "زبوناً"));
/** بعد «عند» و«حالة»: زبونين. */
const customersAfter = (n: number) => counted(n, "زبون واحد", "زبونين", "زبائن", "زبوناً");

/** زبون لم يحرّك شيئاً منذ أسبوع (بعد أن بدأ)، أو سجّل منذ 3 أيام ولم يبدأ. */
export function idleDays(c: CustomerCard, now: Date): number | null {
  if (c.status === "suspended") return null;
  const since = c.activeAt ? new Date(c.activeAt) : null;
  const days = Math.floor((now.getTime() - (since ?? new Date(c.createdAt)).getTime()) / DAY);
  return days >= (since ? 7 : 3) ? days : null;
}

async function answer(sites: readonly ConsoleSite[], text: string, q: Question, all: readonly CustomerCard[], now: Date): Promise<AnswerReply> {
  const card = (ref: string) => all.find((c) => c.ref === ref);
  const reply = (title: string, lines: string[] = [], rows: AnswerReply["rows"] = [], speech?: string): AnswerReply => ({ kind: "answer", text, title, speech: speech ?? title.replace(/[«»]/g, ""), lines, rows });
  const edition = (c: CustomerCard) => siteOf(sites, c.ref).site.edition;

  switch (q.q) {
    case "status": {
      const cards = q.refs.map(card).filter((c): c is CustomerCard => Boolean(c));
      if (cards.length !== 1) return reply(`حالة ${customersAfter(cards.length)}`, [], rowsOf(cards, (c) => `${c.statusText} · ${c.featuresOn} من ${c.featuresTotal} ميزة`));
      const c = cards[0]!;
      const off = siteFeatures(edition(c)).filter((f) => !featureOn({ features: c.features }, f, edition(c)));
      const { site } = siteOf(sites, c.ref);
      const live = await site.admin.transaction((tx) => readSnapshot(tx, c.tenantId));
      const timed = Object.entries(live.timers ?? {}).map(([id, t]) => `«${featureLabel(id as FeatureId)}» مفتوحة له حتى ${dayMonth(t.at)}`);
      const idle = idleDays(c, now);
      return reply(
        `${c.name}: ${c.featuresOn} ميزة من ${c.featuresTotal}`,
        [
          c.statusText,
          off.length === 0 ? "كل الميزات مفتوحة عنده" : off.length > 12 ? `مقفل عنده ${featuresCount(off.length)}` : `المقفل عنده: ${off.map(featureLabel).join("، ")}`,
          ...timed,
          ...(c.settings || c.customFields ? [`خاناته: ${[c.settings ? `${c.settings} معدّلة` : "", c.customFields ? `${c.customFields} مخصصة` : ""].filter(Boolean).join(" و")}`] : []),
          c.activeAt ? `آخر حركة عنده ${dayMonth(c.activeAt)}${idle ? ` (منذ ${idle} يوماً)` : ""}` : "لم يبدأ العمل عليه بعد",
          ...(c.draft ? ["عنده مسودة لم تُنشر"] : []),
          ...(c.openRequests ? [`${counted(c.openRequests, "طلب واحد مفتوح", "طلبان مفتوحان", "طلبات مفتوحة", "طلباً مفتوحاً")}`] : []),
        ],
        [],
        `${c.name}، ${c.statusText.replace("·", "")}. عنده ${c.featuresOn} ميزة من ${c.featuresTotal}.`,
      );
    }
    case "who": {
      const inSite = all.filter((c) => siteFeatures(edition(c)).includes(q.feature));
      const hit = inSite.filter((c) => featureOn({ features: c.features }, q.feature, edition(c)) === q.has);
      const [mine, other] = q.has ? ["مفتوحة", "مقفلة"] : ["مقفلة", "مفتوحة"];
      return reply(`«${featureLabel(q.feature)}» ${hit.length ? `${mine} عند ${customersAfter(hit.length)}` : `${other} عند الجميع`}`, [], rowsOf(hit, (c) => c.statusText));
    }
    case "ending": {
      const hit = all
        .filter((c) => c.daysLeft !== null && c.daysLeft > 0 && c.daysLeft <= q.days && (q.what === "any" || (q.what === "trial" ? c.status === "trial" : c.status === "active")))
        .sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0));
      const label = q.what === "trial" ? "تنتهي تجربته" : q.what === "subscription" ? "ينتهي اشتراكه" : "ينتهي موعده";
      return reply(`${label} خلال ${daysAfter(q.days)}: ${customersCount(hit.length)}`, [], rowsOf(hit, (c) => `بعد ${daysAfter(c.daysLeft as number)}، ${dayMonth(c.endsAt as string)}`));
    }
    case "state": {
      const pick: Record<typeof q.state, [string, (c: CustomerCard) => boolean]> = {
        suspended: ["اشتراكهم موقوف", (c) => c.status === "suspended"],
        expired: ["انتهت مدتهم", (c) => c.status === "expired" || c.status === "trial_ended"],
        trial: ["في التجربة", (c) => c.status === "trial"],
        active: ["مشتركون", (c) => c.status === "active"],
        inactive: ["لا يستعملون النظام", (c) => idleDays(c, now) !== null],
      };
      const [label, test] = pick[q.state];
      const hit = all.filter(test);
      return reply(`${label}: ${customersCount(hit.length)}`, [], rowsOf(hit, (c) => (q.state === "inactive" ? (c.activeAt ? `آخر حركة منذ ${idleDays(c, now)} يوماً` : "سجّل ولم يبدأ") : c.statusText)));
    }
    case "count": {
      const by = (test: (c: CustomerCard) => boolean) => all.filter(test).length;
      const parts = [
        [by((c) => c.status === "active"), "مشترك"],
        [by((c) => c.status === "trial"), "في التجربة"],
        [by((c) => c.status === "trial_ended" || c.status === "expired"), "انتهت مدته"],
        [by((c) => c.status === "suspended"), "موقوف"],
      ] as const;
      const perSite = sites.length > 1 ? sites.map((s) => `${s.edition.name}: ${all.filter((c) => c.site === s.id).length}`) : [];
      return reply(`عندك ${customersCount(all.length)}`, [parts.filter(([n]) => n > 0).map(([n, l]) => `${n} ${l}`).join(" · ") || "لا زبائن بعد", ...perSite]);
    }
    case "last": {
      const refs = q.refs.length ? q.refs : all.map((c) => c.ref);
      const events = (await Promise.all(refs.slice(0, 40).map(async (ref) => (await customerThread(sites, ref, 5)).map((e) => ({ e, c: card(ref) }))))).flat();
      events.sort((a, b) => b.e.at.localeCompare(a.e.at));
      const top = events.slice(0, 6).filter((x) => x.c);
      if (q.refs.length === 1) return reply(top.length ? `آخر ما تغيّر عند ${card(q.refs[0]!)?.name}` : `لا تغييرات مسجلة عند ${card(q.refs[0]!)?.name}`, top.map((x) => `${dayMonth(x.e.at)}: ${x.e.text}`));
      return reply(top.length ? "آخر التغييرات" : "لا تغييرات مسجلة بعد", [], top.map((x) => ({ ref: x.c!.ref, no: x.c!.no, name: x.c!.name, siteName: x.c!.siteName, detail: `${dayMonth(x.e.at)}: ${x.e.text}` })));
    }
    case "requests": {
      const topics = await listRequests(sites);
      const open = topics.filter((t) => t.open > 0);
      return reply(open.length ? "أكثر ما يطلبه زبائنك" : "لا طلبات مسجلة بعد", open.slice(0, 8).map((t) => `${t.title}: ${customersCount(t.open)} (${t.customers.filter((c) => c.status === "open" || c.status === "planned").map((c) => c.no).join("، ")})`));
    }
    case "compare": {
      const [a, b] = q.refs.map(card) as [CustomerCard | undefined, CustomerCard | undefined];
      if (!a || !b) return reply("لم أجد الزبونين");
      const on = (c: CustomerCard) => new Set(siteFeatures(edition(c)).filter((f) => featureOn({ features: c.features }, f, edition(c))));
      const [oa, ob] = [on(a), on(b)];
      const only = (x: Set<FeatureId>, y: Set<FeatureId>) => [...x].filter((f) => !y.has(f)).map(featureLabel).join("، ") || "لا شيء";
      return reply(`الفرق بين ${a.name} و${b.name}`, [`عند ${a.name} فقط: ${only(oa, ob)}`, `عند ${b.name} فقط: ${only(ob, oa)}`]);
    }
  }
}

// ── محادثة الزبون ──

export interface ThreadEntry {
  id: string;
  at: string;
  /** ما قلته (إن كان بالكلام). */
  said: string | null;
  text: string;
  details: string[];
  kind: RevisionKind | "billing" | "request" | "message" | "note";
  kindLabel: string;
  revisionId: string | null;
  /** آخر مراجعة: «تراجع». */
  latest: boolean;
}

const LOG_LABELS = { billing: "الاشتراك", request: "طلب", message: "رسالة", note: "ملاحظة" } as const;

/** محادثة زبون من الأقدم إلى الأحدث: أوامره بالكلام وتعديلاته اليدوية واشتراكه وطلباته. */
export async function customerThread(sites: readonly ConsoleSite[], ref: string, limit = 40): Promise<ThreadEntry[]> {
  const { site, tenantId } = siteOf(sites, ref);
  return site.admin.transaction(async (tx) => {
    const n = Math.min(Math.max(limit, 1), 200);
    const revs = await tx.query<{ id: string; kind: RevisionKind; summary: string; changes: SnapshotChange[]; command: string | null; created_at: Date | string }>(
      "SELECT id, kind, summary, changes, command, created_at FROM tenant_customization_revisions WHERE tenant_id = $1 ORDER BY seq DESC LIMIT $2",
      [tenantId, n],
    );
    const logs = await tx.query<{ id: string; kind: keyof typeof LOG_LABELS; summary: string; command: string | null; created_at: Date | string }>(
      "SELECT id, kind, summary, command, created_at FROM customer_log WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2",
      [tenantId, n],
    );
    const entries: ThreadEntry[] = [
      ...revs.rows.map((r, i) => {
        const details = (Array.isArray(r.changes) ? r.changes : []).map((c) => c.text).filter((t): t is string => typeof t === "string");
        return {
          id: r.id, at: iso(r.created_at), said: r.command, kind: r.kind, kindLabel: REVISION_KIND_LABELS[r.kind] ?? "تعديل", details, revisionId: r.id, latest: i === 0,
          // ثلاثة فأقل تُذكر كلها؛ الملخص المخزّن يطوي ما بعد الثاني
          text: details.length > 0 && details.length <= 3 ? details.join("؛ ") : r.summary,
        };
      }),
      ...logs.rows.map((l) => ({ id: l.id, at: iso(l.created_at), said: l.command, text: l.summary, details: [], kind: l.kind, kindLabel: LOG_LABELS[l.kind], revisionId: null, latest: false })),
    ];
    return entries.sort((a, b) => a.at.localeCompare(b.at)).slice(-n);
  });
}

/** مواعيد ميزاته المؤقتة السارية (للقرص). */
export async function featureTimers(site: ConsoleSite, tenantId: string): Promise<Partial<Record<FeatureId, string>>> {
  const { rows } = await site.admin.transaction((tx) =>
    tx.query<{ feature: FeatureId; expires_at: Date | string }>("SELECT feature, expires_at FROM tenant_features_now WHERE tenant_id = $1 AND expires_at IS NOT NULL", [tenantId]),
  );
  return Object.fromEntries(rows.map((r) => [r.feature, iso(r.expires_at)]));
}

// ── دفتر الطلبات ──

/** فتح متجر الزبون للقراءة يُسجَّل في محادثته: يبقى أثر لكل مرة رأى فيها المالك بياناته. */
export async function logStoreView(site: ConsoleSite, tenantId: string, actor?: AdminActor): Promise<void> {
  await site.admin.transaction((tx) => logCustomer(tx, tenantId, { kind: "note", summary: "فتحت متجره للقراءة فقط" }, actor));
}

export type RequestStatus = "open" | "planned" | "done" | "declined";
export const REQUEST_STATUS_LABELS: Readonly<Record<RequestStatus, string>> = { open: "مفتوح", planned: "قيد التنفيذ", done: "أُنجز", declined: "مرفوض" };

export interface RequestTopic {
  topic: string;
  title: string;
  open: number;
  lastAt: string;
  customers: { id: string; ref: string; no: number; name: string; siteName: string; status: RequestStatus; at: string }[];
}

/** مفتاح موحَّد: «ميزة التوصيل» و«التوصيل» طلب واحد. */
export function requestTopic(title: string): string {
  return tokenize(title)
    .map((t) => (t.n.startsWith("ال") && t.n.length > 4 ? t.n.slice(2) : t.n))
    .filter((w) => !["ميزه", "خاصيه", "في", "من"].includes(w))
    .join(" ")
    .slice(0, 120);
}

export async function recordRequest(sites: readonly ConsoleSite[], refs: readonly string[], title: string, command: string | null, actor?: AdminActor): Promise<number> {
  const clean = title.trim().slice(0, 120);
  const topic = requestTopic(clean);
  if (!clean || !topic) throw new DomainError("VALIDATION", "اكتب الميزة المطلوبة");
  let added = 0;
  for (const ref of refs) {
    const { site, tenantId } = siteOf(sites, ref);
    await site.admin.transaction(async (tx) => {
      const { rows } = await tx.query(
        `INSERT INTO customer_requests (tenant_id, title, topic, command, actor) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, topic) WHERE status IN ('open', 'planned') DO NOTHING RETURNING id`,
        [tenantId, clean, topic, command?.slice(0, 500) ?? null, actor?.email?.slice(0, 320) ?? null],
      );
      if (rows.length === 0) return;
      added++;
      await logCustomer(tx, tenantId, { kind: "request", summary: `طلب ميزة: ${clean}`, command }, actor);
    });
  }
  return added;
}

/** الطلبات مجمّعة حسب الموضوع عبر المواقع: الأكثر طلباً أولاً. */
export async function listRequests(sites: readonly ConsoleSite[]): Promise<RequestTopic[]> {
  const topics = new Map<string, RequestTopic>();
  for (const s of sites) {
    const rows = await s.admin
      .transaction((tx) =>
        tx.query<{ id: string; tenant_id: string; title: string; topic: string; status: RequestStatus; created_at: Date | string; customer_no: number; name: string }>(
          `SELECT q.id, q.tenant_id, q.title, q.topic, q.status, q.created_at, t.customer_no, t.name
             FROM customer_requests q JOIN tenants t ON t.id = q.tenant_id WHERE ${IN_SECTION} ORDER BY q.created_at DESC LIMIT 500`,
          [sectionOf(s)],
        ),
      )
      .then((r) => r.rows)
      .catch(() => []);
    for (const r of rows) {
      const at = iso(r.created_at);
      const t = topics.get(r.topic) ?? { topic: r.topic, title: r.title, open: 0, lastAt: at, customers: [] };
      t.customers.push({ id: r.id, ref: refOf(s.id, r.tenant_id), no: Number(r.customer_no), name: r.name, siteName: s.edition.name, status: r.status, at });
      if (r.status === "open" || r.status === "planned") t.open++;
      if (at > t.lastAt) t.lastAt = at;
      topics.set(r.topic, t);
    }
  }
  return [...topics.values()].sort((a, b) => b.open - a.open || b.lastAt.localeCompare(a.lastAt));
}

/** يغيّر حالة موضوع كامل (عند كل من طلبه). */
export async function setRequestStatus(sites: readonly ConsoleSite[], topic: string, status: RequestStatus): Promise<void> {
  for (const s of perDatabase(sites)) {
    await s.admin.transaction((tx) =>
      tx.query("UPDATE customer_requests SET status = $2 WHERE topic = $1 AND status <> $2 AND status IN ('open', 'planned')", [topic, status]),
    );
  }
}

// ── من يحتاجك اليوم ──

export interface Attention {
  ref: string;
  no: number;
  /** لزبون تطبيق: رقمه كما يُكتب، وصفحته. */
  label?: string;
  href?: string;
  name: string;
  siteName: string;
  tone: "warn" | "bad" | "info";
  title: string;
  detail: string;
  /** أمر جاهز يُعرض للموافقة عند الضغط. */
  say: string | null;
  action: string | null;
  whatsapp: string | null;
}

export async function attention(sites: readonly ConsoleSite[], cards: readonly CustomerCard[], now = new Date()): Promise<Attention[]> {
  const out: Attention[] = [];
  // اسم الموقع بكلمة يفهمها المحرّك («موقع المستودع»)، فالجملة المعروضة تصلح أن تُقال كما هي
  const siteWord = (c: CustomerCard) => (sites.length > 1 ? ` في ${SITE_WORDS[c.site][0]}` : "");
  const push = (c: CustomerCard, a: Omit<Attention, "ref" | "no" | "name" | "siteName" | "whatsapp"> & { message?: string }) => {
    const { message, ...rest } = a;
    out.push({ ref: c.ref, no: c.no, name: c.name, siteName: c.siteName, whatsapp: message ? whatsappLink(c.whatsapp, `${message}\n— فريق كايروس`) : null, ...rest });
  };
  for (const c of cards) {
    const who = `زبون ${c.no}${siteWord(c)}`;
    const ended = c.endsAt ? Math.floor((now.getTime() - new Date(c.endsAt).getTime()) / DAY) : 0;
    if (c.status === "trial" && c.daysLeft !== null && c.daysLeft <= 3) {
      push(c, { tone: "warn", title: c.daysLeft <= 1 ? "تجربته تنتهي اليوم أو غداً" : `تجربته تنتهي بعد ${daysAfter(c.daysLeft)}`, detail: `${c.usage.movements} حركة سجّلها حتى الآن`, say: `مدّد تجربة ${who} أسبوع`, action: "مدّد أسبوعاً", message: `مرحباً، تجربتك لـ«${c.name}» تنتهي ${dayMonth(c.endsAt as string)}. هل نفعّل اشتراكك؟` });
    } else if (c.status === "trial_ended" && ended <= 14) {
      push(c, { tone: "bad", title: "انتهت تجربته والموقع مغلق عليه", detail: `منذ ${dayMonth(c.endsAt as string)}`, say: `جدّد اشتراك ${who}`, action: "فعّل اشتراكه", message: `مرحباً، انتهت تجربتك لـ«${c.name}». بياناتك محفوظة ونفعّل اشتراكك متى أردت.` });
    } else if (c.status === "expired" && ended <= 30) {
      push(c, { tone: "bad", title: "انتهى اشتراكه", detail: c.statusText, say: `جدّد اشتراك ${who}`, action: "جدّد 35 يوماً", message: `مرحباً، انتهى اشتراك «${c.name}». هل نجدّده؟` });
    } else if (c.status === "active" && c.daysLeft !== null && c.daysLeft <= 5) {
      push(c, { tone: "warn", title: `اشتراكه ينتهي بعد ${daysAfter(c.daysLeft)}`, detail: c.statusText, say: `جدّد اشتراك ${who}`, action: "جدّد 35 يوماً", message: `مرحباً، اشتراك «${c.name}» ينتهي ${dayMonth(c.endsAt as string)}. هل نجدّده؟` });
    } else {
      const idle = c.status === "active" || c.status === "trial" ? idleDays(c, now) : null;
      if (idle !== null) {
        push(c, { tone: "info", title: c.activeAt ? `لم يستعمل النظام منذ ${counted(idle, "يوم", "يومين", "أيام", "يوماً")}` : "سجّل ولم يبدأ بعد", detail: c.statusText, say: null, action: null, message: c.activeAt ? `مرحباً، لاحظنا أنك لم تستعمل «${c.name}» مؤخراً. هل نساعدك بشيء؟` : `مرحباً بك في «${c.name}». هل نساعدك في أول خطوة؟` });
      }
    }
    if (c.draft) push(c, { tone: "info", title: "مسودة لم تُنشر", detail: "تعديلات حضّرتها ولم تصله بعد", say: null, action: null });
  }
  for (const s of sites) {
    const rows = await s.admin
      .transaction((tx) => tx.query<{ tenant_id: string; feature: FeatureId; expires_at: Date | string }>("SELECT tenant_id, feature, expires_at FROM tenant_features_now WHERE expires_at IS NOT NULL AND expires_at < now() + interval '3 days'"))
      .then((r) => r.rows)
      .catch(() => []);
    for (const r of rows) {
      const c = cards.find((x) => x.ref === refOf(s.id, r.tenant_id));
      if (c) push(c, { tone: "warn", title: `«${featureLabel(r.feature)}» تنتهي عنده ${dayMonth(iso(r.expires_at))}`, detail: "ميزة أعطيتها له لفترة محدودة", say: `ضيف ${featureLabel(r.feature)} لزبون ${c.no}${siteWord(c)}`, action: "اجعلها دائمة" });
    }
  }
  const rank = { bad: 0, warn: 1, info: 2 } as const;
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

// ── الميزات المنتهية مدتها ──

/**
 * الميزة المؤقتة تُقفل في موعدها وحدها (tenant_features_now)؛ هنا يُسجَّل ذلك في محادثة الزبون ويُنظَّف السطر.
 * تُستدعى عند فتح غرفة التحكم.
 */
export async function sweepExpiredFeatures(site: ConsoleSite): Promise<number> {
  return site.admin.transaction(async (tx) => {
    const { rows } = await tx.query<{ tenant_id: string; feature: FeatureId; enabled: boolean; revert_to: boolean | null }>(
      `SELECT f.tenant_id, f.feature, f.enabled, f.revert_to FROM tenant_features f JOIN tenants t ON t.id = f.tenant_id
        WHERE f.expires_at <= now() AND ${IN_SECTION} FOR UPDATE OF f SKIP LOCKED`,
      [sectionOf(site)],
    );
    const tenants = [...new Set(rows.map((r) => r.tenant_id))];
    for (const id of tenants) {
      const mine = rows.filter((r) => r.tenant_id === id);
      const brief = await tx.query<{ id: string; name: string; slug: string; sectors: string[] }>("SELECT id, name, slug, sectors FROM tenants WHERE id = $1 FOR UPDATE", [id]);
      const tenant = brief.rows[0];
      if (!tenant) continue;
      const now = await readSnapshot(tx, id);
      const before: CustomizationSnapshot = { ...now, features: { ...now.features, ...Object.fromEntries(mine.map((r) => [r.feature, r.enabled])) } };
      await tx.query("DELETE FROM tenant_features WHERE tenant_id = $1 AND expires_at <= now() AND revert_to IS NULL", [id]);
      await tx.query("UPDATE tenant_features SET enabled = revert_to, expires_at = NULL, revert_to = NULL WHERE tenant_id = $1 AND expires_at <= now()", [id]);
      await insertRevision(tx, tenant, before, await readSnapshot(tx, id), "expiry", undefined, { edition: site.edition });
    }
    return rows.length;
  });
}
