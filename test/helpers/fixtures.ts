// بيانات أولية مشتركة للاختبارات: متجر + مستودع برفّين + منتج بنسخة.
import type { Database } from "../../src/core/db/types";
import { createProductTemplate, createProductVariant, type CreateTemplateInput } from "../../src/core/services/catalog";
import { createLocation } from "../../src/core/services/locations";
import { createTenant } from "../../src/core/services/tenants";
import type { SectorId } from "../../src/core/presets";

let seq = 0;

export async function seedStore(db: Database, sectors: SectorId[] = ["clothes", "tools", "homeware"]) {
  seq += 1;
  const tenant = await createTenant(db, { slug: `store-${seq}-${Date.now()}`, name: `متجر ${seq}`, sectors });
  const warehouse = await createLocation(db, tenant.id, { code: "WH1", name: "المستودع الرئيسي", kind: "warehouse" });
  const shelfA = await createLocation(db, tenant.id, { code: "A", name: "رف A", kind: "shelf", parentId: warehouse.id });
  const shelfB = await createLocation(db, tenant.id, { code: "B", name: "رف B", kind: "shelf", parentId: warehouse.id });
  return { tenant, warehouse, shelfA, shelfB };
}

export async function seedProduct(
  db: Database,
  tenantId: string,
  template: CreateTemplateInput,
  variant: { sku: string; attributes?: Record<string, unknown> },
) {
  const t = await createProductTemplate(db, tenantId, template);
  const v = await createProductVariant(db, tenantId, { templateId: t.id, ...variant });
  return { template: t, variant: v };
}

export const toolTemplate: CreateTemplateInput = {
  sector: "tools",
  name: "مفك براغي",
  attributes: { power_source: "manual" },
};

export const shirtTemplate: CreateTemplateInput = {
  sector: "clothes",
  name: "قميص قطني",
  attributes: { gender: "men", fabric: "قطن" },
};
