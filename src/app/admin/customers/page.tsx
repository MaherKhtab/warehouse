// الحسابات: كل من سجّل على المواقع، ولو لم ينشئ متجراً بعد.
import type { Metadata } from "next";
import { Suspense } from "react";
import { dayMonth } from "@/core/customization-snapshot";
import { ago } from "@/core/console/when";
import { ROLE_LABELS, isMemberRole } from "@/core/roles";
import { perDatabase } from "@/core/services/console";
import { adminListCustomers } from "@/core/services/features";
import { requestTime } from "@/server/clock";
import { getConsole } from "@/server/console-page";
import { Denied, PageFrame, PageSkeleton } from "@/components/console/frames";

export const metadata: Metadata = { title: "الحسابات" };
type Search = Promise<Record<string, string | string[] | undefined>>;

async function Accounts({ searchParams }: { searchParams: Search }) {
  const access = await getConsole();
  if (!access.ok) return <Denied reason={access.reason} />;
  const lists = await Promise.all(perDatabase(access.sites).map(async (site) => (await adminListCustomers(site.admin).catch(() => [])).map((c) => ({ ...c, site }))));
  const all = lists.flat().sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const raw = (await searchParams).q;
  const q = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  const shown = q ? all.filter((c) => c.email.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)) : all;
  const now = new Date(requestTime());
  const idle = all.filter((c) => c.stores.length === 0).length;
  return (
    <PageFrame title="الحسابات" about={`${all.length} حساباً مسجلاً${idle ? `، منها ${idle} لم ينشئ متجراً بعد` : ""}.`}>
      <form method="get" role="search" className="kx-line">
        <input name="q" type="search" defaultValue={q} placeholder="ابحث باسم أو بريد" aria-label="ابحث في الحسابات" className="kx-input" />
        <button className="kx-btn sm">ابحث</button>
      </form>
      <section className="kx-panel" aria-label="الحسابات">
        {shown.length === 0 ? <div className="kx-empty"><p>{q ? `لا حساب يطابق «${q}».` : "لا حسابات بعد."}</p></div> : (
          <div className="kx-scroll">
            <table className="kx-table">
              <thead><tr><th>الاسم</th><th>البريد</th><th>متاجره</th><th>سجّل</th><th>آخر دخول</th></tr></thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={`${c.site.id}-${c.id}`}>
                    <td><b>{c.name}</b></td>
                    <td><a className="kx-link" dir="ltr" href={`mailto:${c.email}`}>{c.email}</a></td>
                    <td><span className="kx-picks">{c.stores.length ? c.stores.map((s, i) => <span key={i} className="kx-tag">{s.name}، {isMemberRole(s.role) ? ROLE_LABELS[s.role] : s.role}</span>) : <span className="kx-tag warn">بلا متجر</span>}</span></td>
                    <td data-l="سجّل">{dayMonth(c.createdAt)}</td>
                    <td data-l="آخر دخول">{c.lastSeenAt ? ago(c.lastSeenAt, now) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </PageFrame>
  );
}

export default function AccountsPage({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<PageSkeleton />}><Accounts searchParams={searchParams} /></Suspense>;
}
