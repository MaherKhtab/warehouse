"use server";
import { revalidatePath } from "next/cache";
import { ALHADI } from "@/core/edition";
import { savePaper } from "@/core/services/paper";
import type { ActionState } from "@/lib/action-state";
import { fail, ok, text, toErrorState } from "../action-utils";
import { requireStore } from "../auth/session";

export async function savePaperAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  if (!ALHADI) return fail("غير متاح هنا");
  try {
    const ctx = await requireStore("owner");
    await savePaper(ctx.db, ctx.tenant.id, { phone: text(fd, "phone"), address: text(fd, "address"), note: text(fd, "note") });
    revalidatePath("/accounting", "layout");
    return ok("حُفظت، وتظهر على كل ورقة تطبعها");
  } catch (error) {
    return toErrorState(error);
  }
}
