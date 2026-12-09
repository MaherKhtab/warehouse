import type { Metadata } from "next";
import { Suspense } from "react";
import { listStockableVariants } from "@/core/services/catalog";
import { listLocations } from "@/core/services/locations";
import { listUoms } from "@/core/services/lpn";
import { getFeatures, requireStore } from "@/server/auth/session";
import { Loading, PageHeader } from "@/components/ui/layout";
import { FeatureLocked } from "@/components/wms/common";
import { FloorConsole } from "@/components/wms/FloorConsole";

export const metadata: Metadata = { title: "التشغيل الميداني" };

async function FloorContent() {
  const ctx = await requireStore();
  const features = await getFeatures();
  if (!features.has("floor_mode")) return <FeatureLocked feature="floor_mode" />;
  const [variants, locations, uoms] = await Promise.all([
    listStockableVariants(ctx.db, ctx.tenant.id),
    listLocations(ctx.db, ctx.tenant.id),
    features.has("uom") ? listUoms(ctx.db, ctx.tenant.id) : Promise.resolve([]),
  ]);
  return (
    <FloorConsole
      variants={variants}
      uoms={uoms.map((u) => ({ variantId: u.variantId, label: u.label, factor: u.factor, barcode: u.barcode }))}
      locations={locations.filter((l) => !l.isVirtual).map((l) => ({ id: l.id, code: l.code, path: l.path, name: l.name }))}
      userId={ctx.user.id}
      tenantId={ctx.tenant.id}
      storeName={ctx.tenant.name}
    />
  );
}

export default function FloorPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="scan" title="التشغيل الميداني" description="شاشة سريعة للأجهزة اللوحية والهواتف." />
      <Suspense fallback={<Loading variant="lines" />}>
        <FloorContent />
      </Suspense>
    </div>
  );
}
