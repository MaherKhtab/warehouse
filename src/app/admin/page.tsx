// أول ما تفتح غرفة التحكم: من يحتاجك اليوم، وشريط الكلام لأي زبون، وقرص فيه كل زبون علامة بلون حالته.
import { Suspense } from "react";
import { appAttention, appHref, appNo, appStatus } from "@/core/console/apps";
import { ROOM_TIPS } from "@/core/console/tips";
import { fullDay } from "@/core/console/when";
import { APP_NAMES } from "@/core/license/app-certificate";
import type { AppLicense } from "@/core/services/app-licenses";
import { attention, type CustomerCard } from "@/core/services/console";
import { counted } from "@/core/console/ops";
import { requestTime } from "@/server/clock";
import { getAppCustomers } from "@/server/console-apps";
import { getConsole, getConsoleCustomers } from "@/server/console-page";
import { Conversation } from "@/components/console/Conversation";
import type { DialGroup } from "@/components/console/Dial";
import { Denied, TalkSkeleton } from "@/components/console/frames";
import { customerHref } from "@/components/console/links";

function statusGroups(customers: readonly CustomerCard[], apps: readonly AppLicense[], at: number): DialGroup[] {
  const pick = (title: string, test: (c: CustomerCard) => boolean, app: (l: AppLicense) => boolean, tone?: "warn" | "bad"): DialGroup => ({
    title,
    items: [
      ...customers.filter(test).map((c) => ({ id: c.ref, label: `${c.no} — ${c.name}`, on: true, note: c.statusText, tone, href: customerHref(c.ref, c.no) })),
      ...apps.filter(app).map((l) => ({ id: `app:${l.id}`, label: `${appNo(l.no)} — ${l.storeName} (${APP_NAMES[l.app]})`, on: true, note: appStatus(l, at).text, tone, href: appHref(l.no) })),
    ],
  });
  return [
    pick("مشترك", (c) => c.status === "active", (l) => l.status === "active" || l.status === "waiting"),
    pick("في التجربة", (c) => c.status === "trial", (l) => l.status === "trial", "warn"),
    pick("انتهت مدته", (c) => c.status === "trial_ended" || c.status === "expired", (l) => l.status === "expired", "bad"),
    pick("موقوف", (c) => c.status === "suspended", (l) => l.status === "suspended", "bad"),
  ];
}

async function Room() {
  const access = await getConsole();
  if (!access.ok) return <Denied reason={access.reason} />;
  const [{ customers }, apps] = await Promise.all([getConsoleCustomers(), getAppCustomers()]);
  const at = requestTime();
  const now = new Date(at);
  const rank = { bad: 0, warn: 1, info: 2 } as const;
  const needs = [...(await attention(access.sites, customers, now)), ...appAttention(apps, at)].sort((a, b) => rank[a.tone] - rank[b.tone]);
  const groups = statusGroups(customers, apps, at);
  const n = customers.length + apps.length;
  return (
    <Conversation
      site={null}
      many={access.sites.length > 1}
      head={
        <div>
          <h1>اليوم</h1>
          <p>{fullDay(now)}</p>
        </div>
      }
      needs={needs}
      tips={ROOM_TIPS}
      groups={groups}
      center={String(n)}
      caption={n === 1 ? "زبون" : n === 2 ? "زبونان" : n >= 3 && n <= 10 ? "زبائن" : "زبوناً"}
      dialLabel={`${counted(n, "زبون واحد", "زبونان", "زبائن", "زبوناً")}: ${groups.filter((g) => g.items.length).map((g) => `${g.items.length} ${g.title}`).join("، ")}`}
      sideTitle="كل الزبائن"
      sideNote="زبائن المواقع والتطبيقات، كل علامة زبون"
    />
  );
}

export default function ControlRoomPage() {
  return (
    <Suspense fallback={<TalkSkeleton />}>
      <Room />
    </Suspense>
  );
}
