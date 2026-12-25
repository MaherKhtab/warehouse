// قوالب التخصيص (مالك المنصة): حفظ إعدادات متجر كقالب، وتطبيق قالب على متجر عبر مسودة.
// القالب لقطة مستقلة عن أي متجر (الخانة المخصصة بنموذجها ومفتاحها)، فتطبيقه لا يربط متجرين ببعض.
import { parseSnapshot, withoutTimers, type CustomizationSnapshot } from "../customization-snapshot";
import { DomainError } from "../db/errors";
import { assertUuid } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { adminStartDraft, readSnapshot, type AdminActor } from "./customization";

export interface CustomizationTemplate {
  id: string;
  name: string;
  description: string | null;
  sectors: string[];
  snapshot: CustomizationSnapshot;
  actor: string | null;
  updatedAt: Date;
}

interface TemplateRow {
  id: string;
  name: string;
  description: string | null;
  sectors: string[];
  snapshot: unknown;
  actor: string | null;
  updated_at: Date | string;
}

const COLUMNS = "id, name, description, sectors, snapshot, actor, updated_at";

function toTemplate(r: TemplateRow): CustomizationTemplate {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    sectors: r.sectors ?? [],
    snapshot: parseSnapshot(r.snapshot),
    actor: r.actor,
    updatedAt: r.updated_at instanceof Date ? r.updated_at : new Date(r.updated_at),
  };
}

function cleanName(name: string): string {
  const n = name.trim();
  if (!n || n.length > 80) throw new DomainError("VALIDATION", "اسم القالب مطلوب وحتى 80 حرفاً");
  return n;
}

function cleanDescription(d: string | undefined): string | null {
  const v = d?.trim() || null;
  if (v && v.length > 300) throw new DomainError("VALIDATION", "الوصف حتى 300 حرف");
  return v;
}

async function tenantSectors(tx: SqlClient, tenantId: string): Promise<string[]> {
  assertUuid(tenantId, "tenantId");
  const { rows } = await tx.query<{ sectors: string[] }>("SELECT sectors FROM tenants WHERE id = $1", [tenantId]);
  if (!rows[0]) throw new DomainError("NOT_FOUND", "المتجر غير موجود");
  return rows[0].sectors;
}

export async function adminListTemplates(admin: Database): Promise<CustomizationTemplate[]> {
  return admin.transaction(async (tx) => {
    const { rows } = await tx.query<TemplateRow>(`SELECT ${COLUMNS} FROM customization_templates ORDER BY name`);
    return rows.map(toTemplate);
  });
}

async function loadTemplate(tx: SqlClient, templateId: string): Promise<CustomizationTemplate> {
  assertUuid(templateId, "templateId");
  const { rows } = await tx.query<TemplateRow>(`SELECT ${COLUMNS} FROM customization_templates WHERE id = $1`, [templateId]);
  if (!rows[0]) throw new DomainError("NOT_FOUND", "القالب غير موجود");
  return toTemplate(rows[0]);
}

/** يحفظ إعدادات متجر الحية (أو مسودته) كقالب جديد، أو يستبدل قالباً بالاسم نفسه إن طُلب. */
export async function adminSaveTemplate(
  admin: Database,
  input: { tenantId: string; name: string; description?: string; source?: "live" | "draft"; replace?: boolean },
  actor?: AdminActor,
): Promise<CustomizationTemplate> {
  const name = cleanName(input.name);
  const description = cleanDescription(input.description);
  return admin.transaction(async (tx) => {
    const sectors = await tenantSectors(tx, input.tenantId);
    let snapshot = await readSnapshot(tx, input.tenantId);
    if (input.source === "draft") {
      const { rows } = await tx.query<{ snapshot: unknown }>("SELECT snapshot FROM tenant_customization_drafts WHERE tenant_id = $1", [input.tenantId]);
      if (!rows[0]) throw new DomainError("NOT_FOUND", "لا توجد مسودة لهذا المتجر");
      snapshot = parseSnapshot(rows[0].snapshot);
    }
    if (!input.replace) {
      const dup = await tx.query("SELECT 1 FROM customization_templates WHERE lower(btrim(name)) = lower($1)", [name]);
      if (dup.rows.length > 0) throw new DomainError("ALREADY_EXISTS", `يوجد قالب باسم «${name}»؛ اختر اسماً آخر أو فعّل الاستبدال`);
    }
    // الميزة المؤقتة تخص صاحبها: القالب يحمل حالتها بعد الموعد
    const params = [name, description, sectors, JSON.stringify(withoutTimers(snapshot)), actor?.email?.slice(0, 320) ?? null];
    const { rows } = input.replace
      ? await tx.query<TemplateRow>(
          `INSERT INTO customization_templates (name, description, sectors, snapshot, actor) VALUES ($1, $2, $3, $4::jsonb, $5)
           ON CONFLICT ((lower(btrim(name)))) DO UPDATE
             SET description = EXCLUDED.description, sectors = EXCLUDED.sectors, snapshot = EXCLUDED.snapshot, actor = EXCLUDED.actor
           RETURNING ${COLUMNS}`,
          params,
        )
      : await tx.query<TemplateRow>(
          `INSERT INTO customization_templates (name, description, sectors, snapshot, actor) VALUES ($1, $2, $3, $4::jsonb, $5) RETURNING ${COLUMNS}`,
          params,
        );
    if (!rows[0]) throw new DomainError("NOT_FOUND", "تعذر حفظ القالب");
    return toTemplate(rows[0]);
  });
}

