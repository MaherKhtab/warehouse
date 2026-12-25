// غرفة التحكم (مالك المنصة): إطارها الخاص بعرض الشاشة، بهوية «كايروس ليلي». الشريط هنا والصفحات بجانبه.
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { ago } from "@/core/console/when";
import { getStoreContext } from "@/server/auth/session";
import { requestTime } from "@/server/clock";
import { getConsole, getConsoleCustomers } from "@/server/console-page";
import { Rail } from "@/components/console/Rail";
import { RailSkeleton } from "@/components/console/frames";
import "./admin.css";

export const metadata: Metadata = { title: { default: "غرفة التحكم", template: "%s · غرفة التحكم" } };

async function RailData() {
  const access = await getConsole();
  if (!access.ok) return null;
  const [{ customers, sites }, store] = await Promise.all([getConsoleCustomers(), getStoreContext()]);
  const now = new Date(requestTime());
  return (
    <Rail
      store={store && !store.viewing ? store.tenant.name : null}
      sites={sites}
      customers={customers.map((c) => {
        const urgent = c.tone === "bad" || (c.daysLeft !== null && c.daysLeft <= 5);
        return {
          ref: c.ref, site: c.site, no: c.no, name: c.name, tone: c.tone, status: c.statusText,
          owner: `${c.owner.name ?? ""} ${c.owner.email ?? ""}`,
          line: urgent ? c.statusText : (c.last?.text ?? c.statusText),
          when: ago(c.last?.at ?? c.createdAt, now),
        };
      })}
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
