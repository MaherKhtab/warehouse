// قوالب الإعدادات في كل المواقع: محتواها، وتطبيقها على زبون (ببطاقة موافقة)، وتعديل اسمها أو حذفها.
import type { Metadata } from "next";
import Link from "next/link";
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
import { counted } from "@/core/console/ops";
import { visitReport, type VisitReport } from "@/core/services/gallery-visits";
import { zonedDay } from "@/core/time";
import { requestTime } from "@/server/clock";
import { visits } from "@/server/gallery-visits";
import { OwnerDevice } from "@/components/console/OwnerDevice";
import { CopyLink } from "@/components/console/CopyLink";
import { ApplyTemplate } from "@/components/console/ApplyTemplate";
import { Denied, PageFrame, PageSkeleton } from "@/components/console/frames";

export const metadata: Metadata = { title: "القوالب" };

const PERIODS = [[7, "7 أيام"], [30, "30 يوماً"]] as const;
const visitsCount = (n: number) => counted(n, "زيارة واحدة", "زيارتان", "زيارات", "زيارة");
const asksCount = (n: number) => counted(n, "طلب واحد", "طلبان", "طلبات", "طلباً");

/** أي المهن تفتحها الناس وتطلبها: لمن يقرر لأي مهنة يوجّه إعلانه. */
function Interest({ report, days }: { report: VisitReport; days: number }) {
  const seen = report.trades.filter((t) => t.views + t.asks > 0);
  const none = report.trades.filter((t) => t.views + t.asks === 0);
  const top = Math.max(1, ...seen.map((t) => t.views));
  return (
    <section className="kx-panel" aria-label="أي المهن تجذب الناس">
      <div className="kx-bar">
        <div>
          <h2>أي المهن تجذب الناس</h2>
          <p>{seen.length ? `في آخر ${PERIODS.find(([d]) => d === days)![1]}: ${visitsCount(report.views)} لصفحات المهن، ${report.asks ? `و${asksCount(report.asks)}` : "ولا طلبات بعد"}.` : "كل زيارة لصفحة مهنة تُحسب هنا، مرة لكل جهاز في اليوم. زياراتك من هذا الجهاز لا تُحسب."}</p>
        </div>
        <span className="kx-picks" role="group" aria-label="المدة">
          {PERIODS.map(([d, label]) => <Link key={d} href={`/admin/templates?days=${d}`} scroll={false} aria-current={d === days ? "true" : undefined} className={`kx-btn sm ${d === days ? "gold" : ""}`}>{label}</Link>)}
        </span>
      </div>
      {seen.length ? (
        <>
          <ol className="kx-rank">
            {seen.map((t) => (
              <li key={t.id}>
                <b>{t.name}</b>
                <i aria-hidden="true"><span style={{ inlineSize: `${Math.max(2, Math.round((t.views / top) * 100))}%` }} /></i>
                <span>{visitsCount(t.views)}{t.asks ? <em>{" "}{asksCount(t.asks)}</em> : null}</span>
              </li>
            ))}
          </ol>
          <p className="kx-rank-note">
            «طلب» = ضغط زر الطلب في صفحة المهنة. {report.index ? `وفتح صفحة كل المهن: ${visitsCount(report.index)}. ` : ""}{none.length ? `بلا زيارات بعد: ${none.map((t) => t.name).join("، ")}.` : ""}
          </p>
        </>
      ) : <div className="kx-empty"><b>لا زيارات بعد</b><p>انشر رابط القوالب أو أرسله لزبون، وتظهر هنا أكثر المهن جذباً.</p></div>}
    </section>
  );
}

type Search = Promise<Record<string, string | string[] | undefined>>;

async function Templates({ searchParams }: { searchParams: Search }) {
  const access = await getConsole();
  if (!access.ok) return <Denied reason={access.reason} />;
  const days = (await searchParams).days === "7" ? 7 : 30;
  const admin = access.sites[0]!.admin;
  // ما في ذاكرة الخادم يُكتب الآن: الأرقام أمامك حتى هذه اللحظة
  const interest = visits().flush().then(() => visitReport(admin, zonedDay(new Date(requestTime() - (days - 1) * 86_400_000)))).catch((error: unknown) => (console.error("visit report", error), null));
  const [{ customers }, report, lists] = await Promise.all([
    getConsoleCustomers(),
    interest,
    Promise.all(perDatabase(access.sites).map(async (site) => ({ site, templates: await adminListTemplates(site.admin).catch(() => []) }))),
  ]);
  const many = lists.length > 1;
  const link = (id = "") => `${GALLERY_URL}/${id ? `${id}/` : ""}`;
  const share = (id: string, name: string) => `https://wa.me/?text=${encodeURIComponent(`مرحباً، هذا نظام جاهز لـ«${name}». جرّب النموذج بنفسك:\n${link(id)}\n— فريق كايروس`)}`;
  const ready = GALLERY.filter((g) => access.sites.some((s) => g.sites.includes(s.id)));
  return (
    <PageFrame title="القوالب" about="إعدادات جاهزة تطبّقها على أي زبون. تطبيقها نسخ لا ربط: تعديل القالب لاحقاً لا يغيّر من طُبّق عليه.">
      <OwnerDevice />
      {report ? <Interest report={report} days={days} /> : null}
      <section className="kx-panel" aria-label="قوالب المهن الجاهزة">
        <div className="kx-bar">
          <div>
            <h2>قوالب المهن الجاهزة</h2>
            <p>أرسل الرابط للزبون ليجرّب نموذجه ويختار، ثم طبّق اختياره عليه من هنا.</p>
          </div>
          <span className="kx-picks">
            <a className="kx-btn sm" href={`${link()}?me`} target="_blank" rel="noopener">صفحة العرض</a>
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

export default function TemplatesPage({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<PageSkeleton />}><Templates searchParams={searchParams} /></Suspense>;
}
