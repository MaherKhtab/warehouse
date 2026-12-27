import { count } from "@/lib/arabic";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listPackingQueue } from "@/core/services/outbound";
import { openPackageAction, packItemAction, sealPackageAction } from "@/server/actions/enterprise";
import { getFeatures, requireStore } from "@/server/auth/session";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Code, Qty, Stat, StatStrip } from "@/components/ui/kit";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { btn, inputClass } from "@/components/ui/styles";
import { FeatureLocked } from "@/components/wms/common";
import { PackScanner } from "@/components/wms/PackScanner";

export const metadata: Metadata = { title: "محطة التغليف" };

const CARTONS = [
  { v: "S", l: "صغيرة 30×20×15" },
  { v: "M", l: "متوسطة 40×30×30" },
  { v: "L", l: "كبيرة 60×40×40" },
];

async function PackingContent() {
  const ctx = await requireStore();
  if (!(await getFeatures()).has("packing")) return <FeatureLocked feature="packing" />;
  const queue = await listPackingQueue(ctx.db, ctx.tenant.id);
  const waiting = queue.reduce((n, o) => n + o.items.reduce((m, i) => m + Math.max(i.picked - i.packed, 0), 0), 0);
  const open = queue.flatMap((o) => o.packages).filter((p) => p.status === "open").length;
  const sealed = queue.flatMap((o) => o.packages).filter((p) => p.status === "sealed").length;

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص التغليف">
        <Stat icon="package" tone="brand" label="قطع بانتظار التغليف" value={waiting} />
        <Stat icon="tag" label="طلبات في المحطة" value={queue.length} />
        <Stat icon="box" label="كراتين مفتوحة" value={open} />
        <Stat icon="truck" tone="emerald" label="جاهزة للشحن" value={sealed} />
      </StatStrip>
      {queue.length === 0 ? (
        <Card>
          <EmptyState icon="package">لا طلبات مجهزة تنتظر التغليف. أكمل التجهيز من الموجات أو قوائم التجهيز.</EmptyState>
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-2 [&>*]:min-w-0">
          {queue.map((o) => {
            const remaining = o.items.map((i) => ({ ...i, remaining: Math.max(i.picked - i.packed, 0) }));
            const openPkg = o.packages.find((p) => p.status === "open");
            const allPacked = remaining.every((i) => i.remaining === 0);
            return (
              <Card
                key={o.orderRef}
                title={`طلب ${o.orderRef}`}
                icon="package"
                description={`${count(o.items.length, "item")} · ${o.packages.length ? count(o.packages.length, "carton") : "بلا كراتين بعد"}`}
                action={
                  allPacked && !openPkg ? (
                    <Link href="/shipping" className={btn("primary", "xs")}>
                      إلى الشحن
                    </Link>
                  ) : (
                    <Badge tone="amber" dot>
                      يُغلَّف
                    </Badge>
                  )
                }
              >
                <ul className="space-y-1.5">
                  {remaining.map((i) => (
                    <li key={i.variantId} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <Code muted>{i.sku}</Code>
                      <span className="min-w-0 flex-1 basis-44 truncate">{i.name}</span>
                      <span className="flex items-center gap-1 text-xs text-ink-500">
                        <Qty value={i.packed} /> / <Qty value={i.picked} />
                      </span>
                      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
                        <span className="meter-fill block h-full rounded-full bg-emerald-500 rtl:origin-right ltr:origin-left" style={{ transform: `scaleX(${i.picked ? i.packed / i.picked : 0})` }} />
                      </span>
                    </li>
                  ))}
                </ul>

                {o.packages.length > 0 ? (
                  <ul className="flex flex-wrap gap-2" aria-label="الكراتين">
                    {o.packages.map((p) => (
                      <li key={p.id} className={`pop-in rounded-xl px-3 py-2 text-xs ring-1 ${p.status === "open" ? "bg-brand-400/10 ring-brand-400/50" : "bg-ink-50 ring-ink-900/10"}`}>
                        <span className="block font-mono ltr-value">{p.sscc}</span>
                        <span className="text-ink-500">
                          {p.carton} · {count(p.units, "piece")} {p.weightKg ? `· ${p.weightKg} كغ` : ""} · {p.status === "open" ? "مفتوحة" : "مغلقة"}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}

                {openPkg ? (
                  <div className="space-y-3 rounded-xl bg-ink-50/70 p-3 ring-1 ring-ink-900/5">
                    <p className="text-xs font-medium text-ink-700">
                      الكرتونة المفتوحة <Code>{openPkg.sscc}</Code>
                    </p>
                    <PackScanner packageId={openPkg.id} items={remaining.filter((i) => i.remaining > 0)} />
                    <ActionForm action={packItemAction} submitLabel="أضف يدوياً" className="grid gap-2 sm:grid-cols-[1fr_6rem_auto] sm:items-end [&>*]:min-w-0">
                      <input type="hidden" name="packageId" value={openPkg.id} />
                      <Field label="الصنف">
                        <select name="variantId" required className={inputClass}>
                          {remaining.filter((i) => i.remaining > 0).map((i) => (
                            <option key={i.variantId} value={i.variantId}>
                              {i.sku} (متبقٍ {i.remaining})
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="الكمية">
                        <input name="quantity" inputMode="decimal" defaultValue="1" className={`${inputClass} ltr-value`} />
                      </Field>
                    </ActionForm>
                    <ActionForm action={sealPackageAction} submitLabel="أغلق الكرتونة" className="grid gap-2 sm:grid-cols-4 sm:items-end [&>*]:min-w-0">
                      <input type="hidden" name="packageId" value={openPkg.id} />
                      <Field label="الوزن كغ">
                        <input name="weightKg" required inputMode="decimal" placeholder="1.2" className={`${inputClass} ltr-value`} />
                      </Field>
                      <Field label="الطول سم">
                        <input name="lengthCm" inputMode="decimal" placeholder="40" className={`${inputClass} ltr-value`} />
                      </Field>
                      <Field label="العرض سم">
                        <input name="widthCm" inputMode="decimal" placeholder="30" className={`${inputClass} ltr-value`} />
                      </Field>
                      <Field label="الارتفاع سم">
                        <input name="heightCm" inputMode="decimal" placeholder="30" className={`${inputClass} ltr-value`} />
                      </Field>
                    </ActionForm>
                  </div>
                ) : !allPacked ? (
                  <ActionForm action={openPackageAction} submitLabel="افتح كرتونة جديدة (SSCC)" className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="orderRef" value={o.orderRef} />
                    <Field label="مقاس الكرتونة">
                      <select name="carton" defaultValue="M" className={inputClass}>
                        {CARTONS.map((c) => (
                          <option key={c.v} value={c.v}>
                            {c.l}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </ActionForm>
                ) : (
                  <ActionButton action={openPackageAction} fields={{ orderRef: o.orderRef }} label="كرتونة إضافية" size="xs" />
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function PackingPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="package" title="محطة التغليف" description="امسح كل قطعة في كرتونتها: رقم SSCC عالمي لكل كرتونة، ولا يُغلَّف أكثر مما جُهِّز — مفروض في قاعدة البيانات." />
      <Suspense fallback={<Loading variant="split" />}>
        <PackingContent />
      </Suspense>
    </div>
  );
}
