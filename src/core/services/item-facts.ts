// حقائق كل أصناف المتجر دفعة واحدة، لقوائمه وبحثه.
import { resolveForm, type ResolvedField } from "../customization";
import type { SqlClient } from "../db/types";
import { factsOf, NO_FACTS, type ItemFacts } from "../item-facts";
import { getPreset, isSectorId } from "../presets";
import { loadCustomization } from "./customization";

/** داخل معاملة المتجر (RLS). تعيد دالة: معرّف الصنف ← حقائقه. */
export async function loadItemFacts(tx: SqlClient, tenantId: string): Promise<(templateId: string) => ItemFacts> {
  const c = await loadCustomization(tx, tenantId);
  const { rows } = await tx.query<{ id: string; sector: string; attributes: Record<string, unknown>; custom: Record<string, unknown> | null }>(
    `SELECT t.id, t.sector, t.attributes,
            (SELECT jsonb_object_agg(f.key, v.value) FROM custom_field_values v JOIN tenant_custom_fields f ON f.tenant_id = v.tenant_id AND f.id = v.field_id
              WHERE v.tenant_id = t.tenant_id AND v.template_id = t.id AND f.active) AS custom
       FROM product_templates t WHERE t.tenant_id = $1`,
    [tenantId],
  );
  const forms = new Map<string, ResolvedField[]>();
  const out = new Map<string, ItemFacts>();
  for (const r of rows) {
    if (!isSectorId(r.sector)) continue;
    let fields = forms.get(r.sector);
    if (!fields) forms.set(r.sector, (fields = resolveForm("template", [getPreset(r.sector)], c)));
    out.set(r.id, factsOf(fields, r.attributes ?? {}, r.custom ?? {}));
  }
  return (id) => out.get(id) ?? NO_FACTS;
}
