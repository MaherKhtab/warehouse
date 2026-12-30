"use server";
// متاجر/مستودعات المستخدم الموثّق: تعبئته ببيانات تجريبية، اختيار النشط، وحفظ قطاعاته. إنشاء المتاجر من غرفة التحكم وحدها.
import { DomainError } from "@/core/db/errors";
import { count } from "@/lib/arabic";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { EDITION, TERMS } from "@/core/edition";
import { isSectorId } from "@/core/presets";
import { seedDemoWarehouse } from "@/core/services/demo-seed";
import { seedDemoHomeware } from "@/core/services/demo-seed-homeware";
import { seedDemoAccounting } from "@/core/services/demo-seed-accounting";
import { seedTradeAccounting, seedTradeGoods } from "@/core/services/demo-seed-trade";
import { getTenantCustomization } from "@/core/services/customization";
import { currentTemplate } from "@/core/services/own-template";
import { galleryFor } from "@/core/template-gallery";
import { updateTenantSectors } from "@/core/services/tenants";
import type { ActionState } from "@/lib/action-state";
import { fail, ok, text, toErrorState } from "../action-utils";
import { requireStore, setActiveStore } from "../auth/session";

/** البيانات التجريبية بحسب الإصدار: مستودع متكامل، أو متجر أدوات منزلية وكهربائيات صغيرة. */
const seedDemo = EDITION.id === "homeware" ? seedDemoHomeware : EDITION.id === "accounting" ? seedDemoAccounting : seedDemoWarehouse;

/** يملأ المستودع النشط (الفارغ) ببيانات تجريبية. للمالك والمدير. */
export async function seedDemoAction(): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    // على قالب مهنة: بضاعة مهنته بخاناتها (البيانات العامة تنقصها خانات قالبه الإلزامية فترفضها قاعدته)
    const custom = await getTenantCustomization(ctx.db, ctx.tenant.id);
    const trade = currentTemplate(custom, galleryFor(EDITION.id));
    const result = trade
      ? await (EDITION.id === "accounting" ? seedTradeAccounting : seedTradeGoods)(ctx.db, ctx.tenant.id, trade)
      : await seedDemo(ctx.db, ctx.tenant.id).catch((error: unknown) => {
          // متجر عُدّلت خاناته بيد كايروس ولا قالب مهنة عليه: لا بيانات عامة تناسب خاناته الإلزامية
          if (custom.customFields.length && error instanceof DomainError && error.code === "VALIDATION") throw new DomainError("VALIDATION", "خانات متجرك مخصصة لك، فلا تناسبها البيانات التجريبية العامة. أضف أول صنف بنفسك، أو اطلب من كايروس قالباً جاهزاً لمهنتك.");
          throw error;
        });
    revalidatePath("/", "layout");
    return ok(`أُضيف ${TERMS.place} تجريبي: ${count(result.locations, "location")}، ${count(result.variants, "item")}، ${count(result.movements, "movement")}`);
  } catch (error) {
    return toErrorState(error);
  }
}

/** يفعّل متجراً بعد التحقق من العضوية في قاعدة البيانات. */
export async function selectStoreAction(fd: FormData): Promise<void> {
  await setActiveStore(text(fd, "tenantId"));
  revalidatePath("/", "layout");
  redirect("/stock");
}

/** حفظ القطاعات المفعّلة للمتجر النشط (المالك فقط؛ مفروض أيضاً بسياسة RLS على tenants). */
export async function saveSectorsAction(sectors: readonly string[], primary: string): Promise<ActionState> {
  try {
    const ctx = await requireStore("owner");
    const valid = sectors.filter(isSectorId);
    if (valid.length === 0 || !isSectorId(primary) || !valid.includes(primary)) {
      return fail("اختيار القطاعات غير صالح");
    }
    await updateTenantSectors(ctx.db, ctx.tenant.id, valid, primary);
    revalidatePath("/", "layout");
    return ok("تم حفظ القطاعات");
  } catch (error) {
    return toErrorState(error);
  }
}
