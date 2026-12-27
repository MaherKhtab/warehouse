import type { Metadata } from "next";
import { Suspense } from "react";
import { listStockableVariants } from "@/core/services/catalog";
import { getOccupancy, listHolds } from "@/core/services/controls";
import { listLocations } from "@/core/services/locations";
import { hasRole } from "@/core/services/memberships";
import { createItemHoldAction, releaseItemHoldAction, setCapacityAction, setLocationHoldAction } from "@/server/actions/wms";
import { getFeatures, requireStore } from "@/server/auth/session";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Code, Qty, Stat, StatStrip, table, stackRows } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { FeatureLocked, LocationSelect, VariantSelect, formatDate } from "@/components/wms/common";

export const metadata: Metadata = { title: "الحجر والسعة" };

function OccupancyBar({ ratio }: { ratio: number | null }) {
  if (ratio === null) return <span className="text-xs text-ink-400">بلا سعة</span>;
  const pct = Math.round(ratio * 100);
  const tone = ratio >= 0.9 ? "bg-rose-500" : ratio >= 0.7 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <span className="flex items-center gap-2">
      <span className="h-2 w-28 overflow-hidden rounded-full bg-ink-100" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`الإشغال ${pct}%`}>
        <span className={`meter-fill block h-full rounded-full ${tone} rtl:origin-right ltr:origin-left`} style={{ transform: `scaleX(${Math.min(ratio, 1)})` }} />
      </span>
      <span className="ltr-value text-xs text-ink-600">{pct}%</span>
    </span>
  );
}

