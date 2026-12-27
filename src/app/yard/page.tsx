import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listReceivingOrders } from "@/core/services/inbound";
import { listLocations } from "@/core/services/locations";
import { hasRole } from "@/core/services/memberships";
import { listAppointments, listCrossDockOpportunities, listDockDoors, nextAppointmentStatuses, type AppointmentStatus } from "@/core/services/yard";
import { zoneLabel } from "@/lib/format";
import { formatZonedTime, WAREHOUSE_TZ, zonedDay, zonedMinutes, zonedToUtc } from "@/core/time";
import { advanceAppointmentAction, createDockDoorAction, crossDockAction, scheduleAppointmentAction } from "@/server/actions/enterprise";
import { requestTime } from "@/server/clock";
import { getFeatures, requireStore } from "@/server/auth/session";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Code, Qty, Stat, StatStrip, type Tone } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { btn, inputClass } from "@/components/ui/styles";
import { FeatureLocked, LocationSelect } from "@/components/wms/common";

export const metadata: Metadata = { title: "الأرصفة والشاحنات" };

const STATUS: Record<AppointmentStatus, { label: string; tone: Tone; bar: string }> = {
  scheduled: { label: "مجدولة", tone: "neutral", bar: "bg-ink-200 text-ink-800" },
  arrived: { label: "وصلت الساحة", tone: "sky", bar: "bg-sky-500 text-night" },
  at_door: { label: "على الرصيف", tone: "brand", bar: "bg-brand-400 text-night" },
  completed: { label: "انتهت", tone: "emerald", bar: "bg-emerald-500/80 text-white" },
  no_show: { label: "لم تحضر", tone: "rose", bar: "bg-rose-200 text-rose-900 line-through" },
};
const ACTION_LABEL: Record<AppointmentStatus, string> = { scheduled: "", arrived: "وصلت", at_door: "إلى الرصيف", completed: "انتهى التفريغ/التحميل", no_show: "لم تحضر" };

// نافذة اللوحة: اليوم كاملاً بتوقيت المستودع (المستودعات تعمل بورديات ليلية أيضاً)
const DAY_START = 0;
const DAY_END = 24 * 60;
const pct = (min: number) => Math.min(100, Math.max(0, ((min - DAY_START) / (DAY_END - DAY_START)) * 100));

type Search = Promise<Record<string, string | string[] | undefined>>;

