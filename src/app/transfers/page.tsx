import { TERMS } from "@/core/edition";
import type { Metadata } from "next";
import { Suspense } from "react";
import { listStockableVariants } from "@/core/services/catalog";
import { listLocations } from "@/core/services/locations";
import { listShipments } from "@/core/services/operations";
import { receiveTransferAction, shipTransferAction } from "@/server/actions/wms";
import { getFeatures, requireStore } from "@/server/auth/session";
import { Icon } from "@/components/shell/icons";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Code, Qty, Stat, StatStrip } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { FeatureLocked, LocationSelect, VariantSelect, formatDate } from "@/components/wms/common";

export const metadata: Metadata = { title: "التحويلات" };

async function TransfersContent() {
  const ctx = await requireStore();
  if (!(await getFeatures()).has("transfers")) return <FeatureLocked feature="transfers" />;
  const [shipments, variants, all] = await Promise.all([
    listShipments(ctx.db, ctx.tenant.id),
    listStockableVariants(ctx.db, ctx.tenant.id),
    listLocations(ctx.db, ctx.tenant.id),
  ]);
  const locations = all.map((l) => ({ id: l.id, path: l.path, name: l.name, isVirtual: l.isVirtual, onHold: l.onHold }));
  const inTransit = shipments.filter((s) => s.status === "in_transit");

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص التحويلات">
        <Stat icon="arrow" tone="sky" label="شحنات في الطريق" value={inTransit.length} />
        <Stat icon="box" tone="sky" label="وحدات في الطريق" value={inTransit.reduce((n, s) => n + s.units, 0)} />
        <Stat icon="shield" tone="emerald" label="شحنات مستلمة" value={shipments.length - inTransit.length} />
        <Stat icon="locations" label={TERMS.sites} value={all.filter((l) => l.kind === "warehouse").length} />
      </StatStrip>
      <div className="grid gap-6 lg:grid-cols-[1fr_24rem] [&>*]:min-w-0">
        <div className="space-y-4">
          {shipments.length === 0 ? (
            <Card>
              <EmptyState icon="arrow">لا توجد شحنات بين {TERMS.theSites}.</EmptyState>
            </Card>
          ) : (
            shipments.map((s) => (
              <Card
                key={s.id}
                title={`شحنة ${s.reference}`}
                icon="arrow"
                description={`أُرسلت ${formatDate(s.shippedAt)}${s.receivedAt ? ` · استُلمت ${formatDate(s.receivedAt)}` : ""}`}
                className={s.status === "in_transit" ? "ring-2 ring-sky-400/40" : ""}
                action={
                  s.status === "in_transit" ? (
                    <ActionButton action={receiveTransferAction} fields={{ shipmentId: s.id }} label="تأكيد الاستلام" variant="primary" />
                  ) : (
                    <Badge tone="emerald" dot>مستلمة</Badge>
                  )
                }
              >
                {/* مسار الشحنة: المصدر → في الطريق → الوجهة */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {[...new Set(s.lines.map((l) => l.fromPath))].map((p) => (
                    <Code key={p}>{p}</Code>
                  ))}
                  <Icon name="arrow" className="size-4 text-ink-400 ltr:rotate-180" />
                  <Badge tone={s.status === "in_transit" ? "sky" : "neutral"} dot>
                    {s.status === "in_transit" ? "بضاعة في الطريق" : "وصلت"}
                  </Badge>
                  <Icon name="arrow" className="size-4 text-ink-400 ltr:rotate-180" />
                  <Code>{s.toPath}</Code>
                </div>
                <ul className="space-y-1.5 text-sm">
                  {s.lines.map((l, i) => (
                    <li key={i} className="flex items-center gap-2">
                      <Code muted>{l.sku}</Code>
                      <span className="text-ink-700">{l.name}</span>
                      {l.lotCode ? <Badge tone="violet">{l.lotCode}</Badge> : null}
                      <Qty value={l.quantity} className="ms-auto font-semibold" />
                    </li>
                  ))}
                </ul>
              </Card>
            ))
          )}
        </div>
        <Card title="إرسال شحنة" icon="plus" description="تخرج من المصدر إلى «بضاعة في الطريق» حتى تأكيد الاستلام في الوجهة" className="lg:sticky lg:top-20 lg:self-start">
          <ActionForm action={shipTransferAction} submitLabel="إرسال">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="رقم الشحنة">
                <input name="reference" required placeholder="TR-2001" className={`${inputClass} ltr-value`} />
              </Field>
              <LocationSelect locations={locations} name="toLocationId" label="الوجهة" />
            </div>
            {[0, 1].map((i) => (
              <fieldset key={i} className="space-y-2 rounded-xl bg-canvas/70 p-3 ring-1 ring-ink-900/5">
                <legend className="px-1 text-xs font-medium text-ink-600">السطر {i + 1}</legend>
                <VariantSelect variants={variants} required={i === 0} bare label={`الصنف ${i + 1}`} />
                <div className="grid gap-2 sm:grid-cols-[1fr_6rem] [&>*]:min-w-0">
                  <LocationSelect locations={locations} name="fromLocationId" required={i === 0} bare label={`من موقع ${i + 1}`} />
                  <input name="quantity" inputMode="decimal" required={i === 0} placeholder="الكمية" aria-label={`الكمية ${i + 1}`} className={`${inputClass} ltr-value`} />
                </div>
                <input name="lotCode" placeholder="التشغيلة (إن وجدت)" aria-label={`التشغيلة ${i + 1}`} className={`${inputClass} ltr-value`} />
              </fieldset>
            ))}
          </ActionForm>
        </Card>
      </div>
    </div>
  );
}

export default function TransfersPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="arrow" title={`التحويل بين ${TERMS.theSites}`} description={`إرسال البضاعة بين ${TERMS.theSites} وتتبعها «في الطريق» حتى تأكيد استلامها بالقيد المزدوج.`} />
      <Suspense fallback={<Loading variant="stock" />}>
        <TransfersContent />
      </Suspense>
    </div>
  );
}