async function ControlsContent() {
  const ctx = await requireStore();
  const features = await getFeatures();
  if (!features.has("quarantine") && !features.has("capacity")) return <FeatureLocked feature="quarantine" />;
  const canManage = hasRole(ctx.role, "manager");
  const [holds, occupancy, variants, all] = await Promise.all([
    listHolds(ctx.db, ctx.tenant.id),
    getOccupancy(ctx.db, ctx.tenant.id),
    listStockableVariants(ctx.db, ctx.tenant.id),
    listLocations(ctx.db, ctx.tenant.id),
  ]);
  const locations = all.map((l) => ({ id: l.id, path: l.path, name: l.name, isVirtual: l.isVirtual, onHold: l.onHold }));
  const reasonOf = new Map(all.map((l) => [l.id, l.holdReason]));
  const full = occupancy.filter((o) => (o.ratio ?? 0) >= 0.9).length;

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص الضوابط">
        <Stat icon="shield" tone={holds.locations.length ? "violet" : "emerald"} label="مواقع محجورة" value={holds.locations.length} />
        <Stat icon="tag" tone={holds.items.length ? "violet" : "emerald"} label="أصناف/دفعات محجورة" value={holds.items.length} />
        <Stat icon="box" label="وحدات تحت الحجر" value={holds.locations.reduce((n, l) => n + l.units, 0) + holds.items.reduce((n, h) => n + h.units, 0)} />
        <Stat icon="locations" tone={full ? "rose" : "emerald"} label="مواقع ممتلئة ≥ 90%" value={full} />
      </StatStrip>

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem] [&>*]:min-w-0">
        <Card title="المواقع: الإشغال والحجر" icon="locations" description="الحجر يمنع الصرف والنقل من الموقع في قاعدة البيانات نفسها">
          <div className={table.wrap}>
            <table className={`stack-table ${table.table}`}>
              <thead className={table.head}>
                <tr>
                  <th className={table.th}>الموقع</th>
                  <th className={`${table.th} text-end`}>الكمية / السعة</th>
                  <th className={table.th}>الإشغال</th>
                  <th className={table.th}>الحالة</th>
                  {canManage ? <th className={table.th}><span className="sr-only">إجراءات</span></th> : null}
                </tr>
              </thead>
              <tbody>
                {stackRows(occupancy.map((o) => (
                  <tr key={o.locationId} className={`${table.row} ${o.onHold ? "bg-violet-50/50" : ""}`}>
                    <td className={table.td}>
                      <Code>{o.path}</Code>
                    </td>
                    <td className={`${table.td} text-end`}>
                      <Qty value={o.used} className="font-semibold" /> / {o.capacity === null ? "—" : <Qty value={o.capacity} />}
                    </td>
                    <td className={table.td}>{features.has("capacity") ? <OccupancyBar ratio={o.ratio} /> : "—"}</td>
                    <td className={table.td}>
                      {o.onHold ? <Badge tone="violet" dot>محجور · {reasonOf.get(o.locationId)}</Badge> : <Badge tone="emerald" dot>متاح</Badge>}
                    </td>
                    {canManage ? (
                      <td className={`${table.td} text-end`}>
                        {features.has("quarantine") ? (
                          o.onHold ? (
                            <ActionButton action={setLocationHoldAction} fields={{ locationId: o.locationId, onHold: "false" }} label="رفع الحجر" size="xs" />
                          ) : (
                            <ActionButton action={setLocationHoldAction} fields={{ locationId: o.locationId, onHold: "true", reason: "حجر يدوي للفحص" }} label="حجر" variant="danger" size="xs" confirm="وضع الموقع تحت الحجر؟ سيتوقف الصرف والنقل منه." />
                          )
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                )), ["الموقع", "الكمية / السعة", "الإشغال", "الحالة", ""])}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-6">
          {canManage && features.has("capacity") ? (
            <Card title="سعة موقع" icon="locations" description="بالوحدات؛ فارغ = بلا حد. التسكين المقترح يحترمها">
              <ActionForm action={setCapacityAction} submitLabel="حفظ السعة">
                <LocationSelect locations={locations} />
                <Field label="السعة القصوى">
                  <input name="capacity" inputMode="decimal" className={`${inputClass} ltr-value`} />
                </Field>
              </ActionForm>
            </Card>
          ) : null}
          {canManage && features.has("quarantine") ? (
            <Card title="حجر صنف أو دفعة" icon="shield" description="يمنع صرفه في كل المواقع (أو في موقع واحد إن حُدد)">
              <ActionForm action={createItemHoldAction} submitLabel="وضع تحت الحجر">
                <VariantSelect variants={variants} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="التشغيلة (اختياري)">
                    <input name="lotCode" className={`${inputClass} ltr-value`} />
                  </Field>
                  <LocationSelect locations={locations} required={false} label="موقع محدد (اختياري)" />
                </div>
                <Field label="السبب">
                  <input name="reason" required placeholder="شكوى جودة، استدعاء من المورد..." className={inputClass} />
                </Field>
              </ActionForm>
            </Card>
          ) : null}
        </div>
      </div>

      <Card title="الأصناف والدفعات المحجورة" icon="tag">
        {holds.items.length === 0 ? (
          <EmptyState icon="shield">لا توجد أصناف محجورة.</EmptyState>
        ) : (
          <ul className="-mx-5 divide-y divide-ink-900/5 border-t border-ink-900/5">
            {holds.items.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <Code>{h.sku}</Code>
                <span className="text-ink-800">{h.name}</span>
                {h.lotCode ? <Badge tone="violet">تشغيلة {h.lotCode}</Badge> : <Badge>كل الدفعات</Badge>}
                {h.locationPath ? <Badge>في {h.locationPath}</Badge> : null}
                <span className="text-xs text-ink-500">
                  {h.reason} · {formatDate(h.createdAt)} · <Qty value={h.units} /> وحدة
                </span>
                {canManage ? (
                  <span className="ms-auto">
                    <ActionButton action={releaseItemHoldAction} fields={{ holdId: h.id }} label="رفع الحجر" size="xs" />
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export default function ControlsPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="shield" title="الحجر والسعة" description="حجر المواقع والأصناف والدفعات لمنع صرفها، وسعة كل موقع ونسبة إشغاله." />
      <Suspense fallback={<Loading variant="stock" />}>
        <ControlsContent />
      </Suspense>
    </div>
  );
}
