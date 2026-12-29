// غرفة التحكم (مالك المنصة): إطارها الخاص بعرض الشاشة، بهوية «كايروس ليلي». الشريط هنا والصفحات بجانبه.
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { appHref, appNo, appStatus } from "@/core/console/apps";
import { ago } from "@/core/console/when";
import { APP_NAMES } from "@/core/license/app-certificate";
import { getStoreContext } from "@/server/auth/session";
import { requestTime } from "@/server/clock";
import { getAppCustomers } from "@/server/console-apps";
import { getConsole, getConsoleCustomers } from "@/server/console-page";
import { customerHref } from "@/components/console/links";
import { Rail } from "@/components/console/Rail";
import { RailSkeleton } from "@/components/console/frames";
import "./admin.css";

export const metadata: Metadata = { title: { default: "غرفة التحكم", template: "%s · غرفة التحكم" } };

async function RailData() {
  const access = await getConsole();
  if (!access.ok) return null;
  const [{ customers, sites }, store, apps] = await Promise.all([getConsoleCustomers(), getStoreContext(), getAppCustomers()]);
  const at = requestTime();
  const now = new Date(at);
  return (
    <Rail
      store={store && !store.viewing ? store.tenant.name : null}
      sites={sites}
      customers={[...customers.map((c) => {
        const urgent = c.tone === "bad" || (c.daysLeft !== null && c.daysLeft <= 5);
        return {
          ref: c.ref, site: c.site, no: String(c.no), href: customerHref(c.ref, c.no), name: c.name, tone: c.tone, status: c.statusText,
          owner: `${c.owner.name ?? ""} ${c.owner.email ?? ""}`,
          line: urgent ? c.statusText : (c.last?.text ?? c.statusText),
          when: ago(c.last?.at ?? c.createdAt, now),
        };
      }), ...apps.map((l) => {
        const s = appStatus(l, at);
        return {
          ref: `app:${l.id}`, site: "app" as const, no: appNo(l.no), href: appHref(l.no), name: l.storeName, tone: s.tone, status: s.text,
          owner: `${l.customerName} ${l.email ?? ""} ${l.whatsapp ?? ""} ${APP_NAMES[l.app]}`, line: `${APP_NAMES[l.app]} · ${s.text}`, when: ago(l.lastSeenAt ?? l.createdAt, now),
        };
      })]}
    />
  );
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="kx">
      <Suspense fallback={<RailSkeleton />}>
        <RailData />
      </Suspense>
      <div className="kx-main">{children}</div>
    </div>
  );
}