export async function adminUpdateTemplate(admin: Database, templateId: string, patch: { name: string; description?: string }): Promise<void> {
  const name = cleanName(patch.name);
  const description = cleanDescription(patch.description);
  await admin.transaction(async (tx) => {
    await loadTemplate(tx, templateId);
    const dup = await tx.query("SELECT 1 FROM customization_templates WHERE lower(btrim(name)) = lower($1) AND id <> $2", [name, templateId]);
    if (dup.rows.length > 0) throw new DomainError("ALREADY_EXISTS", `يوجد قالب باسم «${name}»`);
    await tx.query("UPDATE customization_templates SET name = $2, description = $3 WHERE id = $1", [templateId, name, description]);
  });
}

export async function adminDeleteTemplate(admin: Database, templateId: string): Promise<void> {
  await admin.transaction(async (tx) => {
    await loadTemplate(tx, templateId);
    await tx.query("DELETE FROM customization_templates WHERE id = $1", [templateId]);
  });
}

/**
 * يطبّق قالباً على متجر في مسودة (تستبدل أي مسودة قائمة) — لا يصل إلى العميل حتى النشر.
 * keepFeatures: تبقى ميزات المتجر كما هي ويُطبَّق القالب على الخانات فقط.
 */
export async function adminApplyTemplate(
  admin: Database,
  tenantId: string,
  templateId: string,
  opts: { keepFeatures?: boolean } = {},
  actor?: AdminActor,
): Promise<{ template: CustomizationTemplate; dropped: string[] }> {
  const { template, live } = await admin.transaction(async (tx) => {
    await tenantSectors(tx, tenantId);
    return { template: await loadTemplate(tx, templateId), live: await readSnapshot(tx, tenantId) };
  });
  const snapshot: CustomizationSnapshot = opts.keepFeatures ? { ...template.snapshot, features: live.features, timers: live.timers } : template.snapshot;
  const { dropped } = await adminStartDraft(admin, tenantId, actor, snapshot);
  return { template, dropped };
}

/** معاينة نسخ إعدادات متجر إلى آخر: لقطة المصدر الحية (للعرض قبل النسخ). */
export async function adminSourceSnapshot(admin: Database, sourceId: string): Promise<{ sectors: string[]; snapshot: CustomizationSnapshot }> {
  return admin.transaction(async (tx) => ({ sectors: await tenantSectors(tx, sourceId), snapshot: await readSnapshot(tx, sourceId) }));
}

/**
 * ينسخ إعدادات متجر (الحية) إلى متجر آخر في مسودة تُراجع قبل النشر — نسخ لا ربط:
 * الخانات المخصصة تُنشأ في الهدف بمعرّفات خاصة به، ولا تُنسخ أي قيم.
 */
export async function adminCopyFromTenant(
  admin: Database,
  targetId: string,
  sourceId: string,
  opts: { keepFeatures?: boolean } = {},
  actor?: AdminActor,
): Promise<{ dropped: string[] }> {
  if (targetId === sourceId) throw new DomainError("VALIDATION", "اختر متجراً مصدراً غير هذا المتجر");
  const { source, live } = await admin.transaction(async (tx) => {
    await tenantSectors(tx, targetId);
    await tenantSectors(tx, sourceId);
    return { source: withoutTimers(await readSnapshot(tx, sourceId)), live: await readSnapshot(tx, targetId) };
  });
  const snapshot: CustomizationSnapshot = opts.keepFeatures ? { ...source, features: live.features, timers: live.timers } : source;
  return adminStartDraft(admin, targetId, actor, snapshot);
}
