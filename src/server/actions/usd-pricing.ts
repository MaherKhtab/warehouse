"use server";
// التسعير بالدولار: تحديث سعر الصرف (يعيد تسعير الأصناف المربوطة)، وربط/فك أصناف — للمدير والمالك.
import { count } from "@/lib/arabic";
import { revalidatePath } from "next/cache";
import { linkUsd, savePrices, setUsdRate, unlinkUsd, type PriceEdit } from "@/core/services/usd-pricing";
import { parseAmount } from "@/core/usd-pricing";
import type { ActionState } from "@/lib/action-state";
import { fail, ok, optionalText, text, toErrorState } from "../action-utils";
import { requireStore } from "../auth/session";

const num = (raw: string | undefined) => parseAmount(raw) ?? NaN;
const ids = (fd: FormData) => fd.getAll("variantId").map(String).filter(Boolean);
const refresh = () => {
  revalidatePath("/catalog", "layout");
  revalidatePath("/accounting", "layout");
  revalidatePath("/labels");
};

export async function setUsdRateAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const rate = num(text(fd, "rate"));
    if (!(rate > 0)) return fail("اكتب سعر صرف صحيحاً", [{ key: "rate", message: "رقم موجب" }]);
    const res = await setUsdRate(ctx.db, ctx.tenant.id, { rate, roundTo: Number(text(fd, "roundTo")) });
    refresh();
    return ok(
      res.linked === 0
        ? "حُفظ سعر الصرف. لا أصناف مربوطة بالدولار بعد — اربط أصنافاً من القائمة"
        : `حُفظ سعر الصرف، وتغيّر سعر ${count(res.changed, "item")} من أصل ${res.linked} تتبع الدولار`,
    );
  } catch (error) {
    return toErrorState(error);
  }
}

export async function linkUsdAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const usdRaw = optionalText(fd, "usd");
    const res = await linkUsd(ctx.db, ctx.tenant.id, { variantIds: ids(fd), usd: usdRaw ? num(usdRaw) : undefined });
    refresh();
    return ok(usdRaw ? `سُعّر بـ${usdRaw} دولار: ${count(res.linked, "item")}` : `صار يتبع الدولار بسعره الحالي: ${count(res.linked, "item")}`);
  } catch (error) {
    return toErrorState(error);
  }
}

export async function unlinkUsdAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const res = await unlinkUsd(ctx.db, ctx.tenant.id, { variantIds: ids(fd) });
    refresh();
    return ok(`لم يعد يتبع الدولار: ${count(res.unlinked, "item")}. الأسعار الحالية ثابتة`);
  } catch (error) {
    return toErrorState(error);
  }
}

/** حفظ أسعار صفحة التسعير دفعة واحدة (JSON: ما تغيّر فقط). */
export async function savePricesAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    let raw: unknown;
    try {
      raw = JSON.parse(text(fd, "edits"));
    } catch {
      raw = null;
    }
    if (!Array.isArray(raw) || raw.length === 0) return fail("لا تعديل لحفظه");
    const numeric = (v: unknown) => (typeof v === "number" ? v : null);
    const edits: PriceEdit[] = raw.map((e: { variantId?: unknown; usd?: unknown; price?: unknown }) => ({ variantId: String(e?.variantId ?? ""), usd: numeric(e?.usd), price: numeric(e?.price) }));
    const res = await savePrices(ctx.db, ctx.tenant.id, edits);
    refresh();
    return ok(`حُفظ سعر ${count(res.saved, "item")}`);
  } catch (error) {
    return toErrorState(error);
  }
}
