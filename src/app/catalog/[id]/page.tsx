import { packIds } from "@/core/barcode/labels";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { More } from "@/components/ui/More";
import { SpecSheet } from "@/components/alhadi/SpecSheet";
import { ALHADI, EDITION, PLAIN } from "@/core/edition";
import { PRESETS } from "@/core/presets";
import { getTemplateDetail } from "@/core/services/catalog";
import { listKitCandidates, listKitComponents } from "@/core/services/kits";
import { getPriceFx } from "@/core/services/usd-pricing";
import { getStockOnHand } from "@/core/services/inventory";
import { listLocations } from "@/core/services/locations";
import { Icon } from "@/components/shell/icons";
import { Badge, Code, Qty, formatQty, stackRows, table } from "@/components/ui/kit";
import { KitPanel } from "@/components/kits/KitPanel";
import { AttributeList } from "@/components/catalog/AttributeList";
import { EditTemplate, EditVariant, RemoveTemplate } from "@/components/catalog/EditForms";
import { MatrixForm, ReorderPointForm, VariantForm } from "@/components/catalog/VariantForms";
import { Card, EmptyState, Loading, Notice } from "@/components/ui/layout";
import { requireStore } from "@/server/auth/session";
import { coreField, resolveForm } from "@/core/customization";
import { fieldsOfRecord, getCustomValues, getTenantCustomization } from "@/core/services/customization";
import { CustomValueList } from "@/components/customization/CustomValueList";
import { CustomValuesForm } from "@/components/customization/CustomValuesForm";
import { hasRole } from "@/core/services/memberships";
import { btn } from "@/components/ui/styles";

