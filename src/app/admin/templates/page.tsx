// قوالب الإعدادات في كل المواقع: محتواها، وتطبيقها على زبون (ببطاقة موافقة)، وتعديل اسمها أو حذفها.
import type { Metadata } from "next";
import { Suspense } from "react";
import { diffSnapshots, EMPTY_SNAPSHOT } from "@/core/customization-snapshot";
import { getPreset, isSectorId } from "@/core/presets";
import { perDatabase } from "@/core/services/console";
import { adminListTemplates } from "@/core/services/customization-templates";
import { deleteTemplateAction, updateTemplateAction } from "@/server/actions/customization";
import { getConsole, getConsoleCustomers } from "@/server/console-page";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";
import { GALLERY } from "@/core/template-gallery";
import { galleryMeta } from "@/components/gallery/meta";
import { GALLERY_URL } from "@/server/site-url";
import { CopyLink } from "@/components/console/CopyLink";
import { ApplyTemplate } from "@/components/console/ApplyTemplate";
import { Denied, PageFrame, PageSkeleton } from "@/components/console/frames";

export const metadata: Metadata = { title: "القوالب" };

async function Templates() {
  const access = await getConsole();
  if (!access.ok) return <Denied reason={access.reason} />;
  const [{ customers }, lists] = await Promise.all([
    getConsoleCustomers(),
    Promise.all(perDatabase(access.sites).map(async (site) => ({ site, templates: await adminListTemplates(site.admin).catch(() => []) }))),
  ]);
  const many = lists.length > 1;
  const link = (id = "") => `${GALLERY_URL}/${id ? `${id}/` : ""}`;
  const share = (id: string, name: string) => `https://wa.me/?text=${encodeURIComponent(`مرحباً، هذا نظام جاهز لـ«${name}». جرّب النموذج بنفسك:\n${link(id)}\n— فريق كايروس`)}`;
  const ready = GALLERY.filter((g) => access.sites.some((s) => g.sites.includes(s.id)));
  return (
    <PageFrame title="القوالب" about="إعدادات جاهزة تطبّقها على أي زبون. تطبيقها نسخ لا ربط: تعديل القالب لاحقاً لا يغيّر من طُبّق عليه.">
      <section className="kx-panel" aria-label="قوالب المهن الجاهزة">
        <div className="kx-bar">
          <div>
            <h2>قوالب المهن الجاهزة</h2>
            <p>أرسل الرابط للزبون ليجرّب نموذجه ويختار، ثم طبّق اختياره عليه من هنا.</p>
          </div>
          <span className="kx-picks">
            <a className="kx-btn sm" href={link()} target="_blank" rel="noopener">صفحة العرض</a>
            <CopyLink url={link()} label="انسخ رابطها" />
          </span>
        </div>
        <ul>
          {ready.map((g) => (
            <li key={g.id} className="kx-item">
              <details>
                <summary>
                  <b>{g.name}</b>
                  <span className="kx-dim">{g.about}</span>
                </summary>
                <div className="body">
                  {/* eslint-disable-next-line @next/next/no-img-element -- صورة ثابتة جاهزة بمقاسها، تُحمَّل عند فتح القالب فقط */}
                  <img className="kx-cover" src={galleryMeta(g).cover} alt={`صورة قالب ${g.name}`} width={1200} height={630} loading="lazy" />
                  <ul className="kx-changes">{g.gains.map((x) => <li key={x}>{x}</li>)}</ul>
                  <span className="kx-picks">
                    <a className="kx-btn sm" href={share(g.id, g.name)} target="_blank" rel="noopener noreferrer">أرسله لزبون على واتساب</a>
                    <CopyLink url={link(g.id)} label="انسخ رابطه" />
                    <a className="kx-btn sm" href={galleryMeta(g).cover} download={`كايروس - ${g.name}.jpg`}>نزّل صورته</a>
                  </span>
                  <ApplyTemplate name={g.name} many={access.sites.length > 1} customers={customers.filter((c) => g.sites.includes(c.site)).map(({ ref, no, name }) => ({ ref, no, name }))} />
                </div>
              </details>
            </li>
          ))}
        </ul>
      </section>
      {lists.map(({ site, templates }) => (
        <section key={site.id} className="kx-panel" aria-label={`قوالب ${site.edition.name}`}>
          <h2>{many ? `قوالبك في ${site.edition.name}` : "قوالبك"}</h2>
          {templates.length === 0 ? (
            <div className="kx-empty"><b>لم تحفظ قالباً خاصاً بعد</b><p>افتح زبوناً رتّبت نظامه كما تحب، ثم «عدّل يدوياً» ← «القوالب والنسخ» واحفظ إعداداته كقالب.</p></div>
          ) : (
            <ul>
              {templates.map((t) => {
                const sectors = t.sectors.filter(isSectorId);
                const contents = diffSnapshots(EMPTY_SNAPSHOT, t.snapshot, sectors.map(getPreset), site.edition);
                return (
                  <li key={t.id} className="kx-item">
                    <details>
                      <summary>
                        <b>{t.name}</b>
                        {sectors.map((s) => <span key={s} className="kx-tag">{getPreset(s).nameAr}</span>)}
                        <span className="end">{contents.length} في محتواه</span>
                      </summary>
                      <div className="body">
                        {t.description ? <p>{t.description}</p> : null}
                        <ul className="kx-changes">{contents.map((c) => <li key={c.id}>{c.text}</li>)}</ul>
                        <ApplyTemplate name={t.name} many={access.sites.length > 1} customers={customers.filter((c) => c.site === site.id || (site.shared && access.sites.some((s) => s.id === c.site))).map(({ ref, no, name }) => ({ ref, no, name }))} />
                        <ActionForm action={updateTemplateAction} submitLabel="احفظ" resetOnSuccess={false} className="flex flex-wrap items-end gap-3">
                          <input type="hidden" name="site" value={site.id} />
                          <input type="hidden" name="templateId" value={t.id} />
                          <Field label="الاسم"><input name="name" defaultValue={t.name} required maxLength={80} className={inputClass} /></Field>
                          <Field label="الوصف"><input name="description" defaultValue={t.description ?? ""} maxLength={300} className={inputClass} /></Field>
                        </ActionForm>
                        <ActionButton action={deleteTemplateAction} fields={{ site: site.id, templateId: t.id }} label="احذف القالب" variant="danger" size="sm" confirm={`حذف القالب «${t.name}»؟ من طُبّق عليه لا يتأثر.`} />
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
    </PageFrame>
  );
}

export default function TemplatesPage() {
  return <Suspense fallback={<PageSkeleton />}><Templates /></Suspense>;
}
