// اشتراكات كل الزبائن: الأقرب انتهاءً أولاً. كل زر جملة تُعرض للموافقة وتُسجَّل في محادثة الزبون.
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { dayMonth } from "@/core/customization-snapshot";
import { ago } from "@/core/console/when";
import { appDaysLeft, appHref, appNo, appStatus } from "@/core/console/apps";
import { APP_NAMES } from "@/core/license/app-certificate";
import { perDatabase, type CustomerCard } from "@/core/services/console";
import { adminGetTrialSettings } from "@/core/services/trial";
import { trialAction, trialSettingsAction } from "@/server/actions/platform";
import { requestTime } from "@/server/clock";
import { getAppCustomers } from "@/server/console-apps";
import { getConsole, getConsoleCustomers } from "@/server/console-page";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";
import { Denied, PageFrame, PageSkeleton } from "@/components/console/frames";
import { customerHref, customerSlug } from "@/components/console/links";
import { SayButton } from "@/components/console/SayButton";

export const metadata: Metadata = { title: "الاشتراكات" };

function Actions({ c, many }: { c: CustomerCard; many: boolean }) {
  const active = c.status === "active";
  const trial = c.status === "trial";
  const say = (text: string, label: string, show: boolean, gold = false) => <SayButton say={text} target={c.ref} many={many} show={show} gold={gold}>{label}</SayButton>;
  return (
    <span className="kx-picks end">
      {say("جدّد اشتراكه", "جدّد", active, (c.daysLeft ?? 99) <= 5)}
      {say("فعّل اشتراكه", "فعّل اشتراكه", !active, !trial)}
      {say("مدّد تجربته أسبوع", "مدّد أسبوعاً", trial || c.status === "trial_ended")}
      {say("انهِ تجربته", "أنهِ التجربة", trial)}
      {say("وقّف اشتراكه", "أوقفه", active)}
      {active ? <ActionButton action={trialAction} fields={{ site: c.site, tenantId: c.tenantId, action: "back_to_trial" }} label="أعده إلى التجربة" size="xs" variant="ghost" confirm={`إعادة «${c.name}» إلى التجربة من اليوم؟`} /> : null}
    </span>
  );
}

async function Billing() {
  const access = await getConsole();
  if (!access.ok) return <Denied reason={access.reason} />;
  const [{ customers }, apps, trials] = await Promise.all([
    getConsoleCustomers(),
    getAppCustomers(),
    Promise.all(perDatabase(access.sites).map(async (s) => ({ site: s, trial: await adminGetTrialSettings(s.admin).catch(() => null) }))),
  ]);
  const at = requestTime();
  const now = new Date(at);
  const many = access.sites.length > 1;
  const rank = { bad: 0, warn: 1, ok: 2 } as const;
  const rows = [...customers].sort((a, b) => rank[a.tone] - rank[b.tone] || (a.daysLeft ?? 0) - (b.daysLeft ?? 0));
  const appRows = [...apps].map((l) => ({ l, s: appStatus(l, at), left: appDaysLeft(l, at) })).sort((a, b) => rank[a.s.tone] - rank[b.s.tone] || (a.left ?? 9999) - (b.left ?? 9999));
  return (
    <PageFrame title="الاشتراكات" about="من يحتاج تجديداً أو تفعيلاً أولاً. كل زر يعرض عليك الموعد الجديد قبل أن يُنفَّذ.">
      <section className="kx-panel" aria-label="اشتراكات الزبائن">
        {rows.length === 0 ? <div className="kx-empty"><p>لا زبائن بعد.</p></div> : (
          <div className="kx-scroll">
            <table className="kx-table">
              <thead><tr><th>الزبون</th><th>الحالة</th><th>ينتهي</th><th>آخر استعمال</th><th><span className="sr-only">إجراءات</span></th></tr></thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.ref} id={customerSlug(c.ref, c.no)}>
                    <td>
                      <Link href={customerHref(c.ref, c.no)} className="kx-who"><span className="kx-no">{c.no}</span><b>{c.name}</b>{many ? <span className="kx-tag">{c.siteName}</span> : null}</Link>
                    </td>
                    <td data-l="الحالة"><span className={`kx-tag ${c.tone}`}>{c.statusText}</span></td>
                    <td data-l="ينتهي">{c.endsAt ? dayMonth(c.endsAt) : "—"}</td>
                    <td data-l="آخر استعمال">{c.activeAt ? ago(c.activeAt, now) : "لم يبدأ"}</td>
                    <td><Actions c={c} many={many} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="kx-panel" aria-label="اشتراكات التطبيقات">
        <h2>التطبيقات</h2>
        {appRows.length === 0 ? <div className="kx-empty"><p>لا زبائن تطبيقات بعد.</p></div> : (
          <div className="kx-scroll">
            <table className="kx-table">
              <thead><tr><th>الزبون</th><th>الحالة</th><th>ينتهي</th><th>آخر اتصال</th><th><span className="sr-only">إجراءات</span></th></tr></thead>
              <tbody>
                {appRows.map(({ l, s }) => (
                  <tr key={l.id}>
                    <td><Link href={appHref(l.no)} className="kx-who"><span className="kx-no">{appNo(l.no)}</span><b>{l.storeName}</b><span className="kx-tag">{APP_NAMES[l.app]}</span></Link></td>
                    <td data-l="الحالة"><span className={`kx-tag ${s.tone}`}>{s.text}</span></td>
                    <td data-l="ينتهي">{l.permanent ? "دائمة" : l.expiresAt ? dayMonth(l.expiresAt) : "—"}</td>
                    <td data-l="آخر اتصال">{l.lastSeenAt ? ago(l.lastSeenAt, now) : "لم يتصل بعد"}</td>
                    <td><Link href={appHref(l.no)} className="kx-btn sm">جدّد أو أدر</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {trials.map(({ site, trial }) => trial ? (
        <section key={site.id} className="kx-panel">
          <h2>التجربة المجانية{trials.length > 1 ? ` في ${site.edition.name}` : ""}</h2>
          <div className="in">
            <p className="kx-dim">كل متجر جديد يبدأ بتجربة كاملة. حين تنتهي يُغلق عليه الموقع حتى تفعّله، وبياناته محفوظة.</p>
            <ActionForm action={trialSettingsAction} submitLabel="احفظ" resetOnSuccess={false} className="mt-3 flex flex-wrap items-end gap-4">
              <input type="hidden" name="site" value={site.id} />
              <Field label="مدتها بالأيام"><input name="days" type="number" lang="en" min={1} max={365} defaultValue={trial.days} className={`${inputClass} ltr-value w-28`} /></Field>
              <label className="kx-check"><input type="checkbox" name="enforced" defaultChecked={trial.enforced} />أغلق الموقع حين تنتهي</label>
            </ActionForm>
          </div>
        </section>
      ) : null)}
    </PageFrame>
  );
}

export default function BillingPage() {
  return <Suspense fallback={<PageSkeleton />}><Billing /></Suspense>;
}
