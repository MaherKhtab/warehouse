"use server";
// مستودعات المستخدم الموثّق: إنشاء مستودع يملكه (مع بيانات تجريبية اختيارية)، اختيار النشط، وحفظ قطاعاته.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { memberDatabase } from "@/core/db/tenant-context";
import { EDITION } from "@/core/edition";
import { isSectorId } from "@/core/presets";
import { seedDemoWarehouse } from "@/core/services/demo-seed";
import { createTenant, updateTenantSectors } from "@/core/services/tenants";
import type { ActionState } from "@/lib/action-state";
import { fail, ok, text, toErrorState } from "../action-utils";
import { isPlatformAdmin, requireStore, requireUser, setActiveStore } from "../auth/session";
import { getDatabase } from "../db";

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,62}$/;

/**
 * ينشئ مستودعاً (متجراً) يصبح المستخدم الحالي مالكه بقطاع الإصدار الحالي، ثم يفعّله في جلسته.
 * خيار "بيانات تجريبية" يملؤه بمستودع متكامل للتجربة الفورية (معاملة واحدة ذرية).
 */
export async function createStoreAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const name = text(fd, "name");
  const slug = text(fd, "slug").toLowerCase();
  const withDemo = fd.get("demo") === "on";
  if (!name) return fail("اسم المستودع مطلوب", [{ key: "name", message: "مطلوب" }]);
  if (!SLUG_RE.test(slug)) {
    return fail("المعرّف: أحرف إنجليزية صغيرة وأرقام وشرطة، من 2 إلى 63 حرفاً", [{ key: "slug", message: "غير صالح" }]);
  }
  if (await isPlatformAdmin()) return fail("حساب مدير المنصة لا يُنشئ مستودعات. للتجربة كزبون سجّل حساباً ببريد آخر.");
  try {
    const session = await requireUser();
    const db = await getDatabase();
    const tenant = await createTenant(db, {
      name,
      slug,
      sectors: [EDITION.sector],
      primarySector: EDITION.sector,
      ownerUserId: session.user.id,
    });
    await setActiveStore(tenant.id);
    if (withDemo) await seedDemoWarehouse(memberDatabase(db, session.user.id, tenant.id), tenant.id);
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath("/", "layout");
  redirect(withDemo ? "/" : "/locations");
}

/** يملأ المستودع النشط (الفارغ) ببيانات تجريبية. للمالك والمدير. */
export async function seedDemoAction(): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const result = await seedDemoWarehouse(ctx.db, ctx.tenant.id);
    revalidatePath("/", "layout");
    return ok(`أُضيف مستودع تجريبي: ${result.locations} مواقع، ${result.variants} صنفاً، و${result.movements} حركة متوازنة`);
  } catch (error) {
    return toErrorState(error);
  }
}

/** يفعّل متجراً بعد التحقق من العضوية في قاعدة البيانات. */
export async function selectStoreAction(fd: FormData): Promise<void> {
  await setActiveStore(text(fd, "tenantId"));
  revalidatePath("/", "layout");
  redirect("/stock");
}

/** حفظ القطاعات المفعّلة للمتجر النشط (المالك فقط؛ مفروض أيضاً بسياسة RLS على tenants). */
export async function saveSectorsAction(sectors: readonly string[], primary: string): Promise<ActionState> {
  try {
    const ctx = await requireStore("owner");
    const valid = sectors.filter(isSectorId);
    if (valid.length === 0 || !isSectorId(primary) || !valid.includes(primary)) {
      return fail("اختيار القطاعات غير صالح");
    }
    await updateTenantSectors(ctx.db, ctx.tenant.id, valid, primary);
    revalidatePath("/", "layout");
    return ok("تم حفظ القطاعات");
  } catch (error) {
    return toErrorState(error);
  }
}
