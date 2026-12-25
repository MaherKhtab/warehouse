"use server";
// إنشاء القوالب والنسخ ومصفوفات النسخ للمتجر النشط.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { normalizeCategory } from "@/core/catalog-board";
import { isSectorId } from "@/core/presets";
import { createProductTemplate, createProductVariant, createVariantMatrix, setReorderPoint } from "@/core/services/catalog";
import { parseAmount } from "@/core/usd-pricing";
import type { ActionState } from "@/lib/action-state";
import { fail, jsonObject, ok, optionalText, text, toErrorState } from "../action-utils";
import { requireStore } from "../auth/session";

export async function createTemplateAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  let templateId: string;
  try {
    const ctx = await requireStore("manager");
    const sector = text(fd, "sector");
    if (!isSectorId(sector) || !ctx.tenant.sectors.includes(sector)) return fail("اختر قطاعاً مفعّلاً للمتجر");
    const name = text(fd, "name");
    if (!name) return fail("الاسم مطلوب", [{ key: "name", message: "مطلوب" }]);

    const template = await createProductTemplate(ctx.db, ctx.tenant.id, {
      sector,
      name,
      // «المطبخ/أدوات التقطيع» أو «المطبخ > ...» → الصيغة الموحّدة «المطبخ › أدوات التقطيع»
      category: normalizeCategory(optionalText(fd, "category")) ?? undefined,
      brand: optionalText(fd, "brand"),
      unit: optionalText(fd, "unit"),
      // فارغ = غير مُدخل (الخدمة تفرض الإلزام إن جعله المتجر إلزامياً، وإلا تضع 0)
      basePrice: optionalText(fd, "basePrice"),
      baseCost: optionalText(fd, "baseCost"),
      trackSerial: fd.get("trackSerial") === "on",
      trackLot: fd.get("trackLot") === "on",
      isKit: fd.get("isKit") === "on",
      attributes: jsonObject(fd, "attributes"),
      custom: jsonObject(fd, "custom"),
    });
    revalidatePath("/catalog");
    templateId = template.id;
  } catch (error) {
    return toErrorState(error);
  }
  redirect(`/catalog/${templateId}`); // خارج try: redirect يعمل برمي استثناء خاص
}

export async function createVariantAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const templateId = text(fd, "templateId");
    const sku = text(fd, "sku");
    if (!sku) return fail("الرمز مطلوب", [{ key: "sku", message: "مطلوب" }]);
    const variant = await createProductVariant(ctx.db, ctx.tenant.id, {
      templateId,
      sku,
      barcode: optionalText(fd, "barcode"),
      name: optionalText(fd, "name"),
      price: optionalText(fd, "price"),
      priceUsd: optionalText(fd, "priceUsd") ? (parseAmount(text(fd, "priceUsd")) ?? NaN) : undefined,
      cost: optionalText(fd, "cost"),
      reorderPoint: optionalText(fd, "reorderPoint"),
      attributes: jsonObject(fd, "attributes"),
      custom: jsonObject(fd, "custom"),
    });
    revalidatePath(`/catalog/${templateId}`);
    return ok(`تمت إضافة ${variant.sku}`);
  } catch (error) {
    return toErrorState(error);
  }
}

export async function createMatrixAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const templateId = text(fd, "templateId");
    const axes = jsonObject(fd, "axes");
    const axisValues: Record<string, string[]> = {};
    for (const [axis, values] of Object.entries(axes)) {
      if (Array.isArray(values)) axisValues[axis] = values.filter((v): v is string => typeof v === "string");
    }
    const created = await createVariantMatrix(ctx.db, ctx.tenant.id, templateId, text(fd, "baseSku"), axisValues, jsonObject(fd, "custom"));
    revalidatePath(`/catalog/${templateId}`);
    return ok(`تم إنشاء ${created.length} نسخة`);
  } catch (error) {
    return toErrorState(error);
  }
}

/** حد إعادة الطلب لنسخة (فارغ = إلغاء التنبيه). للمدير فما فوق. */
export async function setReorderPointAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const templateId = text(fd, "templateId");
    const variant = await setReorderPoint(ctx.db, ctx.tenant.id, text(fd, "variantId"), optionalText(fd, "reorderPoint") ?? null);
    revalidatePath(`/catalog/${templateId}`);
    revalidatePath("/stock");
    return ok(variant.reorderPoint === null ? `أُلغي تنبيه ${variant.sku}` : `حد ${variant.sku}: ${Number(variant.reorderPoint)}`);
  } catch (error) {
    return toErrorState(error);
  }
}
