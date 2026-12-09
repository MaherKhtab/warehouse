"use server";
// إدارة أعضاء المتجر النشط. القيود (المالك فقط، آخر مالك) مفروضة في قاعدة البيانات أيضاً.
import { revalidatePath } from "next/cache";
import {
  addMemberByEmail,
  isMemberRole,
  removeMember,
  updateMemberRole,
} from "@/core/services/memberships";
import type { ActionState } from "@/lib/action-state";
import { fail, ok, text, toErrorState } from "../action-utils";
import { requireStore } from "../auth/session";

export async function addMemberAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("owner");
    const role = text(fd, "role");
    if (!isMemberRole(role)) return fail("اختر دوراً صالحاً");
    await addMemberByEmail(ctx.db, ctx.tenant.id, text(fd, "email"), role);
    revalidatePath("/settings/members");
    return ok("تمت إضافة العضو");
  } catch (error) {
    return toErrorState(error);
  }
}

export async function updateMemberRoleAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("owner");
    const role = text(fd, "role");
    if (!isMemberRole(role)) return fail("اختر دوراً صالحاً");
    await updateMemberRole(ctx.db, ctx.tenant.id, text(fd, "userId"), role);
    revalidatePath("/settings/members");
    return ok("تم تحديث الدور");
  } catch (error) {
    return toErrorState(error);
  }
}

export async function removeMemberAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("owner");
    const userId = text(fd, "userId");
    if (userId === ctx.user.id) return fail("لا يمكنك إزالة نفسك من هنا");
    await removeMember(ctx.db, ctx.tenant.id, userId);
    revalidatePath("/settings/members");
    return ok("تمت إزالة العضو");
  } catch (error) {
    return toErrorState(error);
  }
}
