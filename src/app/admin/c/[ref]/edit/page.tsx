// التعديل اليدوي لزبون واحد (لما تفضّل رؤيته كله دفعة واحدة بدل الكلام). كل حفظ مقيّد بهذا الزبون وموقعه.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FORM_FEATURES, FORM_IDS, FORM_LABELS, isFormId, resolveForm, type FormId } from "@/core/customization";
import { customizationOf, dayMonth, featureOn, siteFeatures } from "@/core/customization-snapshot";
import { editionHasFeature } from "@/core/editions";
import { FEATURES } from "@/core/features";
import { adminGetDraft, adminGetTenantCustomization, adminListRevisions, tenantPresets } from "@/core/services/customization";
import { adminListTemplates, adminSourceSnapshot } from "@/core/services/customization-templates";
import { adminDeletePreview } from "@/core/services/tenant-delete";
import { requestTime } from "@/server/clock";
import { findCustomer, getConsole } from "@/server/console-page";
import { saveFieldSettingsAction } from "@/server/actions/customization";
import { CustomTab, DraftBar, HistoryTab, TemplatesTab, type EditTarget } from "@/components/console/edit";
import { DeleteStore } from "@/components/console/DeleteStore";
import { FeatureSwitches } from "@/components/console/FeatureSwitches";
import { FieldSettingsEditor } from "@/components/console/FieldSettingsEditor";
import { BackLink, Denied, PageSkeleton } from "@/components/console/frames";
import { customerHref } from "@/components/console/links";

export const metadata: Metadata = { title: "تعديل يدوي" };

const TABS = [
  { id: "features", label: "الميزات" },
  { id: "fields", label: "خانات النماذج" },
  { id: "custom", label: "الخانات المخصصة" },
  { id: "templates", label: "القوالب والنسخ" },
  { id: "history", label: "سجل التغييرات" },
  { id: "delete", label: "حذف المتجر" },
] as const;
type Tab = (typeof TABS)[number]["id"];
type Search = Promise<Record<string, string | string[] | undefined>>;

async function Edit({ params, searchParams }: { params: Promise<{ ref: string }>; searchParams: Search }) {
  const access = await getConsole();
  if (!access.ok) return <Denied reason={access.reason} />;
  const found = await findCustomer((await params).ref);
  if (!found) notFound();
  const { card, site, customers } = found;
  const sp = await searchParams;
  const tab: Tab = TABS.find((x) => x.id === sp.tab)?.id ?? "features";
  const { admin, edition } = site;
  const forms = FORM_IDS.filter((f) => !FORM_FEATURES[f] || editionHasFeature(edition, FORM_FEATURES[f]));
  const form: FormId = isFormId(sp.form) && forms.includes(sp.form) ? sp.form : "template";
  const id = card.tenantId;
  const others = customers.filter((c) => c.site === site.id && c.tenantId !== id);
  const copyFrom = tab === "templates" ? (others.find((c) => c.tenantId === sp.copyFrom)?.tenantId ?? null) : null;

  const [view, draft, revisions, templates, source, lost] = await Promise.all([
    adminGetTenantCustomization(admin, id),
    adminGetDraft(admin, id, edition),
    tab === "history" ? adminListRevisions(admin, id, 100) : [],
    tab === "templates" ? adminListTemplates(admin) : [],
    copyFrom ? adminSourceSnapshot(admin, copyFrom) : null,
    tab === "delete" ? adminDeletePreview(admin, id) : null,
  ]);
  // مع مسودة: كل ما يُعرض ويُعدَّل هو المسودة
  const snapshot = draft?.snapshot ?? view.snapshot;
  const customization = draft ? customizationOf(draft.snapshot) : view.customization;
  const values = new Map(view.customization.customFields.map((f) => [`${f.form}/${f.key}`, view.valueCounts[f.id] ?? 0]));
  const fields = resolveForm(form, tenantPresets(view.tenant.sectors), customization);
  const target: EditTarget = { site: site.id, tenantId: id, name: card.name, edition, sectors: view.tenant.sectors, ref: card.ref, many: access.sites.length > 1 };
  const base = `${customerHref(card.ref, card.no)}/edit`;
  const mine = new Set(siteFeatures(edition));

  return (
    <>
      <header className="kx-head">
        <BackLink href={customerHref(card.ref, card.no)} label="المحادثة" always />
        <span className="kx-no is-on">{card.no}</span>
        <div className="name">
          <h1>{card.name}</h1>
          <p>كل ما تحفظه هنا يخصه وحده</p>
        </div>
      </header>
      <nav className="kx-tabs" aria-label="أقسام التعديل">
        {TABS.map((x) => <Link key={x.id} href={`${base}?tab=${x.id}`} aria-current={tab === x.id ? "page" : undefined}>{x.label}</Link>)}
      </nav>
      <div className="kx-page">
        <div className="kx-wrap">
          {tab === "delete" ? null : <DraftBar t={target} draft={draft} />}
          {tab === "fields" || tab === "custom" ? (
            <nav className="kx-sites" aria-label="النموذج">
              {forms.map((f) => <Link key={f} href={`${base}?tab=${tab}&form=${f}`} aria-current={form === f ? "page" : undefined}>{FORM_LABELS[f]}</Link>)}
            </nav>
          ) : null}
          {tab === "features" ? (
            <FeatureSwitches
              site={site.id}
              tenantId={id}
              features={FEATURES.filter((f) => mine.has(f.id)).map((f) => {
                const at = snapshot.timers?.[f.id]?.at;
                return { id: f.id, label: f.label, group: f.group, description: f.description, on: featureOn(snapshot, f.id, edition), until: at ? dayMonth(at) : null };
              })}
            />
          ) : null}
          {tab === "fields" ? (
            <FieldSettingsEditor
              key={`${form}:${draft ? "draft" : "live"}:${JSON.stringify(fields.map((f) => [f.id, f.label, f.hidden, f.required, f.order]))}`}
              site={site.id}
              tenantId={id}
              form={form}
              formLabel={FORM_LABELS[form]}
              fields={fields}
              action={saveFieldSettingsAction}
              inDraft={Boolean(draft)}
            />
          ) : null}
          {tab === "custom" ? <CustomTab t={target} form={form} fields={customization.customFields.filter((f) => f.form === form)} values={values} inDraft={Boolean(draft)} /> : null}
          {tab === "templates" ? <TemplatesTab t={target} templates={templates} live={view.snapshot} hasDraft={Boolean(draft)} others={others} copyFrom={copyFrom} source={source} /> : null}
          {tab === "history" ? <HistoryTab t={target} revisions={revisions} now={new Date(requestTime())} /> : null}
          {lost ? (
            <DeleteStore
              site={site.id}
              tenantId={id}
              name={lost.name}
              lost={[
                { n: lost.products, label: "صنفاً" },
                { n: lost.movements, label: "حركة مخزون" },
                { n: lost.invoices, label: "فاتورة" },
                { n: lost.members, label: "عضواً" },
              ]}
            />
          ) : null}
        </div>
      </div>
    </>
  );
}

export default function EditCustomerPage(props: { params: Promise<{ ref: string }>; searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Edit {...props} />
    </Suspense>
  );
}
