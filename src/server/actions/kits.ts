"use server";
// إدارة مكونات الأطقم (مدير) وتنفيذ التجميع/التفكيك (موظف فأعلى) للمتجر النشط.
import { revalidatePath } from "next/cache";
import { DomainError } from "@/core/db/errors";
import { assembleKit, disassembleKit, removeKitComponent, setKitComponent } from "@/core/services/kits";
import type { ActionState } from "@/lib/action-state";
import { fail, ok, optionalText, text, toErrorState } from "../action-utils";
import { requireStore } from "../auth/session";

function revalidate(templateId: string): void {
  if (/^[0-9a-f-]{36}$/i.test(templateId)) revalidatePath(`/catalog/${templateId}`);
  revalidatePath("/stock");
}

export async function setKitComponentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    await setKitComponent(ctx.db, ctx.tenant.id, text(fd, "kitVariantId"), text(fd, "componentVariantId"), text(fd, "quantity"));
    revalidate(text(fd, "templateId"));
    return ok("تم حفظ المكوّن");
  } catch (error) {
    return toErrorState(error);
  }
}

export async function removeKitComponentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    await removeKitComponent(ctx.db, ctx.tenant.id, text(fd, "kitVariantId"), text(fd, "componentVariantId"));
    revalidate(text(fd, "templateId"));
    return ok("تمت إزالة المكوّن");
  } catch (error) {
    return toErrorState(error);
  }
}

/** تفاصيل النقص من رسالة قاعدة البيانات: "insufficient stock: SKU (need X, have Y), ..." */
function shortageDetails(error: unknown): string | null {
  if (!(error instanceof DomainError) || error.code !== "INSUFFICIENT_STOCK") return null;
  const m = /insufficient stock: (.+)$/.exec(error.message);
  if (!m?.[1]) return null;
  return m[1]
    .replace(/\(need ([\d.]+), have (-?[\d.]+)\)/g, (_s, need: string, have: string) =>
      `(المطلوب ${Number(need)}، المتوفر ${Number(have)})`,
    )
    .replace(/, /g, "، ");
}

export async function runKitOperationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("staff");
    const kind = text(fd, "kind");
    if (kind !== "assembly" && kind !== "disassembly") return fail("نوع العملية غير صالح");
    const input = {
      kitVariantId: text(fd, "kitVariantId"),
      quantity: text(fd, "quantity"),
      sourceLocationId: text(fd, "sourceLocationId"),
      targetLocationId: text(fd, "targetLocationId"),
      reference: optionalText(fd, "reference"),
      // يولّده النموذج لكل محاولة: النقر المزدوج أو إعادة الإرسال لا يكرر العملية
      idempotencyKey: optionalText(fd, "idempotencyKey"),
      actor: ctx.user.name,
    };
    const result = kind === "assembly" ? await assembleKit(ctx.db, ctx.tenant.id, input) : await disassembleKit(ctx.db, ctx.tenant.id, input);
    revalidate(text(fd, "templateId"));
    return ok(
      `${kind === "assembly" ? "تم تجميع" : "تم تفكيك"} ${input.quantity} طقم (${result.legs} حركات في الدفتر)`,
    );
  } catch (error) {
    const details = shortageDetails(error);
    if (details) return fail(`الكميات غير كافية في الموقع المصدر: ${details}`);
    return toErrorState(error);
  }
}
