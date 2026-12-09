"use server";
// عكس الحركات من الواجهة. تسجيل الحركات نفسها يمر عبر الطابور المحلي ونقطة المزامنة (actions/outbox.ts).
import { revalidatePath } from "next/cache";
import { reverseMovement } from "@/core/services/inventory";
import type { ActionState } from "@/lib/action-state";
import { ok, text, toErrorState } from "../action-utils";
import { requireStore } from "../auth/session";

export async function reverseMovementAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager"); // التصحيح بحركة عكسية للمدير فقط
    const reason = text(fd, "reason") || "تصحيح من الواجهة";
    await reverseMovement(ctx.db, ctx.tenant.id, text(fd, "movementId"), { reason });
    revalidatePath("/stock");
    return ok("تم عكس الحركة");
  } catch (error) {
    return toErrorState(error);
  }
}
