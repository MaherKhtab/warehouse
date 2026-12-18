"use server";
import { revalidatePath } from "next/cache";
import { createLocation, type PhysicalLocationKind } from "@/core/services/locations";
import type { ActionState } from "@/lib/action-state";
import { fail, jsonObject, ok, optionalText, text, toErrorState } from "../action-utils";
import { requireStore } from "../auth/session";

const KINDS: readonly PhysicalLocationKind[] = ["warehouse", "zone", "shelf", "bin"];
const CODE_RE = /^[A-Za-z0-9_.-]{1,32}$/;

function isKind(v: string): v is PhysicalLocationKind {
  return (KINDS as readonly string[]).includes(v);
}

export async function createLocationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const code = text(fd, "code").toUpperCase();
    const name = text(fd, "name");
    const kind = text(fd, "kind");
    if (!CODE_RE.test(code)) return fail("الرمز: أحرف إنجليزية وأرقام و(-_.) حتى 32 حرفاً", [{ key: "code", message: "غير صالح" }]);
    if (!name) return fail("الاسم مطلوب", [{ key: "name", message: "مطلوب" }]);
    if (!isKind(kind)) return fail("نوع الموقع غير صالح");
    const location = await createLocation(ctx.db, ctx.tenant.id, {
      code,
      name,
      kind,
      parentId: optionalText(fd, "parentId"),
      custom: jsonObject(fd, "custom"),
    });
    revalidatePath("/locations");
    return ok(`تمت إضافة ${location.path}`);
  } catch (error) {
    return toErrorState(error);
  }
}
