"use server";
// إنشاء القوالب والنسخ ومصفوفات النسخ للمتجر النشط.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { normalizeCategory } from "@/core/catalog-board";
import { isSectorId } from "@/core/presets";
import {
  createProduct,
  createProductTemplate,
  createProductVariant,
  createVariantMatrix,
  removeProduct,
  restoreProduct,
  setReorderPoint,
  updateProductTemplate,
  updateProductVariant,
} from "@/core/services/catalog";
import { count } from "@/lib/arabic";
import { parseAmount } from "@/core/usd-pricing";
import type { ActionState } from "@/lib/action-state";
import { fail, jsonObject, ok, optionalText, text, toErrorState } from "../action-utils";
import { requireStore } from "../auth/session";

/** السعر بالدولار، وأول سعر صرف إن كُتب معه. مكتوب بشكل خاطئ = NaN فترفضه الخدمة برسالة. */
function usdFields(fd: FormData): { priceUsd?: number; usdRate?: number } {
  const read = (name: string) => (optionalText(fd, name) ? (parseAmount(text(fd, name)) ?? NaN) : undefined);
  return { priceUsd: read("priceUsd"), usdRate: read("usdRate") };
}

/** ما يعرض الأصناف يتحدث كله: القائمة، المخزون، نقطة البيع، والملصقات. */
function refreshCatalog(templateId?: string): void {
  if (templateId) revalidatePath(`/catalog/${templateId}`);
  revalidatePath("/catalog", "layout");
  revalidatePath("/stock");
  revalidatePath("/labels");
  revalidatePath("/accounting", "layout");
}

/** تعديل الصنف: الاسم والفئة والعلامة والسعر والتكلفة. */
export async function updateTemplateAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const templateId = text(fd, "templateId");
    const t = await updateProductTemplate(ctx.db, ctx.tenant.id, templateId, {
      name: text(fd, "name"),
      category: normalizeCategory(optionalText(fd, "category")),
      brand: optionalText(fd, "brand") ?? null,
      basePrice: text(fd, "basePrice") || 0,
      baseCost: text(fd, "baseCost") || 0,
      partNumber: fd.has("partNumber") ? text(fd, "partNumber") : undefined,
    });
    refreshCatalog(templateId);
    return ok(`حُفظ «${t.name}»`);
  } catch (error) {
    return toErrorState(error);
  }
}

/** تعديل نسخة: الرمز والاسم والباركود والسعر والتكلفة. */
export async function updateVariantAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const templateId = text(fd, "templateId");
    const v = await updateProductVariant(ctx.db, ctx.tenant.id, text(fd, "variantId"), {
      sku: text(fd, "sku"),
      name: optionalText(fd, "name") ?? null,
      barcode: optionalText(fd, "barcode") ?? null,
      price: optionalText(fd, "price") ?? null,
      ...(fd.has("priceUsd") ? { ...usdFields(fd), priceUsd: usdFields(fd).priceUsd ?? null } : {}),
      cost: optionalText(fd, "cost") ?? null,
    });
    refreshCatalog(templateId);
    return ok(`حُفظ ${v.sku}`);
  } catch (error) {
    return toErrorState(error);
  }
}

export async function removeTemplateAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  let result: "deleted" | "archived";
  const templateId = text(fd, "templateId");
  try {
    const ctx = await requireStore("manager");
    result = await removeProduct(ctx.db, ctx.tenant.id, templateId);
    refreshCatalog(templateId);
  } catch (error) {
    return toErrorState(error);
  }
  if (result === "deleted") redirect("/catalog");
  return ok("أُوقف الصنف: اختفى من البيع والقوائم، وبقي سجله في الحركات والفواتير");
}

export async function restoreTemplateAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const templateId = text(fd, "templateId");
    await restoreProduct(ctx.db, ctx.tenant.id, templateId);
    refreshCatalog(templateId);
    return ok("عاد الصنف إلى البيع والقوائم");
  } catch (error) {
    return toErrorState(error);
  }
}

export async function createTemplateAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  let templateId: string;
  try {
    const ctx = await requireStore("manager");
    const sector = text(fd, "sector");
    if (!isSectorId(sector) || !ctx.tenant.sectors.includes(sector)) return fail("اختر قطاعاً مفعّلاً للمتجر");
    const name = text(fd, "name");
    if (!name) return fail("الاسم مطلوب", [{ key: "name", message: "مطلوب" }]);

    const input = {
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
    };
    // الافتراضي: صنف جاهز للبيع والاستلام فوراً بنسخته الأولى. ومن له ألوان أو مقاسات يضيفها من صفحة الصنف
    const template =
      fd.get("later") === "on"
        ? await createProductTemplate(ctx.db, ctx.tenant.id, input)
        : (
            await createProduct(ctx.db, ctx.tenant.id, input, {
              sku: optionalText(fd, "sku"),
              barcode: optionalText(fd, "barcode"),
              reorderPoint: optionalText(fd, "reorderPoint"),
              ...usdFields(fd),
              attributes: Object.fromEntries((["color", "capacity"] as const).flatMap((k) => (optionalText(fd, `first.${k}`) ? [[k, text(fd, `first.${k}`)]] : []))),
            })
          ).template;
    refreshCatalog();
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
      ...usdFields(fd),
      cost: optionalText(fd, "cost"),
      reorderPoint: optionalText(fd, "reorderPoint"),
      attributes: jsonObject(fd, "attributes"),
      custom: jsonObject(fd, "custom"),
    });
    refreshCatalog(templateId);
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
    refreshCatalog(templateId);
    return ok(`أُنشئ: ${count(created.length, "variant")}`);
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
