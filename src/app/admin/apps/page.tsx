// التطبيقات: من هنا وحدها يُفتح دخول لزبون جديد — نسخة تطبيق بلا إنترنت أو حساب موقع — بتجربة مجانية.
import type { Metadata } from "next";
import { Suspense } from "react";
import { suggestPassword } from "@/core/suggest-password";
import { galleryFor } from "@/core/template-gallery";
import { requestTime } from "@/server/clock";
import { getAppCustomers, licenseRow } from "@/server/console-apps";
import { getConsole } from "@/server/console-page";
import { SITE_URL } from "@/server/site-url";
import { AccessDesk } from "@/components/console/AccessDesk";
import { Denied, PageFrame, PageSkeleton } from "@/components/console/frames";

export const metadata: Metadata = { title: "التطبيقات" };

async function Apps() {
  const access = await getConsole();
  if (!access.ok) return <Denied reason={access.reason} />;
  const now = requestTime();
  const licenses = await getAppCustomers();
  return (
    <PageFrame title="التطبيقات" about="كل تطبيق يعمل سبعة أيام تجربة، ثم لا يفتح إلا ببريد وكلمة مرور من هنا، وللمدة التي تقررها. ودخول المواقع يُفتح من هنا أيضاً.">
      <AccessDesk
        firstPassword={suggestPassword()}
        sites={access.sites.map((s) => ({ id: s.id, name: s.edition.name, trades: galleryFor(s.id).map(({ id, name }) => ({ id, name })) }))}
        links={{
          site: SITE_URL ?? null,
          shared: access.sites.some((s) => s.shared),
          apps: {
            warehouse: process.env.APP_DOWNLOAD_WAREHOUSE?.trim() || null,
            accounting: process.env.APP_DOWNLOAD_ACCOUNTING?.trim() || null,
            alhadi: process.env.APP_DOWNLOAD_ALHADI?.trim() || null,
          },
        }}
        licenses={licenses.map((l) => licenseRow(l, now))}
      />
    </PageFrame>
  );
}

export default function AppsPage() {
  return <Suspense fallback={<PageSkeleton />}><Apps /></Suspense>;
}
