import { count } from "@/lib/arabic";
import { EDITION, TERMS } from "@/core/edition";
import type { Metadata } from "next";
import { SimpleGuide } from "@/components/ui/SimpleGuide";
import { Suspense } from "react";
import { listStockableVariants } from "@/core/services/catalog";
import { getStockOnHand } from "@/core/services/inventory";
import { listLocations, type LocationKind } from "@/core/services/locations";
import { LocationLookup } from "@/components/scan/LocationLookup";
import { Badge, Code, Qty, type Tone } from "@/components/ui/kit";
import Link from "next/link";
import { LocationForm } from "@/components/locations/LocationForm";
import { CustomValueList } from "@/components/customization/CustomValueList";
import { getCustomValues, getTenantCustomization } from "@/core/services/customization";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { requireStore } from "@/server/auth/session";
import { hasRole } from "@/core/services/memberships";

export const metadata: Metadata = { title: "المواقع" };

const KIND_LABELS: Record<LocationKind, string> = {
  warehouse: TERMS.siteKind,
  zone: "منطقة",
  shelf: "رف",
  bin: "خانة",
  container: "طبلية/كرتونة (LPN)",
  supplier: "افتراضي: موردون",
  customer: "افتراضي: عملاء",
  adjustment: "افتراضي: تسويات",
  transit: "افتراضي: عبور",
  production: "افتراضي: تجميع وتفكيك",
};

type Search = Promise<Record<string, string | string[] | undefined>>;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND_TONE: Record<LocationKind, Tone> = {
  warehouse: "brand",
  zone: "sky",
  shelf: "neutral",
  bin: "violet",
  container: "amber",
  supplier: "emerald",
  customer: "rose",
  adjustment: "violet",
  transit: "sky",
  production: "brand",
};

