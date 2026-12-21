// لوحة تحكم مالك المنصة في متجر واحد: الميزات، خانات النماذج، والخانات المخصصة.
// كل حفظ يمر عبر اتصال مالك الجداول ومقيّد بـ tenant_id هذا المتجر فقط.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  CUSTOM_FIELD_TYPE_LABELS,
  CUSTOM_FIELD_TYPES,
  FORM_IDS,
  FORM_LABELS,
  PROTECTION_LABELS,
  isFormId,
  resolveForm,
  visibleFields,
  type CustomFieldDef,
  type FormId,
  type ResolvedField,
} from "@/core/customization";
import { editionFeatures } from "@/core/features";
import { adminTenantDisabledFeatures } from "@/core/services/features";
import { customizationOf, diffSnapshots, EMPTY_SNAPSHOT, featureOn, type CustomizationSnapshot } from "@/core/customization-snapshot";
import { FEATURE_IDS } from "@/core/features";
import { getPreset, isSectorId } from "@/core/presets";
import { adminListTemplates, adminSourceSnapshot, type CustomizationTemplate } from "@/core/services/customization-templates";
import {
  REVISION_KIND_LABELS,
  adminGetDraft,
  adminGetTenantCustomization,
  adminListRevisions,
  adminListTenantBriefs,
  tenantPresets,
  type AdminDraftView,
  type CustomizationRevision,
} from "@/core/services/customization";
import { isPlatformAdmin, requireUser } from "@/server/auth/session";
import { getRuntime } from "@/server/db";
import {
  createCustomFieldAction,
  deleteCustomFieldAction,
  discardDraftAction,
  publishDraftAction,
  applyTemplateAction,
  copyFromTenantAction,
  deleteTemplateAction,
  saveTemplateAction,
  updateTemplateAction,
  resetFormSettingsAction,
  restoreRevisionAction,
  saveFieldSettingsAction,
  setTenantFeatureDraftAwareAction,
  startDraftAction,
  toggleCustomFieldAction,
  updateCustomFieldAction,
} from "@/server/actions/customization";
import { TenantPicker } from "@/components/admin/TenantPicker";
import { TenantFeatureToggles } from "@/components/wms/TenantFeatureToggles";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Code, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, Notice, PageHeader } from "@/components/ui/layout";
import { btn, inputClass } from "@/components/ui/styles";

export const metadata: Metadata = { title: "تخصيص متجر · إدارة المنصة" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABS = [
  { id: "fields", label: "خانات النماذج" },
  { id: "custom", label: "الخانات المخصصة" },
  { id: "features", label: "الميزات" },
  { id: "templates", label: "القوالب والنسخ" },
  { id: "history", label: "السجل" },
] as const;
type Tab = (typeof TABS)[number]["id"];
type Search = Promise<Record<string, string | string[] | undefined>>;

const TOGGLES = editionFeatures().map(({ id, label, group, dbEnforced }) => ({ id, label, group, dbEnforced }));
const SOURCE_LABELS = { core: "أساسية", attr: "خاصية قطاع", custom: "مخصصة" } as const;
const SOURCE_TONES = { core: "neutral", attr: "sky", custom: "violet" } as const;
const small = `${inputClass} py-1.5`;
const stamp = new Intl.DateTimeFormat("ar", { dateStyle: "medium", timeStyle: "short" });

function tabHref(id: string, tab: Tab, form?: FormId) {
  return `/admin/tenants/${id}?tab=${tab}${form ? `&form=${form}` : ""}`;
}

function SegLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`rounded-xl px-3 py-1.5 text-sm transition-colors duration-150 ${active ? "bg-ink-900 font-semibold text-white" : "text-ink-600 hover:bg-ink-900/5"}`}
    >
      {children}
    </Link>
  );
}

