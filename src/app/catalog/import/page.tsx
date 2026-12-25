import type { Metadata } from "next";
import { Suspense } from "react";
import { EDITION } from "@/core/edition";
import { getPreset } from "@/core/presets";
import { getTenantCustomization } from "@/core/services/customization";
import { listLocations } from "@/core/services/locations";
import { ImportWizard } from "@/components/catalog-import/ImportWizard";
import { Loading, PageHeader } from "@/components/ui/layout";
import { requireStore } from "@/server/auth/session";

export const metadata: Metadata = { title: "استيراد الأصناف" };

async function ImportContent() {
  const ctx = await requireStore("manager");
  const locations = (await listLocations(ctx.db, ctx.tenant.id)).filter((l) => !l.isVirtual && !l.onHold);
  const preset = getPreset(ctx.tenant.sectors.includes(EDITION.sector) ? EDITION.sector : ctx.tenant.primarySector);
  const withColor = preset.fields.some((f) => f.key === "color");
  return <ImportWizard locations={locations.map((l) => ({ id: l.id, path: l.path, name: l.name }))} withColor={withColor} customization={await getTenantCustomization(ctx.db, ctx.tenant.id)} />;
}

export default function ImportPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon="download"
        title="استيراد الأصناف من Excel"
        description="آلاف الأصناف بملف واحد: الأسماء والرموز والباركودات والأسعار والكميات الافتتاحية — في عملية واحدة، إما تكتمل أو لا يتغير شيء."
      />
      <Suspense fallback={<Loading variant="lines" />}>
        <ImportContent />
      </Suspense>
    </div>
  );
}
