// الفوترة (بنية تحتية): أرقام الاستخدام، وتغيير الخطة عبر اتصال مالك الجداول فقط.
// الخطة نفسها لا يغيّرها التطبيق إطلاقاً، ولا تقفل أي ميزة في الإصدار الحالي.
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import { isPlan, type Plan } from "../plans";

/** أرقام الاستخدام مقابل حدود الخطة (للواجهة). */
export async function getUsage(db: Database, tenantId: string): Promise<{ warehouses: number; members: number }> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ warehouses: number; members: number }>(
      `SELECT (SELECT count(*)::int FROM stock_locations WHERE kind = 'warehouse') AS warehouses,
              (SELECT count(*)::int FROM memberships) AS members`,
    );
    return { warehouses: Number(rows[0]?.warehouses ?? 0), members: Number(rows[0]?.members ?? 0) };
  });
}

/**
 * تغيير خطة متجر — عملية إدارية/فوترة فقط، عبر اتصال مالك الجداول (دور التطبيق ممنوع منها في القاعدة).
 * يعيد false إن لم يوجد متجر بهذا المعرّف.
 */
export async function setTenantPlanBySlug(adminDb: Database, slug: string, plan: Plan): Promise<boolean> {
  if (!isPlan(plan)) throw new DomainError("VALIDATION", "خطة غير معروفة");
  return adminDb.transaction(async (tx) => {
    const { rows } = await tx.query("UPDATE tenants SET plan = $1 WHERE slug = $2 RETURNING id", [plan, slug]);
    return rows.length > 0;
  });
}