/** صف تحكم خانة واحدة داخل نموذج الحفظ الجماعي. المعطّل لا يُرسل (فيبقى الافتراضي). */
function FieldRow({ f }: { f: ResolvedField }) {
  const k = f.id;
  const reqDefault = f.defaultRequired ? "مطلوب" : "اختياري";
  const reqValue = f.required === f.defaultRequired ? "" : f.required ? "yes" : "no";
  return (
    <tr className={table.row}>
      <td className={table.td}>
        <input type="hidden" name="fields" value={k} />
        <span className="block font-medium text-ink-900">{f.defaultLabel}</span>
        <span className="mt-1 flex flex-wrap items-center gap-1.5">
          <Badge tone={SOURCE_TONES[f.source]}>{SOURCE_LABELS[f.source]}</Badge>
          <Code muted>{f.key}</Code>
        </span>
        {f.protection ? <span className="mt-1 block text-[11px] text-amber-700">{PROTECTION_LABELS[f.protection]}</span> : null}
      </td>
      <td className={table.td}>
        <input name={`label.${k}`} defaultValue={f.label === f.defaultLabel ? "" : f.label} placeholder={f.defaultLabel} maxLength={60} aria-label={`تسمية «${f.defaultLabel}»`} className={small} />
      </td>
      <td className={table.td}>
        <input name={`order.${k}`} type="number" min={0} max={100000} defaultValue={f.order} aria-label={`ترتيب «${f.defaultLabel}»`} className={`${small} ltr-value w-24`} />
      </td>
      <td className={table.td}>
        <select name={`required.${k}`} defaultValue={reqValue} disabled={!f.canToggleRequired} aria-label={`إلزام «${f.defaultLabel}»`} className={small}>
          <option value="">افتراضي ({reqDefault})</option>
          <option value="yes">مطلوب</option>
          <option value="no">اختياري</option>
        </select>
      </td>
      <td className={`${table.td} text-center`}>
        <input
          type="checkbox"
          name={`hidden.${k}`}
          defaultChecked={f.hidden}
          disabled={!f.canHide}
          aria-label={`إخفاء «${f.defaultLabel}»`}
          title={f.canHide ? "إخفاء من النموذج لهذا المتجر" : "هذه الخانة محمية"}
          className="size-4 accent-brand-500"
        />
      </td>
    </tr>
  );
}

function FormPreview({ fields }: { fields: readonly ResolvedField[] }) {
  const shown = visibleFields(fields);
  return (
    <ol className="space-y-1.5 text-sm">
      {shown.map((f, i) => (
        <li key={f.id} className="flex items-center gap-2 rounded-lg bg-canvas px-3 py-2">
          <span className="ltr-value w-5 text-xs text-ink-400">{i + 1}</span>
          <span className="flex-1 text-ink-800">
            {f.label}
            {f.required ? <span className="ms-1 text-rose-600">*</span> : null}
          </span>
          {f.source !== "core" ? <Badge tone={SOURCE_TONES[f.source]}>{SOURCE_LABELS[f.source]}</Badge> : null}
        </li>
      ))}
    </ol>
  );
}