async function YardContent({ searchParams }: { searchParams: Search }) {
  const ctx = await requireStore();
  const features = await getFeatures();
  if (!features.has("dock") && !features.has("cross_dock")) return <FeatureLocked feature="dock" />;
  const now = new Date(requestTime());
  const q = (await searchParams).day;
  const day = typeof q === "string" && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : zonedDay(now);
  const from = zonedToUtc(`${day}T00:00`) as Date;
  const to = new Date(from.getTime() + 86_400_000);
  const shift = (d: number) => zonedDay(new Date(from.getTime() + d * 86_400_000 + 12 * 3600_000));
  const [doors, appts, opps, orders, locations] = await Promise.all([
    listDockDoors(ctx.db, ctx.tenant.id),
    listAppointments(ctx.db, ctx.tenant.id, from, to),
    features.has("cross_dock") ? listCrossDockOpportunities(ctx.db, ctx.tenant.id) : Promise.resolve([]),
    listReceivingOrders(ctx.db, ctx.tenant.id),
    listLocations(ctx.db, ctx.tenant.id),
  ]);
  const isToday = day === zonedDay(now);
  const nowPct = pct(zonedMinutes(now));
  const manager = hasRole(ctx.role, "manager");
  const hours = Array.from({ length: (DAY_END - DAY_START) / 180 }, (_, i) => DAY_START / 60 + i * 3);

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص الساحة">
        <Stat icon="truck" tone="brand" label="مواعيد اليوم" value={appts.length} />
        <Stat icon="locations" label="على الرصيف الآن" value={appts.filter((a) => a.status === "at_door").length} />
        <Stat icon="history" tone={appts.some((a) => a.lateMinutes !== null && a.lateMinutes > 15) ? "amber" : "emerald"} label="وصلت متأخرة" value={appts.filter((a) => a.lateMinutes !== null && a.lateMinutes > 15).length} />
        <Stat icon="arrow" tone="violet" label="فرص عبور مباشر" value={opps.length} />
      </StatStrip>

      {features.has("dock") ? (
        <Card
          title={`لوحة الأرصفة · ${day}`}
          icon="truck"
          description={`ب${zoneLabel(WAREHOUSE_TZ)} · لا يُحجز رصيف لشاحنتين في الوقت نفسه`}
          action={
            <span className="flex gap-1.5">
              <Link href={`/yard?day=${shift(-1)}`} className={btn("secondary", "xs")}>
                السابق
              </Link>
              {!isToday ? (
                <Link href="/yard" className={btn("secondary", "xs")}>
                  اليوم
                </Link>
              ) : null}
              <Link href={`/yard?day=${shift(1)}`} className={btn("secondary", "xs")}>
                التالي
              </Link>
            </span>
          }
        >
          {doors.length === 0 ? (
            <EmptyState icon="truck">أضف رصيفاً أولاً.</EmptyState>
          ) : (
            <div className="relative -mx-5 overflow-x-auto px-5">
              <div className="min-w-[40rem] space-y-2">
                <div className="relative ms-24 h-5 text-[11px] text-ink-400" aria-hidden="true">
                  {hours.map((h) => (
                    <span key={h} className="absolute -translate-x-1/2 rtl:translate-x-1/2" style={{ insetInlineStart: `${pct(h * 60)}%` }}>
                      {String(h).padStart(2, "0")}:00
                    </span>
                  ))}
                </div>
                {doors.map((d) => {
                  const mine = appts.filter((a) => a.doorId === d.id);
                  return (
                    <div key={d.id} className="flex items-center gap-3">
                      <span className="w-21 shrink-0 truncate text-sm">
                        <Code>{d.code}</Code> <span className="text-xs text-ink-500">{d.direction === "inbound" ? "وارد" : d.direction === "outbound" ? "صادر" : "مزدوج"}</span>
                      </span>
                      <div className="relative h-11 flex-1 rounded-xl bg-[repeating-linear-gradient(90deg,var(--color-ink-50)_0_calc(12.5%-1px),var(--color-ink-100)_calc(12.5%-1px)_12.5%)] ring-1 ring-ink-900/5">
                        {isToday ? <span className="absolute inset-y-0 z-10 w-0.5 bg-rose-500" style={{ insetInlineStart: `${nowPct}%` }} aria-label="الآن" /> : null}
                        {mine.map((a, i) => {
                          const s = pct(zonedMinutes(a.startsAt));
                          const e = zonedDay(a.endsAt) !== day ? 100 : pct(zonedMinutes(a.endsAt));
                          const s0 = zonedDay(a.startsAt) !== day ? 0 : s;
                          return (
                            <span
                              key={a.id}
                              className={`pop-in absolute inset-y-1 flex min-w-0 items-center overflow-hidden rounded-lg px-2 text-[11px] font-medium shadow-sm ${STATUS[a.status].bar}`}
                              style={{ insetInlineStart: `${s0}%`, width: `${Math.max(e - s0, 2)}%`, animationDelay: `${i * 60}ms` }}
                              title={`${a.reference} · ${a.carrier ?? ""} · ${formatZonedTime(a.startsAt)}–${formatZonedTime(a.endsAt)} · ${STATUS[a.status].label}`}
                            >
                              <span data-clip className="truncate">{a.reference}</span>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {appts.length > 0 ? (
            <ul className="stagger space-y-2">
              {appts.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-paper px-3 py-2.5 ring-1 ring-ink-900/10">
                  <span className="ltr-value w-24 text-sm font-semibold tabular-nums">
                    {formatZonedTime(a.startsAt)}–{formatZonedTime(a.endsAt)}
                  </span>
                  <Code>{a.doorCode}</Code>
                  <span className="min-w-0 flex-1 truncate text-sm">
                    <span className="font-medium">{a.reference}</span> · {a.direction === "inbound" ? "وارد" : "صادر"} · {a.carrier ?? "—"} {a.vehicle ? <span className="ltr-value text-ink-500">({a.vehicle})</span> : null}
                    {a.linkedRef ? <span className="text-ink-500"> · {a.linkedRef}</span> : null}
                  </span>
                  <Badge tone={STATUS[a.status].tone} dot>
                    {STATUS[a.status].label}
                  </Badge>
                  {a.lateMinutes !== null && a.lateMinutes > 15 ? <Badge tone="amber">تأخر {a.lateMinutes} د</Badge> : null}
                  <span className="flex gap-1.5">
                    {nextAppointmentStatuses(a.status).map((s) => (
                      <ActionButton key={s} action={advanceAppointmentAction} fields={{ id: a.id, status: s }} label={ACTION_LABEL[s]} variant={s === "no_show" ? "ghost" : "primary"} size="xs" />
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        {features.has("dock") ? (
          <Card title="احجز موعداً" icon="plus" description="الوقت بتوقيت المستودع">
            {doors.length === 0 ? (
              <p className="text-sm text-ink-500">لا أرصفة بعد.</p>
            ) : (
              <ActionForm action={scheduleAppointmentAction} submitLabel="احجز الرصيف">
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="رقم الموعد">
                    <input name="reference" required placeholder="AP-3001" className={`${inputClass} ltr-value`} />
                  </Field>
                  <Field label="الرصيف">
                    <select name="doorId" required className={inputClass}>
                      {doors.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="الاتجاه">
                    <select name="direction" defaultValue="inbound" className={inputClass}>
                      <option value="inbound">وارد (تفريغ)</option>
                      <option value="outbound">صادر (تحميل)</option>
                    </select>
                  </Field>
                  <Field label="البداية">
                    <input name="startsAt" type="datetime-local" required defaultValue={`${day}T09:00`} className={`${inputClass} ltr-value`} />
                  </Field>
                  <Field label="المدة (دقيقة)">
                    <input name="duration" inputMode="numeric" defaultValue="60" className={`${inputClass} ltr-value`} />
                  </Field>
                  <Field label="الناقل">
                    <input name="carrier" className={inputClass} />
                  </Field>
                  <Field label="رقم المركبة">
                    <input name="vehicle" className={`${inputClass} ltr-value`} />
                  </Field>
                  <Field label="أمر الاستلام">
                    <select name="receivingOrderId" defaultValue="" className={inputClass}>
                      <option value="">—</option>
                      {orders
                        .filter((o) => o.status === "open")
                        .map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.reference}
                          </option>
                        ))}
                    </select>
                  </Field>
                </div>
              </ActionForm>
            )}
            {manager ? (
              <ActionForm action={createDockDoorAction} submitLabel="أضف رصيفاً" className="grid gap-2 border-t border-ink-900/5 pt-4 sm:grid-cols-3 sm:items-end [&>*]:min-w-0">
                <Field label="الرمز">
                  <input name="code" required placeholder="D3" className={`${inputClass} ltr-value`} />
                </Field>
                <Field label="الاسم">
                  <input name="name" required placeholder="رصيف 3" className={inputClass} />
                </Field>
                <Field label="الاتجاه">
                  <select name="direction" defaultValue="both" className={inputClass}>
                    <option value="both">مزدوج</option>
                    <option value="inbound">وارد</option>
                    <option value="outbound">صادر</option>
                  </select>
                </Field>
              </ActionForm>
            ) : null}
          </Card>
        ) : null}

        {features.has("cross_dock") ? (
          <Card title="العبور المباشر" icon="arrow" description="بضاعة قادمة لطلب ينتظرها: استلام وصرف فوري من منطقة التجهيز — بلا تخزين ولا تجهيز">
            {opps.length === 0 ? (
              <EmptyState icon="arrow">لا فرص الآن: لا أوامر استلام مفتوحة لأصناف محجوزة لطلبات لم تبدأ تجهيزها.</EmptyState>
            ) : (
              <ul className="space-y-3">
                {opps.map((o) => (
                  <li key={`${o.receivingOrderId}-${o.variantId}-${o.orderRef}`} className="space-y-2 rounded-xl bg-violet-50/50 p-3 ring-1 ring-violet-600/10">
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <Code>{o.receivingRef}</Code>
                      <span aria-hidden="true">←</span>
                      <Code>{o.orderRef}</Code>
                      <Code muted>{o.sku}</Code>
                      <span className="min-w-0 flex-1 truncate text-ink-600">{o.name}</span>
                      <Badge tone="violet">
                        حتى <Qty value={o.quantity} />
                      </Badge>
                    </p>
                    <ActionForm action={crossDockAction} submitLabel="اعبر الآن" className="grid gap-2 sm:grid-cols-[1fr_6rem] sm:items-end [&>*]:min-w-0">
                      <input type="hidden" name="receivingOrderId" value={o.receivingOrderId} />
                      <input type="hidden" name="variantId" value={o.variantId} />
                      <input type="hidden" name="orderRef" value={o.orderRef} />
                      <LocationSelect locations={locations.filter((l) => !l.isVirtual && l.kind !== "container")} name="stagingLocationId" label="منطقة التجهيز للشحن" />
                      <Field label="الكمية">
                        <input name="quantity" inputMode="decimal" defaultValue={o.quantity} className={`${inputClass} ltr-value`} />
                      </Field>
                      {o.trackLot ? (
                        <Field label="التشغيلة">
                          <input name="lotCode" required className={`${inputClass} ltr-value`} />
                        </Field>
                      ) : null}
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null}
      </div>
    </div>
  );
}

export default function YardPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <PageHeader icon="truck" title="الأرصفة ومواعيد الشاحنات" description="نافذة لكل شاحنة بلا تعارض، متابعة الوصول والتأخير، وعبور مباشر للوارد المطلوب." />
      <Suspense fallback={<Loading variant="split" />}>
        <YardContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
