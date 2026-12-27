"use server";
// إجراءات مالك المنصة للفترة التجريبية: لكل متجر (تمديد/إنهاء/تفعيل دائم/إعادة للتجربة) وإعدادات عامة.
// تعمل عبر اتصال مالك الجداول فقط؛ دور التطبيق لا يستطيع تغيير التجربة (مفروض في قاعدة البيانات).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminDeleteTenant } from "@/core/services/tenant-delete";
import { adminSetTrialSettings, adminTrialAction, type TrialAction } from "@/core/services/trial";
import type { ActionState } from "@/lib/action-state";
import { fail, ok, text, toErrorState } from "../action-utils";
import { platformAdmin } from "../platform-admin";

const ACTIONS: Readonly<Record<TrialAction, string>> = {
  extend: "مُدّدت التجربة",
  end_now: "أُنهيت التجربة الآن (قراءة فقط)",
  make_permanent: "فُعّل المتجر بشكل دائم — أُلغي حد التجربة",
  back_to_trial: "أُعيد المتجر للتجربة من اليوم",
};

export async function trialAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin(fd);
    if (!ctx.ok) return ctx.error;
    const action = text(fd, "action") as TrialAction;
    if (!(action in ACTIONS)) return fail("إجراء غير معروف");
    await adminTrialAction(ctx.admin, text(fd, "tenantId"), action);
    revalidatePath("/admin", "layout");
    return ok(ACTIONS[action]);
  } catch (e) {
    return toErrorState(e);
  }
}

/** حذف متجر نهائياً بعد كتابة اسمه. لا تراجع بعده. */
export async function deleteStoreAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin(fd);
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const gone = await adminDeleteTenant(ctx.admin, tenantId, text(fd, "confirmName"));
    console.info(`store deleted: ${tenantId} (${gone.name})`);
    revalidatePath("/", "layout");
  } catch (e) {
    return toErrorState(e);
  }
  redirect("/admin"); // صفحة الزبون لم تعد موجودة
}

export async function trialSettingsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin(fd);
    if (!ctx.ok) return ctx.error;
    await adminSetTrialSettings(ctx.admin, { days: Number(text(fd, "days")), enforced: text(fd, "enforced") === "on" });
    revalidatePath("/", "layout");
    return ok("حُفظت إعدادات التجربة");
  } catch (e) {
    return toErrorState(e);
  }
}
