// تجهيز جهاز «مركز الهادي»: الأقسام الأربعة وخاناتها، وصندوق الدولار بجانب صندوق الليرة. إعادته لا تكرر شيئاً ولا تمس بيانات.
import { ALHADI_NAME, ALHADI_SETUP_VERSION } from "../alhadi";
import { canonicalSnapshot } from "../customization-snapshot";
import type { Database } from "../db/types";
import { PART_FIELDS, PART_SETTINGS, RENAMED_VALUES } from "../parts-sections";
import { getPreset } from "../presets";
import { applySnapshot, readSnapshot } from "./customization";

const KEY = "alhadi_setup";

export async function setupAlhadi(admin: Database): Promise<boolean> {
  return admin.transaction(async (tx) => {
    const { rows: store } = await tx.query<{ id: string; user_id: string; role: string }>(
      "SELECT t.id, m.user_id, m.role FROM tenants t JOIN memberships m ON m.tenant_id = t.id WHERE m.role = 'owner' ORDER BY t.created_at LIMIT 1",
    );
    if (!store[0]) return false; // لم يُفعَّل بعد
    const { rows: done } = await tx.query<{ value: { version: number; store: string } }>("SELECT value FROM platform_settings WHERE key = $1", [KEY]);
    const tenantId = store[0].id;
    if (done[0]?.value.store === tenantId && done[0].value.version >= ALHADI_SETUP_VERSION) return false;
    const live = await readSnapshot(tx, tenantId);
    await applySnapshot(tx, tenantId, canonicalSnapshot({ ...live, settings: PART_SETTINGS, customFields: PART_FIELDS }), [getPreset("warehouse")]);
    for (const [key, from, to] of RENAMED_VALUES) {
      await tx.query(
        "UPDATE custom_field_values v SET value = to_jsonb($4::text) FROM tenant_custom_fields f WHERE f.tenant_id = v.tenant_id AND f.id = v.field_id AND v.tenant_id = $1 AND f.form = 'template' AND f.key = $2 AND v.value = to_jsonb($3::text)",
        [tenantId, key, from, to],
      );
    }
    await tx.query("UPDATE tenants SET name = $2 WHERE id = $1 AND name <> $2", [tenantId, ALHADI_NAME]);
    const { rows: usd } = await tx.query("SELECT 1 FROM acc_accounts WHERE tenant_id = $1 AND currency = 'USD' AND cash_kind IS NOT NULL", [tenantId]);
    if (!usd.length) {
      await tx.query("SELECT app.enter_tenant($1, $2)", [tenantId, store[0].user_id]);
      await tx.query("SELECT app.acc_create_cash_account('صندوق الدولار', 'cash', 'USD')");
    }
    await tx.query("INSERT INTO platform_settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [KEY, JSON.stringify({ version: ALHADI_SETUP_VERSION, store: tenantId })]);
    return true;
  });
}
