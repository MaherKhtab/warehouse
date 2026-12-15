"use server";
// إجراءات لوحة الأصناف («منزلي»): تعديل الأسعار جماعياً ونقل الأصناف لتصنيف آخر — للمدير والمالك.
// الهوية والدور من الجلسة على الخادم، والعزل داخل قاعدة البيانات (RLS)؛ المعرّفات من النموذج تُفحص في الخدمة.
import { revalidatePath } from "next/cache";
import { adjustPrices, moveToCategory } from "@/core/services/catalog-board";
import type { ActionState } from "@/lib/action-state";
import { fail, ok, optionalText, text, toErrorState } from "../action-utils";
import { requireStore } from "../auth/session";

const fmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function ids(fd: FormData): string[] {
  return fd.getAll("variantId").map(String).filter(Boolean);
}

export async function adjustPricesAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const percent = Number(text(fd, "percent").replace(",", "."));
    const roundTo = Number(text(fd, "roundTo"));
    if (!Number.isFinite(percent)) return fail("اكتب نسبة صحيحة", [{ key: "percent", message: "غير صالحة" }]);
    const changes = await adjustPrices(ctx.db, ctx.tenant.id, { variantIds: ids(fd), percent, roundTo, reason: optionalText(fd, "reason") });
    revalidatePath("/catalog");
    revalidatePath("/labels");
    if (changes.length === 0) return ok("لا تغيير: الأسعار الجديدة تساوي الحالية بعد التقريب");
    const first = changes[0]!;
    return ok(
      changes.length === 1
        ? `تم تعديل سعر «${first.name}»: ${fmt.format(first.oldPrice)} ← ${fmt.format(first.newPrice)}`
        : `تم تعديل أسعار ${changes.length} أصناف، وسُجّل كل تغيير في سجل الأسعار`,
    );
  } catch (error) {
    return toErrorState(error);
  }
}

export async function moveToCategoryAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const res = await moveToCategory(ctx.db, ctx.tenant.id, { variantIds: ids(fd), category: text(fd, "category") });
    revalidatePath("/catalog");
    return ok(`نُقل ${res.templates === 1 ? "صنف واحد" : `${res.templates} أصناف`} إلى «${res.category}»`);
  } catch (error) {
    return toErrorState(error);
  }
}