function CustomFieldCard({ tenantId, f, values, inDraft }: { tenantId: string; f: CustomFieldDef; values: number; inDraft: boolean }) {
  return (
    <li className={`space-y-3 rounded-2xl p-4 ring-1 ${f.active ? "bg-white ring-ink-900/5" : "bg-canvas ring-ink-900/5 opacity-75"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-ink-900">{f.label}</span>
        <Code muted>{f.key}</Code>
        <Badge tone="violet">{CUSTOM_FIELD_TYPE_LABELS[f.type]}</Badge>
        <Badge>{FORM_LABELS[f.form]}</Badge>
        {f.required ? <Badge tone="rose">مطلوب</Badge> : null}
        {!f.active ? <Badge tone="amber" dot>مؤرشفة</Badge> : null}
        <span className="text-xs text-ink-500">{values} قيمة مخزنة</span>
      </div>
      <ActionForm action={updateCustomFieldAction} submitLabel="حفظ" resetOnSuccess={false} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="tenantId" value={tenantId} />
        <input type="hidden" name="fieldId" value={f.id} />
        <Field label="التسمية">
          <input name="label" defaultValue={f.label} required maxLength={60} className={small} />
        </Field>
        <Field label="الترتيب">
          <input name="sortOrder" type="number" min={0} max={100000} defaultValue={f.sortOrder} className={`${small} ltr-value w-24`} />
        </Field>
        {f.type !== "boolean" ? (
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" name="required" defaultChecked={f.required} className="accent-brand-500" /> مطلوب
          </label>
        ) : null}
        {f.type === "select" ? (
          <Field label="الخيارات (سطر لكل خيار: القيمة|التسمية)">
            <textarea name="options" rows={3} defaultValue={f.options.map((o) => (o.label === o.value ? o.value : `${o.value}|${o.label}`)).join("\n")} className={`${small} min-w-64`} />
          </Field>
        ) : null}
      </ActionForm>
      <div className="flex flex-wrap gap-2">
        <ActionButton
          action={toggleCustomFieldAction}
          fields={{ tenantId, fieldId: f.id, active: f.active ? "false" : "true" }}
          label={f.active ? "أرشفة (تختفي وتبقى قيمها)" : "إعادة التفعيل"}
          size="xs"
        />
        <ActionButton
          action={deleteCustomFieldAction}
          fields={{ tenantId, fieldId: f.id }}
          label={inDraft ? "إزالة من المسودة" : "حذف نهائي"}
          variant="danger"
          size="xs"
          confirm={
            inDraft
              ? `إزالة «${f.label}» من المسودة؟ عند النشر تُؤرشف الخانة إن كانت موجودة لدى العميل، وتبقى قيمها (${values}).`
              : `حذف الخانة «${f.label}» نهائياً مع ${values} قيمة مخزنة لهذا المتجر؟ لا يمكن التراجع.`
          }
        />
      </div>
    </li>
  );
}


/** مراجعة واحدة في سجل التغييرات: ما تغيّر، من غيّره، ومتى — مع التراجع. */
function RevisionItem({ tenantId, r, latest, seqOf }: { tenantId: string; r: CustomizationRevision; latest: boolean; seqOf: Map<string, number> }) {
  const shown = r.changes.slice(0, 6);
  const more = r.changes.slice(6);
  const from = r.restoredFrom ? seqOf.get(r.restoredFrom) : undefined;
  return (
    <li className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-ink-900/5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="ltr-value rounded-lg bg-ink-900 px-2 py-0.5 text-xs font-semibold text-white">#{r.seq}</span>
        <Badge tone={r.kind === "restore" ? "amber" : "sky"}>{REVISION_KIND_LABELS[r.kind]}</Badge>
        {from ? <span className="text-xs text-ink-500">من المراجعة #{from}</span> : null}
        {latest ? <Badge tone="emerald" dot>الحالية</Badge> : null}
        <span className="ms-auto text-xs text-ink-500">
          {stamp.format(r.createdAt)}
          {r.actor ? <> · <span dir="ltr" className="ltr-value">{r.actor}</span></> : null}
        </span>
      </div>
      <ul className="space-y-1 text-sm text-ink-700">
        {shown.map((c) => (
          <li key={c.id} className="flex gap-2">
            <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-500" />
            {c.text}
          </li>
        ))}
      </ul>
      {more.length > 0 ? (
        <details className="text-sm text-ink-600">
          <summary className="cursor-pointer text-brand-700">و{more.length} تغييرات أخرى</summary>
          <ul className="mt-1 space-y-1">
            {more.map((c) => (
              <li key={c.id}>{c.text}</li>
            ))}
          </ul>
        </details>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <ActionButton
          action={restoreRevisionAction}
          fields={{ tenantId, revisionId: r.id, point: "before" }}
          label={latest ? "تراجع عن هذا التغيير" : "الرجوع إلى ما قبل هذا التغيير"}
          size="xs"
          variant={latest ? "secondary" : "danger"}
          confirm={
            latest
              ? `التراجع عن المراجعة #${r.seq}؟ يُسجَّل التراجع نفسه كمراجعة جديدة، ولا تُحذف أي قيم مخزنة.`
              : `الرجوع إلى الحالة قبل المراجعة #${r.seq}؟ هذا يلغي أيضاً كل ما تغيّر بعدها. الخانات المخصصة التي أُضيفت لاحقاً تُؤرشف وتبقى قيمها.`
          }
        />
        {!latest ? (
          <ActionButton
            action={restoreRevisionAction}
            fields={{ tenantId, revisionId: r.id, point: "after" }}
            label="العودة إلى هذه النسخة"
            size="xs"
            confirm={`إعادة إعدادات المتجر كما كانت بعد المراجعة #${r.seq}؟`}
          />
        ) : null}
      </div>
    </li>
  );
}

