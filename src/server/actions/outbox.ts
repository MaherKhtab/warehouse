"use server";
// نقطة مزامنة الطابور المحلي. تُستدعى من محرك المزامنة في الخلفية، لذلك لا تعيد توجيهاً أبداً:
// غياب الجلسة أو المتجر يُعاد كنتيجة "retry" ليبقى السجل محفوظاً ويُرسل لاحقاً.
import { revalidatePath } from "next/cache";
import type { SyncResult } from "@/lib/offline/types";
import { getFeatures, getSession, getStoreContext, getTrialLock } from "../auth/session";
import { executeQueuedMovement } from "../outbox-sync";

export async function syncQueuedMovementAction(input: unknown): Promise<SyncResult> {
  try {
    const session = await getSession();
    if (!session) {
      return { status: "retry", stop: true, error: { code: "AUTH", message: "سجّل الدخول لإكمال المزامنة" } };
    }
    const ctx = await getStoreContext();
    if (!ctx) {
      return {
        status: "retry",
        stop: true,
        error: { code: "NO_ACTIVE_STORE", message: "اختر المتجر لإكمال المزامنة" },
      };
    }
    // انتهت المدة: العملية تبقى محفوظة على الجهاز وتُرسل بعد التجديد
    if (await getTrialLock()) {
      return { status: "retry", stop: true, error: { code: "SUBSCRIPTION_INACTIVE", message: "انتهت المدة. تُسجَّل العملية بعد التجديد." } };
    }
    const result = await executeQueuedMovement(
      { db: ctx.db, tenantId: ctx.tenant.id, userId: ctx.user.id, role: ctx.role, accounting: (await getFeatures()).has("accounting") },
      input,
    );
    if (result.status === "synced") {
      revalidatePath("/stock");
      if (result.receipt) {
        revalidatePath("/accounting", "layout");
        revalidatePath("/catalog", "layout"); // قد يحفظ البيع الفوري صنفاً جديداً
      }
    }
    return result;
  } catch (error) {
    console.error("outbox action failed", error);
    return { status: "retry", stop: true, error: { code: "SERVER", message: "تعذر على الخادم إتمام المزامنة الآن" } };
  }
}
