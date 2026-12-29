// زبون تطبيق واحد: حالته وجهازه، ومدته ودخوله، وميزات تطبيقه، ورسالة إليه، وكل ما جرى على نسخته.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { appDaysLeft, appNo, appStatus } from "@/core/console/apps";
import { ago, clock, dayLabel } from "@/core/console/when";
import { featureOn, siteFeatures } from "@/core/customization-snapshot";
import { EDITIONS } from "@/core/editions";
import { FEATURES } from "@/core/features";
import { APP_NAMES } from "@/core/license/app-certificate";
import { appLicenseLog, findAppLicense } from "@/core/services/app-licenses";
import { requestTime } from "@/server/clock";
import { getConsole } from "@/server/console-page";
import { licenseRow } from "@/server/console-apps";
import { AppFeatures, AppNoticeForm } from "@/components/console/AppControls";
import { LicenseDesk } from "@/components/console/AccessDesk";
import { BackLink, Denied, PageFrame, PageSkeleton } from "@/components/console/frames";

export const metadata: Metadata = { title: "زبون تطبيق" };

const PLATFORM = { windows: "ويندوز", android: "أندرويد" } as const;

async function AppCustomer({ params }: { params: Promise<{ no: string }> }) {
  const access = await getConsole();
  if (!access.ok) return <Denied reason={access.reason} />;
  const { no } = await params;
  const at = requestTime();
  const l = /^\d{1,9}$/.test(no) ? await findAppLicense(access.sites[0]!.admin, Number(no), at) : null;
  if (!l) notFound();
  const log = await appLicenseLog(access.sites[0]!.admin, l.id);
  const now = new Date(at);
  const edition = EDITIONS[l.app];
  // الربط مع أنظمة خارجية والعمل دون اتصال لا معنى لمفتاحيهما على جهاز الزبون
  const ids = new Set<string>(siteFeatures(edition).filter((f) => f !== "api" && f !== "offline"));
  const features = FEATURES.filter((f) => ids.has(f.id)).map((f) => ({ id: f.id, label: f.label, group: f.group, description: f.description, on: featureOn({ features: l.features }, f.id, edition) }));
  const status = appStatus(l, at);
  const left = appDaysLeft(l, at);
  const facts: [string, string][] = [
    ["الحالة", status.text],
    ["الجهاز", l.deviceName ? `${l.deviceName}${l.platform ? ` (${PLATFORM[l.platform]})` : ""}` : "لا جهاز مرتبط الآن"],
    ["إصدار التطبيق", l.version ?? "غير معروف بعد"],
    ["آخر اتصال", l.lastSeenAt ? ago(l.lastSeenAt, now) : "لم يتصل بعد"],
    ...(left !== null ? [["الأيام المتبقية", String(left)] as [string, string]] : []),
  ];
  return (
    <PageFrame title={`${l.customerName}، ${l.storeName}`} about={`${APP_NAMES[l.app]}، زبون رقم ${appNo(l.no)}.`}>
      <BackLink href="/admin/apps" label="كل التطبيقات" always />
      <section className="kx-panel" aria-label="حالة النسخة">
        <h2>نسخته الآن <span className={`kx-tag ${status.tone}`}>{status.text}</span></h2>
        <div className="in"><dl className="kx-creds words">{facts.map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd><bdi>{v}</bdi></dd></div>)}</dl></div>
      </section>
      <LicenseDesk license={licenseRow(l, at)} />
      <section className="kx-panel" aria-label="رسالة إلى تطبيقه">
        <h2>رسالة إلى تطبيقه</h2>
        <AppNoticeForm key={l.notice ?? ""} id={l.id} notice={l.notice} />
      </section>
      <section className="kx-panel" aria-label="ميزات تطبيقه">
        <h2>ميزات تطبيقه <span className={`kx-tag ${l.delivered ? "ok" : "warn"}`}>{l.delivered ? "وصلت إلى جهازه" : "تنتظر اتصال جهازه"}</span></h2>
        <div className="in"><p className="kx-dim">التطبيق يعمل بلا إنترنت، فيصله ما تغيّره عند فتحه متصلاً، أو كل ست ساعات وهو مفتوح، أو حين يضغط صاحبه «تحقق الآن».</p></div>
      </section>
      <AppFeatures id={l.id} features={features} />
      <section className="kx-panel" aria-label="سجل النسخة">
        <h2>سجل النسخة</h2>
        {log.length ? <ul>{log.map((e) => <li key={e.id} className="kx-set"><div><b>{e.text}</b><p>{e.actor ? "أنت" : "من التطبيق"}، {dayLabel(e.at, now)} {clock(e.at)}</p></div></li>)}</ul> : <div className="kx-empty"><p>لا شيء بعد.</p></div>}
      </section>
    </PageFrame>
  );
}

export default function AppCustomerPage({ params }: { params: Promise<{ no: string }> }) {
  return <Suspense fallback={<PageSkeleton />}><AppCustomer params={params} /></Suspense>;
}
