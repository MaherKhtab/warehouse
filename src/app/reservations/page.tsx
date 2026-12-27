import type { Metadata } from "next";
import { Suspense } from "react";
import { listStockableVariants } from "@/core/services/catalog";
import { getAvailability, listReservations } from "@/core/services/controls";
import { getCustomValues, getTenantCustomization } from "@/core/services/customization";
import { createReservationAction, releaseReservationAction } from "@/server/actions/wms";
import { getFeatures, requireStore } from "@/server/auth/session";
import { CustomValueList } from "@/components/customization/CustomValueList";
import { DocumentFields } from "@/components/customization/DocumentFields";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Code, Qty, Stat, StatStrip, table, stackRows } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { FeatureLocked, VariantSelect, formatDate } from "@/components/wms/common";

export const metadata: Metadata = { title: "الحجوزات والمتاح" };

const STATUS = {
  active: { label: "نشط", tone: "brand" },
  fulfilled: { label: "مُستوفى", tone: "emerald" },
  released: { label: "مُلغى", tone: "neutral" },
} as const;

async function ReservationsContent() {
  const ctx = await requireStore();
  if (!(await getFeatures()).has("reservations")) return <FeatureLocked feature="reservations" />;
  const [availability, reservations, variants, customization] = await Promise.all([
    getAvailability(ctx.db, ctx.tenant.id),
    listReservations(ctx.db, ctx.tenant.id),
    listStockableVariants(ctx.db, ctx.tenant.id),
    getTenantCustomization(ctx.db, ctx.tenant.id),
  ]);
  const extra = customization.customFields.some((f) => f.form === "reservation" && f.active)
    ? await getCustomValues(ctx.db, ctx.tenant.id, "reservation", reservations.map((r) => r.id))
    : null;
  const active = reservations.filter((r) => r.status === "active");
  const sum = (f: (a: (typeof availability)[number]) => number) => availability.reduce((n, a) => n + f(a), 0);

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص المتاح">
        <Stat icon="box" label="الرصيد الفعلي" value={sum((a) => a.onHand)} />
        <Stat icon="shield" tone="violet" label="تحت الحجر" value={sum((a) => a.held)} />
        <Stat icon="tag" tone="brand" label="محجوز للطلبات" value={sum((a) => a.reserved)} hint={`${active.length} حجزاً نشطاً`} />
        <Stat icon="stock" tone="emerald" label="المتاح للبيع (ATP)" value={sum((a) => Math.max(a.atp, 0))} />
      </StatStrip>
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem] [&>*]:min-w-0">
        <Card title="المتاح لكل صنف" icon="stock" description="المتاح = الرصيد − المحجور − المحجوز. الصرف لغير الطلب المحجوز يُرفض في قاعدة البيانات">
          <div className={table.wrap}>
            <table className={`stack-table ${table.table}`}>
              <thead className={table.head}>
                <tr>
                  <th className={table.th}>الصنف</th>
                  <th className={`${table.th} text-end`}>الفعلي</th>
                  <th className={`${table.th} text-end`}>المحجور</th>
                  <th className={`${table.th} text-end`}>المحجوز</th>
                  <th className={`${table.th} text-end`}>المتاح</th>
                </tr>
              </thead>
              <tbody>
                {stackRows(availability.map((a) => (
                  <tr key={a.variantId} className={table.row}>
                    <td className={table.td}>
                      <Code>{a.sku}</Code> <span className="text-ink-700">{a.name}</span>
                    </td>
                    <td className={`${table.td} text-end`}><Qty value={a.onHand} /></td>
                    <td className={`${table.td} text-end text-violet-700`}>{a.held ? <Qty value={a.held} /> : "—"}</td>
                    <td className={`${table.td} text-end text-brand-600`}>{a.reserved ? <Qty value={a.reserved} /> : "—"}</td>
                    <td className={`${table.td} text-end font-semibold ${a.atp <= 0 ? "text-rose-700" : "text-emerald-700"}`}>
                      <Qty value={a.atp} />
                    </td>
                  </tr>
                )), ["الصنف", "الفعلي", "المحجور", "المحجوز", "المتاح"])}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="حجز لطلب" icon="plus" description="يُستهلك الحجز عند الصرف بنفس رقم الطلب أو اكتمال تجهيزه" className="lg:sticky lg:top-20 lg:self-start">
          <ActionForm action={createReservationAction} submitLabel="حجز">
            <VariantSelect variants={variants} />
            <Field label="الكمية">
              <input name="quantity" required inputMode="decimal" className={`${inputClass} ltr-value`} />
            </Field>
            <DocumentFields form="reservation" customization={customization} />
          </ActionForm>
        </Card>
      </div>
      <Card title="الحجوزات" icon="tag">
        {reservations.length === 0 ? (
          <EmptyState icon="tag">لا توجد حجوزات.</EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={`stack-table ${table.table}`}>
              <thead className={table.head}>
                <tr>
                  <th className={table.th}>الطلب</th>
                  <th className={table.th}>الصنف</th>
                  <th className={`${table.th} text-end`}>الكمية</th>
                  <th className={table.th}>العميل</th>
                  <th className={table.th}>الحالة</th>
                  <th className={table.th}><span className="sr-only">إجراء</span></th>
                </tr>
              </thead>
              <tbody>
                {stackRows(reservations.map((r) => (
                  <tr key={r.id} className={table.row}>
                    <td className={table.td}><Code>{r.orderRef}</Code></td>
                    <td className={table.td}><Code muted>{r.sku}</Code> {r.name}</td>
                    <td className={`${table.td} text-end font-semibold`}><Qty value={r.quantity} /></td>
                    <td className={`${table.td} text-ink-600`}>{r.customer ?? "—"} · {formatDate(r.createdAt)}{extra?.has(r.id) ? <CustomValueList form="reservation" fields={customization.customFields} values={extra.get(r.id)} /> : null}</td>
                    <td className={table.td}><Badge tone={STATUS[r.status].tone} dot>{STATUS[r.status].label}</Badge></td>
                    <td className={`${table.td} text-end`}>
                      {r.status === "active" ? <ActionButton action={releaseReservationAction} fields={{ reservationId: r.id }} label="إلغاء" variant="danger" size="xs" confirm="إلغاء الحجز وإعادة الكمية للمتاح؟" /> : null}
                    </td>
                  </tr>
                )), ["الطلب", "الصنف", "الكمية", "العميل", "الحالة", ""])}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function ReservationsPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="tag" title="الحجوزات والمتاح للبيع" description="احجز كميات لطلبات العملاء، واعرف المتاح الحقيقي بعد الحجر والحجز." />
      <Suspense fallback={<Loading variant="stock" />}>
        <ReservationsContent />
      </Suspense>
    </div>
  );
}
