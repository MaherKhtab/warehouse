import { count } from "@/lib/arabic";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { withTenant } from "@/core/db/tenant-context";
import { hasRole } from "@/core/services/memberships";
import { DEFAULT_GS1_PREFIX, listCarriers, listOutboundShipments, listPackingQueue, quoteOrder } from "@/core/services/outbound";
import { createCarrierAction, createShipmentAction, dispatchShipmentAction, setGs1PrefixAction } from "@/server/actions/enterprise";
import { getFeatures, requireStore } from "@/server/auth/session";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Code, DataTable, Stat, StatStrip, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, Notice, PageHeader } from "@/components/ui/layout";
import { btn, inputClass } from "@/components/ui/styles";
import { FeatureLocked, formatDate } from "@/components/wms/common";

export const metadata: Metadata = { title: "الشحن والنقل" };

const money = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

async function ShippingContent() {
  const ctx = await requireStore();
  if (!(await getFeatures()).has("shipping")) return <FeatureLocked feature="shipping" />;
  const manager = hasRole(ctx.role, "manager");
  const [carriers, shipments, queue, prefix] = await Promise.all([
    listCarriers(ctx.db, ctx.tenant.id),
    listOutboundShipments(ctx.db, ctx.tenant.id),
    listPackingQueue(ctx.db, ctx.tenant.id),
    withTenant(ctx.db, ctx.tenant.id, async (tx) => (await tx.query<{ p: string | null }>("SELECT settings ->> 'gs1_prefix' AS p FROM tenants WHERE id = $1", [ctx.tenant.id])).rows[0]?.p ?? null),
  ]);
  const ready = queue.filter((o) => o.packages.some((p) => p.status === "sealed"));
  const quotes = await Promise.all(ready.map(async (o) => ({ order: o, quotes: await quoteOrder(ctx.db, ctx.tenant.id, o.orderRef) })));
  const labelled = shipments.filter((s) => s.status === "labelled");

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص الشحن">
        <Stat icon="package" tone="brand" label="طلبات جاهزة للبوليصة" value={ready.length} />
        <Stat icon="truck" label="بوالص بانتظار المغادرة" value={labelled.length} />
        <Stat icon="shield" tone="emerald" label="شحنات غادرت" value={shipments.filter((s) => s.status === "dispatched").length} />
        <Stat icon="tag" label="شركات النقل" value={carriers.length} />
      </StatStrip>

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card title="جاهز للبوليصة" icon="package" description="الأسعار محسوبة على الوزن المحتسب: الأكبر بين الفعلي والحجمي (ط×ع×ر ÷ مقسوم الشركة)">
            {ready.length === 0 ? (
              <EmptyState icon="package">لا كراتين مغلقة تنتظر الشحن.</EmptyState>
            ) : carriers.length === 0 ? (
              <Notice tone="warning">أضف شركة نقل أولاً لمقارنة الأسعار.</Notice>
            ) : (
              <div className="space-y-5">
                {quotes.map(({ order, quotes: q }) => (
                  <div key={order.orderRef} className="space-y-3 rounded-xl bg-ink-50/60 p-3 ring-1 ring-ink-900/5">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      طلب <Code>{order.orderRef}</Code>
                      <span className="text-xs text-ink-500">مغلقة: {count(order.packages.filter((p) => p.status === "sealed").length, "carton")}</span>
                    </p>
                    <ul className="grid gap-2 sm:grid-cols-2">
                      {q.map((r, i) => (
                        <li key={r.carrierId} className={`pop-in flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm ring-1 ${i === 0 ? "bg-emerald-50 ring-emerald-600/20" : "bg-paper ring-ink-900/10"}`} style={{ animationDelay: `${i * 60}ms` }}>
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{r.name}</span>
                            <span className="text-xs text-ink-500">
                              <span className="ltr-value">{r.chargeableKg}</span> كغ محتسب · {r.transitDays} يوم
                            </span>
                          </span>
                          <span className="flex items-center gap-2">
                            {i === 0 ? <Badge tone="emerald">الأرخص</Badge> : null}
                            <span className="ltr-value font-semibold tabular-nums">{money(r.price)}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                    <ActionForm action={createShipmentAction} submitLabel="أصدر البوليصة" className="grid gap-2 sm:grid-cols-2 [&>*]:min-w-0">
                      <input type="hidden" name="orderRef" value={order.orderRef} />
                      <Field label="شركة النقل">
                        <select name="carrierId" defaultValue={q[0]?.carrierId} className={inputClass}>
                          {q.map((r) => (
                            <option key={r.carrierId} value={r.carrierId}>
                              {r.name} — {money(r.price)}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="المستلم">
                        <input name="name" required placeholder="اسم العميل" className={inputClass} />
                      </Field>
                      <Field label="المدينة">
                        <input name="city" className={inputClass} />
                      </Field>
                      <Field label="الهاتف">
                        <input name="phone" inputMode="tel" className={`${inputClass} ltr-value`} />
                      </Field>
                    </ActionForm>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="الشحنات الصادرة" icon="truck">
            {shipments.length === 0 ? (
              <EmptyState icon="truck">لا شحنات بعد.</EmptyState>
            ) : (
              <DataTable head={["البوليصة", "الطلب", "الناقل والتتبع", "الكراتين", "السعر", "الحالة", ""]} label="الشحنات الصادرة">
                {shipments.map((s) => (
                  <tr key={s.id} className={table.row}>
                    <td className={table.td}>
                      <Code>{s.reference}</Code>
                    </td>
                    <td className={table.td}>
                      <Code muted>{s.orderRef}</Code>
                    </td>
                    <td className={table.td}>
                      <span className="block text-xs text-ink-500">{s.carrier}</span>
                      {s.trackingUrl ? (
                        <a href={s.trackingUrl} target="_blank" rel="noreferrer" className="ltr-value font-mono text-xs text-sky-700 underline-offset-2 hover:underline">
                          {s.trackingNumber}
                        </a>
                      ) : (
                        <span className="ltr-value font-mono text-xs">{s.trackingNumber}</span>
                      )}
                    </td>
                    <td className={`${table.td} ltr-value tabular-nums`}>{s.packages.length}</td>
                    <td className={`${table.td} ltr-value tabular-nums`}>{money(s.rate)}</td>
                    <td className={table.td}>
                      {s.status === "dispatched" ? <Badge tone="emerald" dot>غادرت {formatDate(s.dispatchedAt)}</Badge> : <Badge tone="brand" dot>بوليصة جاهزة</Badge>}
                    </td>
                    <td className={`${table.td} whitespace-nowrap`}>
                      <span className="flex items-center gap-2">
                        <Link href={`/shipping/label/${s.id}`} className={btn("secondary", "xs")}>
                          الملصق
                        </Link>
                        {s.status === "labelled" ? <ActionButton action={dispatchShipmentAction} fields={{ shipmentId: s.id }} label="غادرت الرصيف" variant="primary" size="xs" /> : null}
                      </span>
                    </td>
                  </tr>
                ))}
              </DataTable>
            )}
          </Card>
        </div>

        <div className="space-y-6 lg:sticky lg:top-20 lg:self-start">
          <Card title="شركات النقل" icon="truck" description="جدول أسعار: أساسي + لكل كغ محتسب">
            <ul className="space-y-1.5 text-sm">
              {carriers.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <Code muted>{c.code}</Code>
                    <span className="truncate">{c.name}</span>
                  </span>
                  <span className="text-xs text-ink-500">
                    <span className="ltr-value">{money(c.baseRate)} + {money(c.perKg)}</span>/كغ
                  </span>
                </li>
              ))}
              {carriers.length === 0 ? <li className="text-ink-500">لا شركات بعد.</li> : null}
            </ul>
            {manager ? (
              <ActionForm action={createCarrierAction} submitLabel="أضف شركة نقل">
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                  <Field label="الرمز">
                    <input name="code" required placeholder="SMSA" className={`${inputClass} ltr-value uppercase`} />
                  </Field>
                  <Field label="الاسم">
                    <input name="name" required className={inputClass} />
                  </Field>
                  <Field label="أساسي">
                    <input name="baseRate" inputMode="decimal" placeholder="15" className={`${inputClass} ltr-value`} />
                  </Field>
                  <Field label="لكل كغ">
                    <input name="perKg" inputMode="decimal" placeholder="2.5" className={`${inputClass} ltr-value`} />
                  </Field>
                  <Field label="مقسوم الحجمي">
                    <input name="divisor" inputMode="numeric" placeholder="5000" className={`${inputClass} ltr-value`} />
                  </Field>
                  <Field label="أيام التوصيل">
                    <input name="transitDays" inputMode="numeric" placeholder="2" className={`${inputClass} ltr-value`} />
                  </Field>
                </div>
                <Field label="رابط التتبع" hint="{tracking} يُستبدل برقم التتبع">
                  <input name="trackingUrl" placeholder="https://carrier.example/track/{tracking}" className={`${inputClass} ltr-value`} />
                </Field>
              </ActionForm>
            ) : null}
          </Card>
          {hasRole(ctx.role, "owner") ? (
            <Card title="بادئة GS1" icon="labels" description="أرقام SSCC للكراتين والطبليات تُبنى منها">
              <p className="text-xs text-ink-500">
                الحالية: <Code>{prefix ?? `${DEFAULT_GS1_PREFIX} (مثال تجريبي)`}</Code>
              </p>
              <ActionForm action={setGs1PrefixAction} submitLabel="احفظ البادئة" className="flex flex-wrap items-end gap-2">
                <Field label="بادئة الشركة">
                  <input name="prefix" required inputMode="numeric" pattern="\d{6,10}" defaultValue={prefix ?? ""} className={`${inputClass} ltr-value`} />
                </Field>
              </ActionForm>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function ShippingPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="truck" title="الشحن وشركات النقل" description="قارن الأسعار، أصدر البوليصة برقم تتبع، اطبع ملصقات SSCC، وسجّل مغادرة الرصيف." />
      <Suspense fallback={<Loading variant="split" />}>
        <ShippingContent />
      </Suspense>
    </div>
  );
}
