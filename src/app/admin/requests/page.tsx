// دفتر الطلبات: ما طلبه الزبائن وليس في النظام بعد، مجمّعاً حسب الموضوع والأكثر طلباً أولاً.
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { counted } from "@/core/console/ops";
import { dayMonth } from "@/core/customization-snapshot";
import { listRequests, REQUEST_STATUS_LABELS, type RequestTopic } from "@/core/services/console";
import { getConsole } from "@/server/console-page";
import { Denied, PageFrame, PageSkeleton } from "@/components/console/frames";
import { customerHref } from "@/components/console/links";
import { RequestStatus } from "@/components/console/RequestStatus";

export const metadata: Metadata = { title: "الطلبات" };

function Topic({ t }: { t: RequestTopic }) {
  const waiting = t.customers.filter((c) => c.status === "open" || c.status === "planned");
  const planned = waiting.some((c) => c.status === "planned");
  return (
    <li className="kx-wish">
      <div>
        <b>{t.title}</b>
        {planned ? <span className="kx-tag gold">{REQUEST_STATUS_LABELS.planned}</span> : null}
        {waiting.length === 0 ? <span className="kx-tag">{REQUEST_STATUS_LABELS[t.customers[0]?.status ?? "done"]}</span> : null}
        <p>
          {counted(t.customers.length, "طلبه زبون واحد", "طلبه زبونان", "زبائن طلبوه", "زبوناً طلبوه")}، آخرهم {dayMonth(t.lastAt)}:{" "}
          {t.customers.map((c, i) => <span key={c.id}>{i ? "، " : ""}<Link className="kx-link" href={customerHref(c.ref, c.no)}>{c.no} — {c.name}</Link></span>)}
        </p>
      </div>
      {waiting.length ? <RequestStatus topic={t.topic} planned={planned} /> : null}
    </li>
  );
}

async function Requests() {
  const access = await getConsole();
  if (!access.ok) return <Denied reason={access.reason} />;
  const topics = await listRequests(access.sites);
  const open = topics.filter((t) => t.open > 0);
  const closed = topics.filter((t) => t.open === 0);
  return (
    <PageFrame title="الطلبات" about="ميزات طلبها زبائنك وليست في النظام بعد. الأكثر طلباً أولاً، فتعرف ماذا تبني.">
      <section className="kx-panel" aria-label="طلبات مفتوحة">
        {open.length ? <ul>{open.map((t) => <Topic key={t.topic} t={t} />)}</ul> : (
          <div className="kx-empty"><b>لا طلبات مفتوحة</b><p>حين تطلب لزبون ميزة غير موجودة، تعرض عليك المحادثة تسجيلها هنا.</p></div>
        )}
      </section>
      {closed.length ? <section className="kx-panel"><h2>انتهت</h2><ul>{closed.map((t) => <Topic key={t.topic} t={t} />)}</ul></section> : null}
    </PageFrame>
  );
}

export default function RequestsPage() {
  return <Suspense fallback={<PageSkeleton />}><Requests /></Suspense>;
}
