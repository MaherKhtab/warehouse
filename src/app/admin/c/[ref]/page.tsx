// محادثة زبون واحد: ما طلبته عنه وما نُفّذ، وشريط الكلام، وقرص نظامه. كل أمر هنا بلا اسم يخصه وحده.
import { count } from "@/lib/arabic";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { dayMonth, featureOn, siteFeatures } from "@/core/customization-snapshot";
import { customerTips } from "@/core/console/tips";
import { clock, dayLabel } from "@/core/console/when";
import { EDITION } from "@/core/edition";
import { FEATURES } from "@/core/features";
import { customerThread, featureTimers, type ThreadEntry } from "@/core/services/console";
import { openStoreAction } from "@/server/actions/view-store";
import { requestTime } from "@/server/clock";
import { findCustomer, getConsole } from "@/server/console-page";
import { Conversation } from "@/components/console/Conversation";
import type { DialGroup } from "@/components/console/Dial";
import { BackLink, Denied, TalkSkeleton } from "@/components/console/frames";
import { KxIcon } from "@/components/console/icons";
import { customerHref, customerSlug } from "@/components/console/links";
import type { ThreadLine } from "@/components/console/Past";

export const metadata: Metadata = { title: "محادثة زبون" };

/** جملة واحدة قد تنتج سطرين (إعدادات واشتراك): تُعرض مرة فوق أولهما. */
function threadLines(entries: readonly ThreadEntry[], now: Date): ThreadLine[] {
  return entries.map((e, i) => {
    const prev = entries[i - 1];
    const again = e.said !== null && prev?.said === e.said && Date.parse(e.at) - Date.parse(prev.at) < 60_000;
    return {
      id: e.id, day: dayLabel(e.at, now), time: clock(e.at), said: again ? null : e.said, text: e.text, details: e.details,
      label: e.said ? null : e.kindLabel, billing: e.kind === "billing", latest: e.latest,
    };
  });
}

async function Talk({ params }: { params: Promise<{ ref: string }> }) {
  const access = await getConsole();
  if (!access.ok) return <Denied reason={access.reason} />;
  const slug = (await params).ref;
  const found = await findCustomer(slug);
  if (!found) notFound();
  const { card, site } = found;
  if (slug !== customerSlug(card.ref, card.no)) redirect(customerHref(card.ref, card.no));

  const now = new Date(requestTime());
  const [entries, timers] = await Promise.all([customerThread(access.sites, card.ref, 60), featureTimers(site, card.tenantId)]);
  const mine = new Set(siteFeatures(site.edition));
  const on = (id: (typeof FEATURES)[number]["id"]) => featureOn({ features: card.features }, id, site.edition);
  const names = [...new Set(FEATURES.map((f) => f.group))];
  const groups: DialGroup[] = names.map((title) => ({
    title,
    items: FEATURES.filter((f) => f.group === title && mine.has(f.id)).map((f) => {
      const until = timers[f.id];
      return { id: f.id, label: f.label, on: on(f.id), note: on(f.id) ? (until ? `حتى ${dayMonth(until)}` : "مفعّلة") : "مقفلة" };
    }),
  }));
  const used = groups.filter((g) => g.items.length > 0);
  const edit = `${customerHref(card.ref, card.no)}/edit`;
  const fields = card.settings + card.customFields;

  return (
    <Conversation
      customer={{ ref: card.ref, site: card.site, no: card.no, name: card.name }}
      many={access.sites.length > 1}
      head={
        <>
          <BackLink href="/admin" label="كل الزبائن" />
          <span className="kx-no is-on">{card.no}</span>
          <div className="name">
            <h1>{card.name}</h1>
            <p>{card.statusText} · {card.featuresOn} ميزة من {card.featuresTotal}{access.sites.length > 1 ? ` · ${card.siteName}` : ""}</p>
          </div>
        </>
      }
      actions={
        <>
          {card.draft ? <Link className="kx-btn sm gold" href={edit}>مسودة لم تُنشر</Link> : null}
          {card.site === EDITION.id ? (
            <form action={openStoreAction}>
              <input type="hidden" name="ref" value={card.ref} />
              <button className="kx-btn sm" title="كما يراه صاحبه، للقراءة فقط" aria-label="افتح متجره للقراءة">
                <KxIcon name="store" />
                <span className="kx-hide-sm">افتح متجره للقراءة</span>
              </button>
            </form>
          ) : null}
        </>
      }
      lines={threadLines(entries, now)}
      tips={customerTips({ status: card.status, changed: entries.some((e) => e.latest), noAccounting: mine.has("accounting") && !on("accounting"), hasPhone: Boolean(card.whatsapp) })}
      groups={groups}
      center={String(card.no)}
      caption={`${card.featuresOn} من ${card.featuresTotal}`}
      dialLabel={`نظام ${card.name}: ${card.featuresOn} ميزة مفعّلة من ${card.featuresTotal}. ${used.map((g) => `${g.title} ${g.items.filter((x) => x.on).length} من ${g.items.length}`).join("، ")}`}
      sideTitle="نظامه الآن"
      sideNote={`${card.featuresTotal} ميزة في ${used.length} أقسام`}
      side={
        <nav className="kx-links" aria-label="التعديل اليدوي">
          <Link href={`${edit}?tab=features`}><KxIcon name="grid" />عدّل الميزات يدوياً<em className="num">{card.featuresOn}/{card.featuresTotal}</em></Link>
          <Link href={`${edit}?tab=fields`}><KxIcon name="form" />خانات النماذج<em>{fields ? `${fields} معدّلة` : "على الافتراضي"}</em></Link>
          <Link href={`${edit}?tab=history`}><KxIcon name="clock" />سجل التغييرات</Link>
          <Link href={`/admin/billing#${customerSlug(card.ref, card.no)}`}><KxIcon name="card" />الاشتراك<em>{card.daysLeft !== null ? count(card.daysLeft, "day") : card.statusText}</em></Link>
        </nav>
      }
    />
  );
}

export default function CustomerTalkPage({ params }: { params: Promise<{ ref: string }> }) {
  return (
    <Suspense fallback={<TalkSkeleton />}>
      <Talk params={params} />
    </Suspense>
  );
}
