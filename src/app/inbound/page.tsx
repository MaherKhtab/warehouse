import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listStockableVariants } from "@/core/services/catalog";
import { listReceivingOrders, suggestPutaway, type ReceivingOrder } from "@/core/services/inbound";
import { listLocations } from "@/core/services/locations";
import { closeReceivingAction, createReceivingOrderAction, receiveLineAction } from "@/server/actions/wms";
import { getFeatures, requireStore } from "@/server/auth/session";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Code, Qty, Stat, StatStrip, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { FeatureLocked, LineRows, LocationSelect, formatDate } from "@/components/wms/common";

export const metadata: Metadata = { title: "الاستلام" };

type Search = Promise<Record<string, string | string[] | undefined>>;

function VarianceBadge({ variance, received }: { variance: number; received: number }) {
  if (received === 0) return <Badge>لم يصل</Badge>;
  if (variance === 0) return <Badge tone="emerald">مطابق</Badge>;
  return variance < 0 ? <Badge tone="amber">نقص {Math.abs(variance)}</Badge> : <Badge tone="sky">زيادة {variance}</Badge>;
}

async function OrderDetail({ order }: { order: ReceivingOrder }) {
  const ctx = await requireStore();
  const features = await getFeatures();
  const locations = (await listLocations(ctx.db, ctx.tenant.id)).map((l) => ({ id: l.id, path: l.path, name: l.name, isVirtual: l.isVirtual, onHold: l.onHold }));
  const suggestions = features.has("putaway")
    ? await Promise.all(order.lines.map((l) => suggestPutaway(ctx.db, ctx.tenant.id, { variantId: l.variantId, quantity: Math.max(l.expected - l.received, 1) })))
    : [];
  const progress = order.expected > 0 ? Math.min(order.received / order.expected, 1) : 0;

  return (
    <Card
      title={`أمر ${order.reference}`}
      icon="box"
      description={`${order.supplier ?? "بدون مورد"} · أُنشئ ${formatDate(order.createdAt)}`}
      id="order"
      className="ring-2 ring-brand-400/40"
      action={order.status === "open" ? <ActionButton action={closeReceivingAction} fields={{ orderId: order.id }} label="إغلاق الأمر" confirm="إغلاق أمر الاستلام؟ لن يقبل استلاماً بعده." /> : <Badge>مغلق</Badge>}
    >
      <div className="space-y-1.5">
        <div className="flex justify-between text-xs text-ink-500">
          <span>المستلم {order.received} من {order.expected}</span>
          <span className="ltr-value">{Math.round(progress * 100)}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-ink-100">
          <div className="meter-fill h-full rounded-full bg-gradient-to-l from-emerald-400 to-emerald-600 rtl:origin-right ltr:origin-left" style={{ transform: `scaleX(${progress})` }} />
        </div>
      </div>
      <ul className="-mx-5 divide-y divide-ink-900/5 border-t border-ink-900/5">
        {order.lines.map((l, i) => {
          const best = suggestions[i]?.[0];
          return (
            <li key={l.variantId} className="space-y-3 px-5 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <Code>{l.sku}</Code>
                <span className="font-medium text-ink-900">{l.name}</span>
                <span className="ms-auto flex items-center gap-2 text-sm">
                  <Qty value={l.received} className="font-semibold" /> / <Qty value={l.expected} />
                  <VarianceBadge variance={l.variance} received={l.received} />
                </span>
              </div>
              {suggestions[i] && suggestions[i].length > 0 ? (
                <p className="flex flex-wrap items-center gap-1.5 text-xs text-ink-600">
                  التسكين المقترح:
                  {suggestions[i].map((s, k) => (
                    <Badge key={s.locationId} tone={k === 0 ? "brand" : "neutral"}>
                      {s.path} {s.reason === "same_item" ? "· فيه الصنف" : s.free !== null ? `· متسع ${s.free}` : "· فارغ"}
                    </Badge>
                  ))}
                </p>
              ) : null}
              {order.status === "open" ? (
                <ActionForm action={receiveLineAction} submitLabel="استلام" className="grid gap-2 sm:grid-cols-[1fr_6rem_auto] sm:items-end [&>*]:min-w-0">
                  <input type="hidden" name="orderId" value={order.id} />
                  <input type="hidden" name="variantId" value={l.variantId} />
                  <LocationSelect locations={locations} defaultValue={best?.locationId ?? ""} label="إلى موقع" />
                  <Field label="الكمية">
                    <input name="quantity" required inputMode="decimal" defaultValue={l.variance < 0 ? String(-l.variance) : ""} className={`${inputClass} ltr-value`} />
                  </Field>
                  {l.trackLot ? (
                    <div className="grid gap-2 sm:col-span-3 sm:grid-cols-2">
                      <Field label="التشغيلة">
                        <input name="lotCode" required className={`${inputClass} ltr-value`} />
                      </Field>
                      <Field label="الصلاحية">
                        <input name="expiresOn" type="date" className={`${inputClass} ltr-value`} />
                      </Field>
                    </div>
                  ) : null}
                  {l.trackSerial ? (
                    <Field label="الرقم التسلسلي">
                      <input name="serialNumber" required className={`${inputClass} ltr-value`} />
                    </Field>
                  ) : null}
                </ActionForm>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

async function InboundContent({ searchParams }: { searchParams: Search }) {
  const ctx = await requireStore();
  const features = await getFeatures();
  if (!features.has("inbound")) return <FeatureLocked feature="inbound" />;
  const sp = await searchParams;
  const [orders, variants] = await Promise.all([listReceivingOrders(ctx.db, ctx.tenant.id), listStockableVariants(ctx.db, ctx.tenant.id)]);
  const selected = orders.find((o) => o.id === sp.id) ?? orders.find((o) => o.status === "open");
  const open = orders.filter((o) => o.status === "open");
  const shortLines = open.flatMap((o) => o.lines).filter((l) => l.variance < 0).length;

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص الاستلام">
        <Stat icon="box" label="أوامر مفتوحة" value={open.length} />
        <Stat icon="history" label="وحدات متوقعة" value={open.reduce((n, o) => n + o.expected, 0)} />
        <Stat icon="shield" tone="emerald" label="وحدات مستلمة" value={open.reduce((n, o) => n + o.received, 0)} />
        <Stat icon="tag" tone={shortLines ? "amber" : "emerald"} label="سطور ناقصة" value={shortLines} />
      </StatStrip>
      <div className="grid gap-6 lg:grid-cols-[1fr_24rem] [&>*]:min-w-0">
        <div className="space-y-6">
          {selected ? <OrderDetail order={selected} /> : null}
          <Card title="أوامر الاستلام" icon="history">
            {orders.length === 0 ? (
              <EmptyState icon="box">لا توجد أوامر بعد. أنشئ أول أمر من النموذج.</EmptyState>
            ) : (
              <div className={table.wrap}>
                <table className={table.table}>
                  <thead className={table.head}>
                    <tr>
                      <th className={table.th}>الأمر</th>
                      <th className={table.th}>المورد</th>
                      <th className={`${table.th} text-end`}>المستلم / المتوقع</th>
                      <th className={table.th}>الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((o) => (
                      <tr key={o.id} className={`${table.row} ${o.id === selected?.id ? "bg-brand-400/[0.06]" : ""}`}>
                        <td className={table.td}>
                          <Link href={`/inbound?id=${o.id}#order`} className="font-medium text-ink-900 underline-offset-2 hover:underline">
                            <Code>{o.reference}</Code>
                          </Link>
                        </td>
                        <td className={`${table.td} text-ink-600`}>{o.supplier ?? "—"}</td>
                        <td className={`${table.td} text-end`}>
                          <Qty value={o.received} /> / <Qty value={o.expected} />
                        </td>
                        <td className={table.td}>{o.status === "open" ? <Badge tone="sky" dot>مفتوح</Badge> : <Badge>مغلق</Badge>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
        <Card title="أمر استلام جديد" icon="plus" description="الكميات المتوقعة؛ الاستلام الفعلي يُقارن بها" className="lg:sticky lg:top-20 lg:self-start">
          <ActionForm action={createReceivingOrderAction} submitLabel="إنشاء الأمر">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="رقم الأمر">
                <input name="reference" required placeholder="PO-3001" className={`${inputClass} ltr-value`} />
              </Field>
              <Field label="تاريخ الوصول المتوقع">
                <input name="expectedOn" type="date" className={`${inputClass} ltr-value`} />
              </Field>
            </div>
            <Field label="المورد">
              <input name="supplier" className={inputClass} />
            </Field>
            <LineRows variants={variants} quantityLabel="المتوقع" />
          </ActionForm>
        </Card>
      </div>
    </div>
  );
}

export default function InboundPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <PageHeader icon="box" title="الاستلام والتسكين" description="أوامر الاستلام، مقارنة المتوقع بالمستلم، والتسكين المقترح للرف الأنسب." />
      <Suspense fallback={<Loading variant="stock" />}>
        <InboundContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
