// التطبيقات: من هنا وحدها يُفتح دخول لزبون جديد — نسخة تطبيق بلا إنترنت أو حساب موقع — بتجربة مجانية ثلاثة أيام.
import type { Metadata } from "next";
import { Suspense } from "react";
import { ago } from "@/core/console/when";
import { dayMonth } from "@/core/customization-snapshot";
import { APP_NAMES } from "@/core/license/app-certificate";
import { listAppLicenses, type AppLicenseStatus } from "@/core/services/app-licenses";
import { suggestPassword } from "@/core/suggest-password";
import { requestTime } from "@/server/clock";
import { getConsole } from "@/server/console-page";
import { SITE_URL } from "@/server/site-url";
import { AccessDesk } from "@/components/console/AccessDesk";
import { Denied, PageFrame, PageSkeleton } from "@/components/console/frames";

export const metadata: Metadata = { title: "التطبيقات" };

const STATUS: Readonly<Record<AppLicenseStatus, { label: string; tone: string }>> = {
  waiting: { label: "لم تُستعمل بعد", tone: "" },
  trial: { label: "تجربة مجانية", tone: "gold" },
  active: { label: "مشترك", tone: "ok" },
  expired: { label: "انتهت", tone: "warn" },
  suspended: { label: "موقوفة", tone: "bad" },
};

async function Apps() {
  const access = await getConsole();
  if (!access.ok) return <Denied reason={access.reason} />;
  const now = requestTime();
  const licenses = await listAppLicenses(access.sites[0]!.admin, now);
  return (
    <PageFrame title="التطبيقات" about="كل تطبيق يعمل سبعة أيام تجربة، ثم لا يفتح إلا ببريد وكلمة مرور من هنا، وللمدة التي تقررها. ودخول المواقع يُفتح من هنا أيضاً.">
      <AccessDesk
        firstPassword={suggestPassword()}
        sites={access.sites.map((s) => ({ id: s.id, name: s.edition.name }))}
        links={{
          site: SITE_URL ?? null,
          shared: access.sites.some((s) => s.shared),
          warehouse: process.env.APP_DOWNLOAD_WAREHOUSE?.trim() || null,
          accounting: process.env.APP_DOWNLOAD_ACCOUNTING?.trim() || null,
        }}
        licenses={licenses.map((l) => ({
          id: l.id, app: APP_NAMES[l.app], name: l.customerName, store: l.storeName, email: l.email, whatsapp: l.whatsapp,
          status: STATUS[l.status].label, tone: STATUS[l.status].tone, started: l.started, suspended: l.status === "suspended",
          device: l.deviceName, templates: l.app === "accounting" ? l.templates : null,
          until: l.permanent ? "دائمة" : l.expiresAt ? `${l.status === "expired" ? "انتهت" : "حتى"} ${dayMonth(l.expiresAt)}` : `${l.days} يوماً من أول تفعيل`,
          seen: l.lastSeenAt ? ago(l.lastSeenAt, new Date(now)) : "—",
        }))}
      />
    </PageFrame>
  );
}

export default function AppsPage() {
  return <Suspense fallback={<PageSkeleton />}><Apps /></Suspense>;
}
