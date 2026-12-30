// بطاقة «جرّبه ممتلئاً» لمتجر فارغ: ببضاعة مهنته إن كان على قالب.
import type { Database } from "@/core/db/types";
import { EDITION } from "@/core/edition";
import { getTenantCustomization } from "@/core/services/customization";
import { currentTemplate } from "@/core/services/own-template";
import { galleryFor } from "@/core/template-gallery";
import { SeedDemo } from "./SeedDemo";

export async function SeedDemoCard({ db, tenantId }: { db: Database; tenantId: string }) {
  return <SeedDemo trade={currentTemplate(await getTenantCustomization(db, tenantId), galleryFor(EDITION.id))?.name ?? null} />;
}