async function LocationsContent({ searchParams }: { searchParams: Search }) {
  const ctx = await requireStore();
  const tenant = ctx.tenant;
  const canManage = hasRole(ctx.role, "manager");
  const sp = await searchParams;
  const at = typeof sp.at === "string" && UUID_RE.test(sp.at) ? sp.at : undefined;
  const item = typeof sp.item === "string" && UUID_RE.test(sp.item) ? sp.item : undefined;
  const [all, variants, onHand, customization] = await Promise.all([
    listLocations(ctx.db, tenant.id),
    listStockableVariants(ctx.db, tenant.id),
    getStockOnHand(ctx.db, tenant.id),
    getTenantCustomization(ctx.db, tenant.id),
  ]);
  const lookupRows = at ? onHand.filter((r) => r.locationId === at) : item ? onHand.filter((r) => r.variantId === item) : null;
  // ملخص كل موقع: عدد البطاقات والوحدات (للشجرة)
  const usage = new Map<string, { cards: number; units: number }>();
  for (const r of onHand) {
    const u = usage.get(r.locationId) ?? { cards: 0, units: 0 };
    u.cards++;
    u.units += Number(r.quantity);
    usage.set(r.locationId, u);
  }
  const physical = all.filter((l) => !l.isVirtual);
  const virtual = all.filter((l) => l.isVirtual);
  // قيم الخانات المخصصة للمواقع (إن عرّف مالك المنصة خانات لهذا المتجر)
  const hasLocationFields = customization.customFields.some((f) => f.form === "location" && f.active);
  const locationValues = hasLocationFields ? await getCustomValues(ctx.db, tenant.id, "location", physical.map((l) => l.id)) : new Map();
  const variantOf = new Map(variants.map((v) => [v.id, v]));
  const lookupTitle = at
    ? `محتويات ${physical.find((l) => l.id === at)?.path ?? "الموقع"}`
    : item
      ? `أماكن ${variantOf.get(item)?.fullName ?? "الصنف"}`
      : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem] [&>*]:min-w-0">
      <div className="space-y-6">
        <Card>
          <LocationLookup
            variants={variants.map((v) => ({ id: v.id, sku: v.sku, barcode: v.barcode, label: v.fullName }))}
            locations={physical.map((l) => ({ id: l.id, code: l.code, path: l.path, name: l.name }))}
          />
        </Card>
        {lookupTitle && lookupRows ? (
          <Card
            title={lookupTitle}
            icon={at ? "locations" : "tag"}
            id="lookup"
            className="ring-2 ring-brand-400/40"
            action={
              <Link href="/locations" className="text-sm text-ink-500 hover:text-ink-900">
                إغلاق
              </Link>
            }
          >
            {lookupRows.length === 0 ? (
              <EmptyState icon="box">لا يوجد رصيد هنا.</EmptyState>
            ) : (
              <ul className="divide-y divide-ink-900/5 text-sm">
                {lookupRows.map((r) => {
                  const v = variantOf.get(r.variantId);
                  return (
                    <li key={`${r.variantId}-${r.locationId}-${r.lotCode}-${r.serialNumber}`} className="flex items-center justify-between gap-3 py-2">
                      <span className="min-w-0">
                        {at ? (
                          <>
                            <Code>{v?.sku}</Code> <span className="text-ink-700">{v?.fullName}</span>
                          </>
                        ) : (
                          <Code>{r.locationPath}</Code>
                        )}
                        {r.lotCode ? <span className="ms-2"><Badge tone="violet">{r.lotCode}</Badge></span> : null}
                        {r.serialNumber ? <span className="ms-2"><Badge tone="sky">#{r.serialNumber}</Badge></span> : null}
                      </span>
                      <Qty value={r.quantity} className="font-semibold text-ink-900" />
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        ) : null}
        <Card title="شجرة المواقع" icon="locations" description={`${count(physical.length, "location")} · اضغط موقعاً لعرض محتوياته`}>
          {physical.length === 0 ? (
            <EmptyState icon="locations">لا توجد مواقع بعد. ابدأ ب{TERMS.siteKind}.</EmptyState>
          ) : (
            <ul className="-mx-5 border-t border-ink-900/5 text-sm">
              {physical.map((l) => {
                const u = usage.get(l.id);
                return (
                  <li key={l.id} className="border-b border-ink-900/5 last:border-0">
                    <Link
                      href={`/locations?at=${l.id}#lookup`}
                      className={`group flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 pe-5 transition-colors duration-150 hover:bg-brand-400/[0.04] ${at === l.id ? "bg-brand-400/[0.08]" : ""}`}
                      style={{ paddingInlineStart: `calc(1.25rem + ${l.depth} * clamp(0.6rem, 3vw, 1.5rem))` }}
                    >
                      {l.depth > 0 ? <span aria-hidden="true" className="-ms-3 h-px w-3 bg-ink-200" /> : null}
                      <Badge tone={KIND_TONE[l.kind]}>{KIND_LABELS[l.kind]}</Badge>
                      <span className="min-w-0 flex-1 basis-40">
                        <span className="font-medium text-ink-900">{l.name}</span> <Code muted>{l.path}</Code>
                        {locationValues.has(l.id) ? (
                          <span className="mt-1 block">
                            <CustomValueList form="location" fields={customization.customFields} values={locationValues.get(l.id)} />
                          </span>
                        ) : null}
                      </span>
                      {u ? (
                        <span className="text-xs text-ink-500">
                          {count(u.cards, "item")} · {count(u.units, "unit")}
                        </span>
                      ) : (
                        <span className="text-xs text-ink-400">فارغ</span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card
          title="أطراف القيد المزدوج"
          icon="shield"
          description="مواقع افتراضية تُنشأ تلقائياً: الاستلام = من «الموردون»، والصرف = إلى «العملاء»"
        >
          <ul className="flex flex-wrap gap-2">
            {virtual.map((l) => (
              <li key={l.id}>
                <Badge tone={KIND_TONE[l.kind]} dot>
                  {l.name}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {canManage ? (
        <Card title="موقع جديد" icon="plus" description="الرمز والأب ثابتان بعد الإنشاء" className="lg:sticky lg:top-20 lg:self-start">
          <LocationForm parents={physical.map((l) => ({ id: l.id, path: l.path, name: l.name }))} customization={customization} />
        </Card>
      ) : null}
    </div>
  );
}

export default function LocationsPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <PageHeader icon="locations" title="المواقع المخزنية" description={`${EDITION.id === "homeware" ? "متجر أو فرع ← صالة عرض أو مخزن ← رف ← خانة" : "مستودع ← منطقة ← رف ← خانة"}، بملصق لكل موقع ومسح يعرض محتوياته فوراً.`} />
      <Suspense fallback={null}>
        <SimpleGuide page="locations" />
      </Suspense>
      <Suspense fallback={<Loading />}>
        <LocationsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