/** شريط المسودة: ما سيتغيّر عند النشر، مع النشر والتجاهل — أو زر لبدء مسودة. */
function DraftBar({ tenantId, tenantName, draft }: { tenantId: string; tenantName: string; draft: AdminDraftView | null }) {
  if (!draft) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 text-sm shadow-card ring-1 ring-ink-900/[0.04]">
        <span className="text-ink-600">
          <span className="font-semibold text-ink-900">الحفظ فوري.</span> كل حفظ يصل إلى «{tenantName}» مباشرة. لتجهيز تعديلات كثيرة ومراجعتها قبل أن يراها العميل، ابدأ مسودة.
        </span>
        <ActionButton action={startDraftAction} fields={{ tenantId }} label="بدء مسودة" size="sm" />
      </div>
    );
  }
  const n = draft.changes.length;
  return (
    <section aria-label="مسودة غير منشورة" className="sticky top-16 z-10 space-y-3 rounded-2xl bg-amber-50 p-4 shadow-card ring-1 ring-amber-300/70">
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone="amber" dot>مسودة</Badge>
        <span className="text-sm font-semibold text-ink-900">
          {n === 0 ? "لا فرق عن إعدادات العميل الحالية بعد" : `${n} ${n === 1 ? "تغيير" : "تغييرات"} لم تصل إلى «${tenantName}» بعد`}
        </span>
        <span className="ms-auto flex flex-wrap gap-2">
          <ActionButton
            action={publishDraftAction}
            fields={{ tenantId }}
            label="نشر للعميل"
            size="sm"
            variant="primary"
            confirm={`نشر ${n} ${n === 1 ? "تغيير" : "تغييرات"} إلى «${tenantName}» الآن؟${draft.warnings.length > 0 ? ` انتبه: ${draft.warnings.length} تحذير على بيانات العميل (معروضة في الشريط).` : ""} يمكنك التراجع لاحقاً من تبويب «السجل».`}
          />
          <ActionButton action={discardDraftAction} fields={{ tenantId }} label="تجاهل المسودة" size="sm" variant="danger" confirm="تجاهل كل ما في المسودة؟ إعدادات العميل لن تتغير." />
        </span>
      </div>
      {draft.warnings.length > 0 ? (
        <div role="note" className="rounded-xl bg-white/70 p-3 text-sm text-amber-900 ring-1 ring-amber-300/70">
          <p className="font-semibold">أثر النشر على بيانات العميل</p>
          <ul className="mt-1 list-disc space-y-0.5 ps-5 text-xs">
            {draft.warnings.map((w) => (
              <li key={w.id}>{w.text}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {draft.liveMoved ? (
        <p className="text-xs text-amber-800">تنبيه: تغيّرت إعدادات العميل الحية منذ بدء المسودة (من مكان آخر). النشر يجعلها مطابقة للمسودة كما تراها أدناه.</p>
      ) : null}
      {n > 0 ? (
        <details className="text-sm text-ink-700">
          <summary className="cursor-pointer text-amber-900">ما سيتغيّر عند النشر</summary>
          <ul className="mt-2 space-y-1">
            {draft.changes.map((c) => (
              <li key={c.id} className="flex gap-2">
                <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-amber-500" />
                {c.text}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

function snapshotCounts(s: CustomizationSnapshot) {
  return {
    settings: s.settings.length,
    custom: s.customFields.filter((f) => f.active).length,
    locked: FEATURE_IDS.filter((f) => !featureOn(s, f)).length,
  };
}

/** قالب واحد: محتواه، مدى مناسبته لقطاعات المتجر، فروقه عن المتجر، وتطبيقه في مسودة. */
function TemplateCard({
  tenantId,
  tenantSectors,
  t,
  live,
  hasDraft,
}: {
  tenantId: string;
  tenantSectors: readonly string[];
  t: CustomizationTemplate;
  live: CustomizationSnapshot;
  hasDraft: boolean;
}) {
  const presets = [...new Set([...tenantSectors, ...t.sectors])].filter(isSectorId).map(getPreset);
  const contents = diffSnapshots(EMPTY_SNAPSHOT, t.snapshot, presets);
  const diff = diffSnapshots(live, t.snapshot, presets);
  const c = snapshotCounts(t.snapshot);
  const fits = t.sectors.length === 0 || t.sectors.some((s) => tenantSectors.includes(s));
  return (
    <li className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-ink-900/5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-ink-900">{t.name}</span>
        {t.sectors.filter(isSectorId).map((s) => (
          <Badge key={s}>{getPreset(s).nameAr}</Badge>
        ))}
        {fits ? <Badge tone="emerald" dot>يناسب قطاعات المتجر</Badge> : <Badge tone="amber" dot>قطاعات مختلفة: يُسقط ما لا يناسب</Badge>}
        <span className="ms-auto text-xs text-ink-500">
          {c.settings} خانة معدّلة · {c.custom} خانة مخصصة · {c.locked} ميزة مقفلة
        </span>
      </div>
      {t.description ? <p className="text-sm text-ink-600">{t.description}</p> : null}
      <details className="text-sm text-ink-700">
        <summary className="cursor-pointer text-brand-700">
          محتوى القالب ({contents.length}) · {diff.length === 0 ? "مطابق لهذا المتجر" : `${diff.length} فرق عن هذا المتجر`}
        </summary>
        <div className="mt-2 grid gap-3 md:grid-cols-2">
          <ul className="space-y-1">
            {contents.map((x) => (
              <li key={x.id}>• {x.text}</li>
            ))}
          </ul>
          {diff.length > 0 ? (
            <div>
              <p className="text-xs font-semibold text-ink-500">ما سيتغيّر في هذا المتجر</p>
              <ul className="mt-1 space-y-1">
                {diff.map((x) => (
                  <li key={x.id}>• {x.text}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </details>
      <div className="flex flex-wrap items-start gap-3">
        <ActionForm action={applyTemplateAction} submitLabel={hasDraft ? "استبدال المسودة بهذا القالب" : "تطبيق في مسودة"} resetOnSuccess={false} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="tenantId" value={tenantId} />
          <input type="hidden" name="templateId" value={t.id} />
          <label className="flex items-center gap-2 text-sm text-ink-600">
            <input type="checkbox" name="keepFeatures" className="accent-brand-500" /> إبقاء ميزات المتجر كما هي
          </label>
        </ActionForm>
        <details className="text-sm">
          <summary className="cursor-pointer text-ink-500">تعديل أو حذف</summary>
          <div className="mt-2 space-y-2">
            <ActionForm action={updateTemplateAction} submitLabel="حفظ" resetOnSuccess={false} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="templateId" value={t.id} />
              <Field label="الاسم">
                <input name="name" defaultValue={t.name} required maxLength={80} className={small} />
              </Field>
              <Field label="الوصف">
                <input name="description" defaultValue={t.description ?? ""} maxLength={300} className={`${small} min-w-64`} />
              </Field>
            </ActionForm>
            <ActionButton
              action={deleteTemplateAction}
              fields={{ templateId: t.id }}
              label="حذف القالب"
              variant="danger"
              size="xs"
              confirm={`حذف القالب «${t.name}»؟ المتاجر التي طُبّق عليها لا تتأثر.`}
            />
          </div>
        </details>
      </div>
    </li>
  );
}

async function TenantContent({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  await requireUser();
  if (!(await isPlatformAdmin())) return <Notice tone="danger" title="غير مصرح">هذه اللوحة لمالك المنصة فقط (PLATFORM_ADMIN_EMAILS).</Notice>;
  const { admin } = await getRuntime();
  if (!admin) return <Notice tone="warning">اتصال الإدارة غير مهيأ: اضبط MIGRATION_DATABASE_URL في الإنتاج.</Notice>;
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const sp = await searchParams;
  const tab: Tab = TABS.some((t) => t.id === sp.tab) ? (sp.tab as Tab) : "fields";
  const form: FormId = isFormId(sp.form) ? sp.form : "template";

  const tenants = await adminListTenantBriefs(admin);
  if (!tenants.some((t) => t.id === id)) notFound();
  const copyFrom = tab === "templates" && typeof sp.copyFrom === "string" && UUID_RE.test(sp.copyFrom) && sp.copyFrom !== id ? sp.copyFrom : null;
  const [view, liveDisabled, revisions, draft, templates, source] = await Promise.all([
    adminGetTenantCustomization(admin, id),
    adminTenantDisabledFeatures(admin, id),
    tab === "history" ? adminListRevisions(admin, id, 100) : Promise.resolve([] as CustomizationRevision[]),
    adminGetDraft(admin, id),
    tab === "templates" ? adminListTemplates(admin) : Promise.resolve([] as CustomizationTemplate[]),
    copyFrom && tenants.some((t) => t.id === copyFrom) ? adminSourceSnapshot(admin, copyFrom) : Promise.resolve(null),
  ]);
  const { tenant, valueCounts } = view;
  // في المسودة: كل ما يُعرض ويُعدَّل هو المسودة (الخانة المخصصة تُعرَّف بنموذجها/مفتاحها)
  const customization = draft ? customizationOf(draft.snapshot) : view.customization;
  const disabled = draft
    ? (Object.entries(draft.snapshot.features).filter(([, on]) => on === false).map(([f]) => f) as typeof liveDisabled)
    : liveDisabled;
  // عدد القيم المخزنة لكل خانة بالنموذج/المفتاح (يعمل للحي والمسودة)
  const valuesByKey = new Map(view.customization.customFields.map((f) => [`${f.form}/${f.key}`, valueCounts[f.id] ?? 0]));
  const presets = tenantPresets(tenant.sectors);
  const fields = resolveForm(form, presets, customization);
  const editable = fields.filter((f) => f.source !== "custom");
  const formSettings = customization.settings.filter((s) => s.form === form).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 shadow-card ring-1 ring-ink-900/[0.04]">
        <TenantPicker current={id} tenants={tenants} />
        <span className="flex flex-wrap gap-1.5 text-xs">
          <Badge tone="amber">{disabled.length} ميزة مقفلة</Badge>
          <Badge tone="sky">{customization.settings.length} خانة معدّلة</Badge>
          <Badge tone="violet">{customization.customFields.filter((f) => f.active).length} خانة مخصصة</Badge>
        </span>
      </div>

      <Notice tone="info" title={`كل ما تحفظه هنا يخص «${tenant.name}» وحده`}>
        بقية العملاء يبقون على الافتراضي. الخانات الهيكلية والمحاسبية ومحاور مصفوفة النسخ محمية من الإخفاء، والتحقق يجري على الخادم بالقواعد نفسها.
      </Notice>

      <DraftBar tenantId={id} tenantName={tenant.name} draft={draft} />

      <nav aria-label="أقسام التخصيص" className="flex flex-wrap gap-1 rounded-2xl bg-white p-1.5 shadow-card ring-1 ring-ink-900/[0.04]">
        {TABS.map((t) => (
          <SegLink key={t.id} href={tabHref(id, t.id, form)} active={tab === t.id}>
            {t.label}
          </SegLink>
        ))}
      </nav>

      {tab === "features" ? (
        <Card title="الميزات والوحدات" icon="shield" description="القفل يُخفي الميزة من واجهة هذا المتجر، والميزات ذات المستندات تُرفض أيضاً في قاعدة البيانات">
          <TenantFeatureToggles key={draft ? "draft" : "live"} tenantId={id} features={TOGGLES} disabled={disabled} action={setTenantFeatureDraftAwareAction} />
        </Card>
      ) : null}

      {tab === "templates" ? (
        <div className="grid gap-6 xl:grid-cols-[1fr_22rem] [&>*]:min-w-0">
          <Card title="قوالب التخصيص" icon="folder" description="إعدادات جاهزة تُطبَّق على متجر في مسودة: تراجع الفروق والتحذيرات ثم تنشر. القالب لا يربط المتاجر ببعضها.">
            {templates.length === 0 ? (
              <EmptyState icon="folder">لا قوالب بعد. احفظ إعدادات هذا المتجر كأول قالب من النموذج المجاور.</EmptyState>
            ) : (
              <ul className="space-y-3">
                {templates.map((t) => (
                  <TemplateCard key={t.id} tenantId={id} tenantSectors={tenant.sectors} t={t} live={draft?.live ?? view.snapshot} hasDraft={Boolean(draft)} />
                ))}
              </ul>
            )}
          </Card>
          <Card title="حفظ كقالب" icon="plus" description={`من إعدادات «${tenant.name}»`} className="xl:sticky xl:top-20 xl:self-start">
            <ActionForm action={saveTemplateAction} submitLabel="حفظ القالب">
              <input type="hidden" name="tenantId" value={id} />
              <Field label="اسم القالب">
                <input name="name" required maxLength={80} className={inputClass} placeholder="متجر ألبسة" />
              </Field>
              <Field label="الوصف (اختياري)">
                <input name="description" maxLength={300} className={inputClass} placeholder="مقاسات ولون إلزامي، بلا باركود" />
              </Field>
              {draft ? (
                <Field label="المصدر">
                  <select name="source" defaultValue="draft" className={inputClass}>
                    <option value="draft">المسودة الحالية</option>
                    <option value="live">إعدادات العميل الحية</option>
                  </select>
                </Field>
              ) : null}
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="replace" className="accent-brand-500" /> استبدال قالب بالاسم نفسه إن وُجد
              </label>
            </ActionForm>
          </Card>
          <Card title="النسخ من متجر آخر" icon="stores" description="انسخ إعدادات متجر عميل آخر إلى هذا المتجر: نسخ لا ربط، ولا تُنسخ أي قيم أو بيانات." className="xl:col-span-2">
            <form method="get" className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="tab" value="templates" />
              <Field label="المتجر المصدر">
                <select name="copyFrom" defaultValue={copyFrom ?? ""} className={inputClass} required>
                  <option value="" disabled>
                    اختر متجراً…
                  </option>
                  {tenants
                    .filter((t) => t.id !== id)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} — {t.slug} ({t.settings + t.customFields} تخصيص)
                      </option>
                    ))}
                </select>
              </Field>
              <button className={btn("secondary", "sm")}>معاينة الفروق</button>
            </form>
            {source && copyFrom ? (
              (() => {
                const presets = tenantPresets([...new Set([...tenant.sectors, ...source.sectors])]);
                const changes = diffSnapshots(draft?.live ?? view.snapshot, source.snapshot, presets);
                const from = tenants.find((t) => t.id === copyFrom);
                return (
                  <div className="mt-4 space-y-3 rounded-2xl bg-canvas p-4 ring-1 ring-ink-900/5">
                    <p className="text-sm font-semibold text-ink-900">
                      {changes.length === 0 ? `إعدادات «${from?.name}» مطابقة لهذا المتجر` : `${changes.length} فرق: ما سيتغيّر في «${tenant.name}» عند النسخ من «${from?.name}»`}
                    </p>
                    {changes.length > 0 ? (
                      <ul className="grid gap-1 text-sm text-ink-700 md:grid-cols-2">
                        {changes.map((c) => (
                          <li key={c.id}>• {c.text}</li>
                        ))}
                      </ul>
                    ) : null}
                    {changes.length > 0 ? (
                      <ActionForm action={copyFromTenantAction} submitLabel={draft ? "استبدال المسودة بهذه الإعدادات" : "نسخ إلى مسودة"} resetOnSuccess={false} className="flex flex-wrap items-center gap-3">
                        <input type="hidden" name="tenantId" value={id} />
                        <input type="hidden" name="sourceId" value={copyFrom} />
                        <label className="flex items-center gap-2 text-sm text-ink-600">
                          <input type="checkbox" name="keepFeatures" className="accent-brand-500" /> إبقاء ميزات هذا المتجر كما هي
                        </label>
                      </ActionForm>
                    ) : null}
                  </div>
                );
              })()
            ) : null}
          </Card>
        </div>
      ) : null}

      {tab === "history" ? (
        <Card title="سجل التغييرات" icon="history" description={`كل تعديل على تخصيص «${tenant.name}»: ماذا تغيّر، ومن غيّره، ومتى. التراجع يُسجَّل أيضاً ولا يمحو التاريخ.`}>
          {revisions.length === 0 ? (
            <EmptyState icon="history">لا تغييرات مسجلة لهذا المتجر بعد. أي حفظ في الخانات أو الميزات سيظهر هنا.</EmptyState>
          ) : (
            <ol className="space-y-3">
              {revisions.map((r, i) => (
                <RevisionItem key={r.id} tenantId={id} r={r} latest={i === 0} seqOf={new Map(revisions.map((x) => [x.id, x.seq]))} />
              ))}
            </ol>
          )}
        </Card>
      ) : null}

      {tab === "fields" || tab === "custom" ? (
        <nav aria-label="النموذج" className="flex flex-wrap gap-1">
          {FORM_IDS.map((f) => (
            <SegLink key={f} href={tabHref(id, tab, f)} active={form === f}>
              {FORM_LABELS[f]}
            </SegLink>
          ))}
        </nav>
      ) : null}

      {tab === "fields" ? (
        <div className="grid gap-6 xl:grid-cols-[1fr_20rem] [&>*]:min-w-0">
          <Card
            title={FORM_LABELS[form]}
            icon="clipboard"
            description="اترك التسمية فارغة للإبقاء على الافتراضي. الترتيب: الأصغر أولاً."
            action={
              formSettings > 0 ? (
                <ActionButton
                  action={resetFormSettingsAction}
                  fields={{ tenantId: id, form }}
                  label="إعادة للافتراضي"
                  variant="danger"
                  size="xs"
                  confirm={`إعادة ${FORM_LABELS[form]} إلى الافتراضي لـ «${tenant.name}»؟`}
                />
              ) : null
            }
          >
            <ActionForm action={saveFieldSettingsAction} submitLabel="حفظ لهذا المتجر" resetOnSuccess={false}>
              <input type="hidden" name="tenantId" value={id} />
              <input type="hidden" name="form" value={form} />
              <div className={table.wrap}>
                <table className={table.table}>
                  <thead className={table.head}>
                    <tr>
                      <th scope="col" className={table.th}>الخانة</th>
                      <th scope="col" className={table.th}>التسمية لهذا المتجر</th>
                      <th scope="col" className={table.th}>الترتيب</th>
                      <th scope="col" className={table.th}>الإلزام</th>
                      <th scope="col" className={`${table.th} text-center`}>إخفاء</th>
                    </tr>
                  </thead>
                  <tbody>
                    {editable.map((f) => (
                      <FieldRow key={f.id} f={f} />
                    ))}
                  </tbody>
                </table>
              </div>
            </ActionForm>
          </Card>
          <Card title={draft ? "معاينة المسودة" : "معاينة كما يراه العميل"} icon="search" description={draft ? "كما سيراه العميل بعد النشر" : "الخانات الظاهرة بترتيبها"} className="xl:sticky xl:top-20 xl:self-start">
            <FormPreview fields={fields} />
            <Link href={tabHref(id, "custom", form)} className={btn("secondary", "sm")}>
              إضافة خانة مخصصة لهذا النموذج
            </Link>
          </Card>
        </div>
      ) : null}

      {tab === "custom" ? (
        <div className="grid gap-6 xl:grid-cols-[1fr_22rem] [&>*]:min-w-0">
          <Card title={`الخانات المخصصة · ${FORM_LABELS[form]}`} icon="tag" description="تُحفظ قيمها في جدول مستقل مربوط بالسجل، دون أي تغيير في جداول الأصناف أو المحاسبة">
            {customization.customFields.filter((f) => f.form === form).length === 0 ? (
              <EmptyState icon="tag">لا خانات مخصصة لهذا النموذج بعد. أضف أول خانة من النموذج المجاور.</EmptyState>
            ) : (
              <ul className="space-y-3">
                {customization.customFields
                  .filter((f) => f.form === form)
                  .map((f) => (
                    <CustomFieldCard key={f.id} tenantId={id} f={f} values={valuesByKey.get(`${f.form}/${f.key}`) ?? 0} inDraft={Boolean(draft)} />
                  ))}
              </ul>
            )}
          </Card>
          <Card title="خانة جديدة" icon="plus" description={`لـ «${tenant.name}» فقط`} className="xl:sticky xl:top-20 xl:self-start">
            <ActionForm action={createCustomFieldAction} submitLabel="إضافة الخانة">
              <input type="hidden" name="tenantId" value={id} />
              <input type="hidden" name="form" value={form} />
              <Field label="التسمية (كما يراها العميل)">
                <input name="label" required maxLength={60} className={inputClass} placeholder="مرجع المورد" />
              </Field>
              <Field label="المفتاح (إنجليزي، ثابت)" hint="أحرف صغيرة وأرقام و_ ، مثل supplier_ref. لا يتغير بعد الإنشاء.">
                <input name="key" required pattern="[a-z][a-z0-9_]{1,40}" className={`${inputClass} ltr-value`} placeholder="supplier_ref" />
              </Field>
              <Field label="النوع" hint="النوع ثابت بعد الإنشاء حتى لا تفسد القيم المخزنة">
                <select name="type" defaultValue="text" className={inputClass}>
                  {CUSTOM_FIELD_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {CUSTOM_FIELD_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="خيارات القائمة (لنوع «قائمة اختيار» فقط)" hint="سطر لكل خيار: القيمة|التسمية">
                <textarea name="options" rows={3} className={inputClass} placeholder={"a|درجة أولى\nb|درجة ثانية"} />
              </Field>
              <Field label="الترتيب" hint="الخانات الأساسية 10–60، خصائص القطاع من 100">
                <input name="sortOrder" type="number" min={0} max={100000} defaultValue={1000} className={`${inputClass} ltr-value`} />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="required" className="accent-brand-500" /> مطلوب عند الإدخال
              </label>
            </ActionForm>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

export default function AdminTenantPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  return (
    <div className="space-y-6">
      <PageHeader
        icon="setup"
        title="تخصيص متجر"
        description="تحكم كامل في ميزات وخانات عميل واحد، دون أي أثر على بقية العملاء."
        actions={
          <>
            <Link href="/admin/tenants" className={btn("secondary", "sm")}>كل المتاجر</Link>
            <Link href="/admin" className={btn("secondary", "sm")}>إدارة المنصة</Link>
          </>
        }
      />
      <Suspense fallback={<Loading variant="list" />}>
        <TenantContent params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
