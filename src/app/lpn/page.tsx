import type { Metadata } from "next";
import { Suspense } from "react";
import { listStockableVariants } from "@/core/services/catalog";
import { listLocations } from "@/core/services/locations";
import { hasRole } from "@/core/services/memberships";
import { listLpns, listUoms, UOM_PRESETS } from "@/core/services/lpn";
import { addUomAction, createLpnAction, moveLpnAction } from "@/server/actions/enterprise";
import { getFeatures, requireStore } from "@/server/auth/session";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Code, DataTable, Qty, Stat, StatStrip, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { FeatureLocked, LocationSelect, VariantSelect } from "@/components/wms/common";

export const metadata: Metadata = { title: "الطبليات ووحدات القياس" };

async function LpnContent() {
  const ctx = await requireStore();
  const features = await getFeatures();
  if (!features.has("lpn") && !features.has("uom")) return <FeatureLocked feature="lpn" />;
  const [lpns, uoms, locations, variants] = await Promise.all([
    features.has("lpn") ? listLpns(ctx.db, ctx.tenant.id) : Promise.resolve([]),
    features.has("uom") ? listUoms(ctx.db, ctx.tenant.id) : Promise.resolve([]),
    listLocations(ctx.db, ctx.tenant.id),
    listStockableVariants(ctx.db, ctx.tenant.id),
  ]);
  const places = locations.filter((l) => !l.isVirtual && l.kind !== "container");
  const manager = hasRole(ctx.role, "manager");

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص الحاويات">
        <Stat icon="pallet" tone="brand" label="طبليات وكراتين" value={lpns.length} />
        <Stat icon="box" label="وحدات داخل الحاويات" value={lpns.reduce((n, l) => n + l.units, 0)} />
        <Stat icon="tag" label="وحدات قياس معرّفة" value={uoms.length} />
        <Stat icon="shield" tone="emerald" label="حاويات فارغة" value={lpns.filter((l) => l.units === 0).length} />
      </StatStrip>

      {features.has("lpn") ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem] [&>*]:min-w-0">
          <Card title="الحاويات (LPN)" icon="pallet" description="استلم إلى الحاوية كأي موقع؛ نقلها كاملة لا يحرك أرصدتها — يتغير مكانها فقط ويُسجَّل في التدقيق">
            {lpns.length === 0 ? (
              <EmptyState icon="pallet">لا طبليات بعد. أنشئ طبلية في منطقة الاستلام ثم استلم إليها.</EmptyState>
            ) : (
              <ul className="stagger grid gap-3 md:grid-cols-2">
                {lpns.map((l) => (
                  <li key={l.id} className="space-y-2 rounded-2xl bg-white p-3 ring-1 ring-ink-900/10">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="ltr-value truncate font-mono text-sm font-semibold">{l.code}</p>
                        <p className="text-xs text-ink-500">
                          {l.name} في <Code muted>{l.parentPath}</Code>
                        </p>
                      </div>
                      {l.onHold ? <Badge tone="rose" dot>محجورة</Badge> : l.units === 0 ? <Badge>فارغة</Badge> : <Badge tone="brand"><Qty value={l.units} /></Badge>}
                    </div>
                    {/* رسم الطبلية: طبقات بعدد الأصناف، العرض من الكمية النسبية */}
                    <div className="flex h-10 flex-col-reverse gap-px overflow-hidden rounded-md bg-ink-100 p-px" aria-hidden="true">
                      {l.contents.slice(0, 4).map((c, i) => (
                        <span key={i} className="meter-fill block flex-1 rounded-[3px] bg-gradient-to-l from-brand-300 to-brand-500 rtl:origin-right ltr:origin-left" style={{ transform: `scaleX(${l.units ? Math.max(0.15, c.quantity / l.units) : 0})` }} />
                      ))}
                    </div>
                    <ul className="space-y-0.5 text-xs">
                      {l.contents.map((c, i) => (
                        <li key={i} className="flex items-center gap-2">
                          <Code muted>{c.sku}</Code>
                          <span className="min-w-0 flex-1 truncate text-ink-600">{c.name}</span>
                          {c.lotCode ? <Badge tone="violet">{c.lotCode}</Badge> : null}
                          <Qty value={c.quantity} />
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <div className="space-y-6 lg:sticky lg:top-20 lg:self-start">
            <Card title="حاوية جديدة" icon="plus" description="رقم SSCC-18 عالمي يُطبع على ملصقها">
              <ActionForm action={createLpnAction} submitLabel="أنشئ الحاوية">
                <Field label="النوع">
                  <select name="type" defaultValue="pallet" className={inputClass}>
                    <option value="pallet">طبلية</option>
                    <option value="carton">كرتونة</option>
                  </select>
                </Field>
                <LocationSelect locations={places} name="parentLocationId" label="مكانها الآن" />
              </ActionForm>
            </Card>
            {lpns.length > 0 ? (
              <Card title="انقل حاوية كاملة" icon="arrow" description="مسح واحد بدل نقل كل صنف">
                <ActionForm action={moveLpnAction} submitLabel="انقل">
                  <Field label="الحاوية">
                    <select name="lpnId" required className={`${inputClass} ltr-value`}>
                      {lpns.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.code} — {l.parentPath}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <LocationSelect locations={places} name="toLocationId" label="إلى" />
                </ActionForm>
              </Card>
            ) : null}
          </div>
        </div>
      ) : null}

      {features.has("uom") ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem] [&>*]:min-w-0">
          <Card title="وحدات القياس" icon="tag" description="الدفتر يسجّل الوحدة الأساسية دائماً؛ مسح باركود الكرتون يضرب الكمية في معامله (في التشغيل الميداني وإشعارات ASN)">
            {uoms.length === 0 ? (
              <EmptyState icon="tag">لا وحدات بعد. عرّف كرتوناً من 24 حبة مثلاً.</EmptyState>
            ) : (
              <DataTable head={["الصنف", "الوحدة", "المعامل", "الباركود"]} label="وحدات القياس">
                {uoms.map((u) => (
                  <tr key={u.id} className={table.row}>
                    <td className={table.td}>
                      <Code muted>{u.sku}</Code>
                    </td>
                    <td className={table.td}>{u.label}</td>
                    <td className={`${table.td} ltr-value tabular-nums`}>× {u.factor}</td>
                    <td className={table.td}>{u.barcode ? <Code>{u.barcode}</Code> : "—"}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </Card>
          {manager ? (
            <Card title="وحدة جديدة" icon="plus" className="lg:sticky lg:top-20 lg:self-start">
              <ActionForm action={addUomAction} submitLabel="أضف الوحدة">
                <VariantSelect variants={variants} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="النوع">
                    <select name="uom" defaultValue="case" className={inputClass}>
                      {UOM_PRESETS.map((p) => (
                        <option key={p.uom} value={p.uom}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="الاسم الظاهر">
                    <input name="label" required defaultValue="كرتون" className={inputClass} />
                  </Field>
                  <Field label="كم حبة؟">
                    <input name="factor" required inputMode="decimal" placeholder="24" className={`${inputClass} ltr-value`} />
                  </Field>
                  <Field label="باركود الوحدة">
                    <input name="barcode" placeholder="GTIN-14" className={`${inputClass} ltr-value`} />
                  </Field>
                </div>
              </ActionForm>
            </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default function LpnPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="pallet" title="الطبليات ووحدات القياس" description="حاويات برقم SSCC تنتقل كاملة بمسح واحد، ووحدات حبة/علبة/كرتون/طبلية بمعامل تحويل وباركود." />
      <Suspense fallback={<Loading variant="split" />}>
        <LpnContent />
      </Suspense>
    </div>
  );
}
