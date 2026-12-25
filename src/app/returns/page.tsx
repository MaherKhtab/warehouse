import type { Metadata } from "next";
import { Suspense } from "react";
import { listStockableVariants } from "@/core/services/catalog";
import { getCustomValues, getTenantCustomization } from "@/core/services/customization";
import { listRmas } from "@/core/services/inbound";
import { listLocations } from "@/core/services/locations";
import { createRmaAction, processRmaLineAction } from "@/server/actions/wms";
import { getFeatures, requireStore } from "@/server/auth/session";
import { CustomValueList } from "@/components/customization/CustomValueList";
import { DocumentFields } from "@/components/customization/DocumentFields";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Code, Qty } from "@/components/ui/kit";
import { Card, EmptyState, Loading, Notice, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { FeatureLocked, LineRows, LocationSelect, formatDate } from "@/components/wms/common";

export const metadata: Metadata = { title: "المرتجعات" };

const DISPOSITION = {
  restock: { label: "مخزون صالح", tone: "emerald" },
  quarantine: { label: "حجر للفحص", tone: "violet" },
  scrap: { label: "تالف", tone: "rose" },
} as const;

async function ReturnsContent() {
  const ctx = await requireStore();
  if (!(await getFeatures()).has("returns")) return <FeatureLocked feature="returns" />;
  const [rmas, variants, all, customization] = await Promise.all([
    listRmas(ctx.db, ctx.tenant.id),
    listStockableVariants(ctx.db, ctx.tenant.id),
    listLocations(ctx.db, ctx.tenant.id),
    getTenantCustomization(ctx.db, ctx.tenant.id),
  ]);
  const extra = customization.customFields.some((f) => f.form === "rma" && f.active)
    ? await getCustomValues(ctx.db, ctx.tenant.id, "rma", rmas.map((r) => r.id))
    : null;
  const locations = all.map((l) => ({ id: l.id, path: l.path, name: l.name, isVirtual: l.isVirtual, onHold: l.onHold }));
  const sellable = locations.filter((l) => !l.onHold);
  const hasHoldLocation = locations.some((l) => !l.isVirtual && l.onHold);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_24rem] [&>*]:min-w-0">
      <div className="space-y-6">
        {!hasHoldLocation ? (
          <Notice tone="info" title="لا يوجد موقع حجر بعد">
            للفرز إلى «حجر» أو «تالف» ضع موقعاً تحت الحجر من صفحة «الحجر والسعة» (سبب يحتوي «تالف» لموقع التالف).
          </Notice>
        ) : null}
        {rmas.length === 0 ? (
          <Card>
            <EmptyState icon="history">لا توجد مرتجعات.</EmptyState>
          </Card>
        ) : (
          rmas.map((r) => (
            <Card
              key={r.id}
              title={`مرتجع ${r.reference}`}
              icon="history"
              description={`${r.customer ?? "عميل"} · ${r.reason ?? "بدون سبب"} · ${formatDate(r.createdAt)}`}
              action={r.status === "open" ? <Badge tone="sky" dot>بانتظار الفرز</Badge> : <Badge tone="emerald">مُغلق</Badge>}
            >
              {extra?.has(r.id) ? <CustomValueList form="rma" fields={customization.customFields} values={extra.get(r.id)} /> : null}
              <ul className="-mx-5 divide-y divide-ink-900/5 border-t border-ink-900/5">
                {r.lines.map((l) => (
                  <li key={l.id} className="space-y-3 px-5 py-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Code>{l.sku}</Code>
                      <span className="text-ink-800">{l.name}</span>
                      <span className="ms-auto flex items-center gap-2">
                        <Qty value={l.quantity} className="font-semibold" />
                        {l.disposition ? (
                          <span className="pop-in inline-block">
                            <Badge tone={DISPOSITION[l.disposition].tone}>
                              {DISPOSITION[l.disposition].label} → {l.locationPath}
                            </Badge>
                          </span>
                        ) : null}
                      </span>
                    </div>
                    {!l.disposition ? (
                      <ActionForm action={processRmaLineAction} submitLabel="فرز" className="grid gap-2 sm:grid-cols-[10rem_1fr_auto] sm:items-end [&>*]:min-w-0">
                        <input type="hidden" name="lineId" value={l.id} />
                        <Field label="الفرز">
                          <select name="disposition" required defaultValue="restock" className={inputClass}>
                            <option value="restock">إعادة للمخزون الصالح</option>
                            <option value="quarantine">حجر للفحص</option>
                            <option value="scrap">تالف</option>
                          </select>
                        </Field>
                        <LocationSelect locations={sellable} required={false} label="موقع الإرجاع (للصالح فقط)" />
                      </ActionForm>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Card>
          ))
        )}
      </div>
      <Card title="مرتجع جديد" icon="plus" description="يُسجَّل ثم يُفرز كل سطر: صالح / حجر / تالف" className="lg:sticky lg:top-20 lg:self-start">
        <ActionForm action={createRmaAction} submitLabel="تسجيل المرتجع">
          <DocumentFields form="rma" customization={customization} />
          <LineRows variants={variants} />
        </ActionForm>
      </Card>
    </div>
  );
}

export default function ReturnsPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="history" title="المرتجعات (RMA)" description="استقبال مرتجعات العملاء وفرزها: إعادة للمخزون الصالح، حجر للفحص، أو تالف معزول." />
      <Suspense fallback={<Loading variant="split" />}>
        <ReturnsContent />
      </Suspense>
    </div>
  );
}
