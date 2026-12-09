"use server";
// إجراءات مالك المنصة للفترة التجريبية: لكل متجر (تمديد/إنهاء/تفعيل دائم/إعادة للتجربة) وإعدادات عامة.
// تعمل عبر اتصال مالك الجداول فقط؛ دور التطبيق لا يستطيع تغيير التجربة (مفروض في قاعدة البيانات).
import { revalidatePath } from "next/cache";
import { adminSetTrialSettings, adminTrialAction, type TrialAction } from "@/core/services/trial";
import type { ActionState } from "@/lib/action-state";
import { fail, ok, text, toErrorState } from "../action-utils";
import { isPlatformAdmin, requireUser } from "../auth/session";
import { getRuntime } from "../db";

const ACTIONS: Readonly<Record<TrialAction, string>> = {
  extend: "مُدّدت التجربة",
  end_now: "أُنهيت التجربة الآن (قراءة فقط)",
  make_permanent: "فُعّل المتجر بشكل دائم — أُلغي حد التجربة",
  back_to_trial: "أُعيد المتجر للتجربة من اليوم",
};

async function adminDb() {
  await requireUser();
  if (!(await isPlatformAdmin())) throw new Error("not platform admin");
  const { admin } = await getRuntime();
  return admin;
}

export async function trialAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    if (!(await isPlatformAdmin())) return fail("هذه اللوحة لمالك المنصة فقط");
    const admin = await adminDb();
    if (!admin) return fail("اتصال الإدارة غير مهيأ (MIGRATION_DATABASE_URL)");
    const action = text(fd, "action") as TrialAction;
    if (!(action in ACTIONS)) return fail("إجراء غير معروف");
    await adminTrialAction(admin, text(fd, "tenantId"), action);
    revalidatePath("/admin");
    return ok(ACTIONS[action]);
  } catch (e) {
    return toErrorState(e);
  }
}

export async function trialSettingsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    if (!(await isPlatformAdmin())) return fail("هذه اللوحة لمالك المنصة فقط");
    const admin = await adminDb();
    if (!admin) return fail("اتصال الإدارة غير مهيأ (MIGRATION_DATABASE_URL)");
    await adminSetTrialSettings(admin, { days: Number(text(fd, "days")), enforced: text(fd, "enforced") === "on" });
    revalidatePath("/", "layout");
    return ok("حُفظت إعدادات التجربة");
  } catch (e) {
    return toErrorState(e);
  }
}