export const metadata: Metadata = { title: "تفاصيل الصنف" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Folded({ fold, label, children }: { fold: boolean; label: string; children: ReactNode }) {
  return fold ? <More card label={label}>{children}</More> : children;
}

async function TemplateContent({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireStore();
  const tenant = ctx.tenant;
  const canManage = hasRole(ctx.role, "manager");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  // RLS: قالب متجر آخر يعيد null تماماً كغير الموجود
  const detail = await getTemplateDetail(ctx.db, tenant.id, id);
  if (!detail) notFound();

  const { template: t, variants } = detail;
  const preset = PRESETS[t.sector];
  const term = preset.terminology;

  // بيانات الأطقم تُحمّل فقط لقوالب الأطقم
  const [kitData, onHand, customization, templateValues, variantValues, fx] = await Promise.all([
    t.isKit
      ? Promise.all([
          Promise.all(variants.map((v) => listKitComponents(ctx.db, tenant.id, v.id))),
          listKitCandidates(ctx.db, tenant.id),
          listLocations(ctx.db, tenant.id),
        ])
      : Promise.resolve(null),
    getStockOnHand(ctx.db, tenant.id),
    getTenantCustomization(ctx.db, tenant.id),
    getCustomValues(ctx.db, tenant.id, "template", [t.id]),
    getCustomValues(ctx.db, tenant.id, "variant", variants.map((v) => v.id)),
    getPriceFx(ctx.db, tenant.id),
  ]);
  // تسميات وإخفاء أعمدة هذا المتجر (تخصيص مالك المنصة)
  const vForm = resolveForm("variant", [preset], customization);
  const tForm = resolveForm("template", [preset], customization);
  const vLabel = (key: string, fallback: string) => {
    const f = coreField(vForm, key);
    return f && f.label !== f.defaultLabel ? f.label : fallback;
  };
  const vShown = (key: string) => !coreField(vForm, key)?.hidden;
  const tBasePrice = coreField(tForm, "base_price");
  const hasTemplateFields = customization.customFields.some((f) => f.form === "template" && f.active);
  const hasVariantFields = customization.customFields.some((f) => f.form === "variant" && f.active);
  const qtyOf = new Map<string, number>();
  for (const r of onHand) qtyOf.set(r.variantId, (qtyOf.get(r.variantId) ?? 0) + Number(r.quantity));
  const totalQty = variants.reduce((n, v) => n + (qtyOf.get(v.id) ?? 0), 0);
  const unit = preset.units.find((u) => u.id === t.unit)?.label ?? t.unit;
  const columns = [
    vLabel("sku", term.sku),
    ...(vShown("barcode") ? [vLabel("barcode", "الباركود")] : []),
    vLabel("price", "السعر"),
    "الرصيد",
    ...(vShown("reorder_point") ? [vLabel("reorder_point", "حد إعادة الطلب")] : []),
    "الخصائص",
    ...(hasVariantFields ? ["خانات إضافية"] : []),
    "",
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/catalog" className="inline-flex items-center gap-1.5 text-sm text-ink-500 transition-colors hover:text-ink-900">
          <Icon name="arrow" className="size-4 rotate-180 ltr:rotate-0" /> {EDITION.id !== "warehouse" ? "الأصناف" : "الكتالوج"}
        </Link>
        {canManage ? (
          <div className="flex flex-wrap items-center gap-2">
            {t.archived ? null : (
              <EditTemplate
                template={t}
                labels={{ name: `اسم ${term.template}`, price: tBasePrice?.label ?? "السعر الأساسي", cost: coreField(tForm, "base_cost")?.label ?? "التكلفة الأساسية" }}
              />
            )}
            <RemoveTemplate template={t} />
          </div>
        ) : null}
      </div>

      {t.archived ? (
        <Notice tone="warning" title="هذا الصنف موقوف">
          لا يظهر في البيع ولا في القوائم، وسجله محفوظ في الحركات والفواتير.
        </Notice>
      ) : null}

      <header className="relative overflow-hidden rounded-3xl bg-night p-6 text-white shadow-lift sm:p-8">
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {t.category ? <span className="rounded-full bg-white/10 px-2.5 py-1 text-ink-600">{t.category}</span> : null}
              {t.brand ? <span className="rounded-full bg-white/10 px-2.5 py-1 text-ink-600">{t.brand}</span> : null}
              {t.trackLot ? <span className="rounded-full bg-violet-400/15 px-2.5 py-1 text-violet-200">تشغيلة وصلاحية</span> : null}
              {t.trackSerial ? <span className="rounded-full bg-sky-400/15 px-2.5 py-1 text-sky-200">رقم تسلسلي</span> : null}
              {t.isKit ? <span className="rounded-full bg-brand-400/15 px-2.5 py-1 text-brand-300">طقم</span> : null}
            </div>
            <h1 className="text-2xl font-bold sm:text-3xl">{t.name}</h1>
            {ALHADI ? <SpecSheet preset={preset} customization={customization} attributes={t.attributes} values={templateValues.get(t.id)} /> : <>{PLAIN && Object.keys(t.attributes).length === 0 ? null : (
              <div className="[&_*]:!bg-white/10 [&_*]:!text-ink-600">
                <AttributeList preset={preset} attributes={t.attributes} level="template" />
              </div>
            )}
            {templateValues.has(t.id) ? (
              <CustomValueList form="template" fields={customization.customFields} values={templateValues.get(t.id)} className="bg-white/10 text-ink-800" />
            ) : null}</>}
          </div>
          <dl className={`grid ${PLAIN ? "grid-cols-2" : "grid-cols-3"} gap-px overflow-hidden rounded-2xl bg-white/10 text-center ring-1 ring-white/10`}>
            {[
              { k: PLAIN ? "الكمية" : "الرصيد", v: `${formatQty(totalQty)}`, s: unit },
              ...(PLAIN ? [] : [{ k: term.variantPlural, v: String(variants.length), s: "لهذا الصنف" }]),
              { k: tBasePrice && tBasePrice.label !== tBasePrice.defaultLabel ? tBasePrice.label : PLAIN ? "السعر" : "السعر الأساسي", v: formatQty(t.basePrice), s: "للوحدة" },
            ].map((x) => (
              <div key={x.k} className="bg-night/85 px-4 py-3">
                <dt className="text-[11px] text-ink-400">{x.k}</dt>
                <dd className="ltr-value text-xl font-bold tabular-nums">{x.v}</dd>
                <dd className="text-[11px] text-ink-400">{x.s}</dd>
              </div>
            ))}
          </dl>
        </div>
      </header>

      {kitData && variants.length > 0 ? (
        <Card title="الطقم: المكونات والتجميع" icon="kit" description="التجميع والتفكيك عملية ذرية واحدة في الدفتر">
          <div className="space-y-8">
            {variants.map((v, i) => (
              <KitPanel
                key={v.id}
                templateId={t.id}
                kitVariantId={v.id}
                kitSku={v.sku}
                components={kitData[0][i] ?? []}
                candidates={kitData[1]}
                locations={kitData[2].filter((l) => !l.isVirtual).map((l) => ({ id: l.id, path: l.path, name: l.name }))}
                canManage={canManage}
              />
            ))}
          </div>
        </Card>
      ) : null}

      <Card
        title={PLAIN ? "السعر والكمية" : `${term.variantPlural} (${variants.length})`}
        icon="tag"
        description={PLAIN ? "اكتب «حد إعادة الطلب» لينبّهك البرنامج حين تقل الكمية" : "الرصيد محسوب من الدفتر؛ حد إعادة الطلب يُطلق تنبيه النقص"}
        action={
          variants.length > 0 ? (
            <Link
              href={`/labels?v=${packIds(variants.map((v) => v.id))}`}
              className={btn("primary", "sm")}
            >
              <Icon name="labels" className="size-4" /> طباعة الملصقات
            </Link>
          ) : null
        }
      >
        {variants.length === 0 ? (
          <EmptyState icon="tag">الصنف غير جاهز للبيع والاستلام بعد: أضف أول {term.variant} له من النموذج أدناه.</EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={`stack-table ${table.table}`}>
              <thead className={table.head}>
                <tr>
                  <th scope="col" className={table.th}>{vLabel("sku", term.sku)}</th>
                  {vShown("barcode") ? <th scope="col" className={table.th}>{vLabel("barcode", "الباركود")}</th> : null}
                  <th scope="col" className={`${table.th} text-end`}>{vLabel("price", "السعر")}</th>
                  <th scope="col" className={`${table.th} text-end`}>الرصيد</th>
                  {vShown("reorder_point") ? <th scope="col" className={table.th}>{vLabel("reorder_point", "حد إعادة الطلب")}</th> : null}
                  <th scope="col" className={table.th}>الخصائص</th>
                  {hasVariantFields ? <th scope="col" className={table.th}>خانات إضافية</th> : null}
                  {canManage && !t.archived ? (
                    <th scope="col" className={table.th}>
                      <span className="sr-only">تعديل</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {stackRows(variants.map((v) => {
                  const qty = qtyOf.get(v.id) ?? 0;
                  const low = v.reorderPoint !== null && qty <= Number(v.reorderPoint);
                  return (
                    <tr key={v.id} className={table.row}>
                      <td className={table.td}>
                        <Code>{v.sku}</Code>
                        {v.name ? <span className="ms-2 text-xs text-ink-500">{v.name}</span> : null}
                      </td>
                      {vShown("barcode") ? (
                        <td className={`${table.td} text-xs text-ink-600`}>
                          <span className="ltr-value tabular-nums">{v.barcode ?? "—"}</span>
                        </td>
                      ) : null}
                      <td className={`${table.td} text-end`}>
                        <Qty value={v.price ?? t.basePrice} />
                        {v.priceUsd ? <span className="ltr-value block text-xs text-gold">${v.priceUsd}</span> : null}
                      </td>
                      <td className={`${table.td} text-end`}>
                        <span className="inline-flex items-center gap-1.5">
                          {low ? <Badge tone="amber">منخفض</Badge> : null}
                          <Qty value={qty} className="font-semibold text-ink-900" />
                        </span>
                      </td>
                      {vShown("reorder_point") ? (
                        <td className={table.td}>
                          {canManage ? (
                            <ReorderPointForm templateId={t.id} variantId={v.id} sku={v.sku} value={v.reorderPoint} />
                          ) : (
                            <Qty value={v.reorderPoint ?? "—"} />
                          )}
                        </td>
                      ) : null}
                      <td className={table.td}>
                        <AttributeList preset={preset} attributes={v.attributes} level="variant" />
                      </td>
                      {hasVariantFields ? (
                        <td className={table.td}>
                          <CustomValueList form="variant" fields={customization.customFields} values={variantValues.get(v.id)} />
                        </td>
                      ) : null}
                      {canManage && !t.archived ? (
                        <td className={`${table.td} text-end`}>
                          <EditVariant variant={v} fx={fx} labels={{ sku: vLabel("sku", term.sku), barcode: vLabel("barcode", "الباركود"), price: vLabel("price", "السعر") }} />
                        </td>
                      ) : null}
                    </tr>
                  );
                }), columns)}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {canManage && hasTemplateFields ? (
        <Card id="specs" title={ALHADI ? "مواصفات القطعة" : "خانات إضافية"} icon="clipboard" description={ALHADI ? "اختر القسم فتظهر خاناته. ورقم القطعة من «تعديل الصنف»." : `خانات خاصة بـ${tenant.name}`}>
          <CustomValuesForm form="template" recordId={t.id} customization={customization} initial={templateValues.get(t.id)} record={fieldsOfRecord(t)} revalidate={`/catalog/${t.id}`} />
        </Card>
      ) : null}

      {canManage && !t.archived && (
      <Folded fold={PLAIN && variants.length > 0} label="لهذا الصنف ألوان أو مقاسات أخرى؟ أضفها هنا">
      <div className={`grid gap-6 ${preset.features.variantMatrix ? "lg:grid-cols-2" : ""}`}>
        <Card title={`إضافة ${term.variant}`} icon="plus">
          <VariantForm templateId={t.id} sector={t.sector} customization={customization} fx={fx} />
        </Card>
        {preset.features.variantMatrix && (
          <Card title={`توليد مصفوفة ${term.variantPlural}`}>
            <MatrixForm templateId={t.id} sector={t.sector} defaultBaseSku={`P${t.id.slice(0, 4).toUpperCase()}`} customization={customization} />
          </Card>
        )}
      </div>
      </Folded>
      )}
    </div>
  );
}

export default function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Loading variant="table" />}>
      <TemplateContent params={params} />
    </Suspense>
  );
}
