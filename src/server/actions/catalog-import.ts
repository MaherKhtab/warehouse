"use server";
// استيراد الأصناف من Excel/CSV للمتجر النشط — للمدير والمالك. الملف يُقرأ في المتصفح، والصفوف تُتحقق كلها هنا
// من جديد (لا ثقة بالمعاينة)، ثم تُستورد في معاملة واحدة تحت RLS.
import { revalidatePath } from "next/cache";
import { EDITION } from "@/core/edition";
import { MAX_IMPORT_ROWS, buildImportRows } from "@/core/catalog-import";
import { DomainError } from "@/core/db/errors";
import { getTenantCustomization } from "@/core/services/customization";
import { importCatalog } from "@/core/services/catalog-import";
import type { ActionState } from "@/lib/action-state";
import { count } from "@/lib/arabic";
import { fail, ok, optionalText, text, toErrorState } from "../action-utils";
import { getSession, requireStore } from "../auth/session";

export async function importCatalogAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    let grid: unknown;
    try {
      grid = JSON.parse(text(fd, "grid"));
    } catch {
      return fail("تعذرت قراءة الملف؛ أعد اختياره");
    }
    if (!Array.isArray(grid) || grid.length > MAX_IMPORT_ROWS + 1 || !grid.every((r) => Array.isArray(r) && r.length <= 60 && r.every((c) => typeof c === "string" && c.length <= 500))) {
      return fail("محتوى الملف غير صالح أو أكبر من المسموح");
    }
    const { rows, issues } = buildImportRows(grid as string[][], await getTenantCustomization(ctx.db, ctx.tenant.id));
    if (issues.length) return fail(`أسطر فيها أخطاء: ${issues.length}. صحّحها ثم أعد الاستيراد`, issues.slice(0, 50).map((i) => ({ key: `السطر ${i.line}`, message: i.message })));
    const sector = ctx.tenant.sectors.includes(EDITION.sector) ? EDITION.sector : ctx.tenant.primarySector;
    const session = await getSession();
    const res = await importCatalog(ctx.db, ctx.tenant.id, {
      sector,
      rows,
      locationId: optionalText(fd, "locationId") ?? null,
      actor: session?.user.name ?? "استيراد",
      updateExisting: fd.get("updateExisting") === "on",
    });
    revalidatePath("/catalog");
    revalidatePath("/", "layout");
    return ok(
      [res.variants ? `أُضيف إلى الدليل: ${count(res.variants, "item")}` : "", res.updated ? `عُبّئت الخانات الإضافية لأصناف موجودة من قبل: ${count(res.updated, "item")}` : ""].filter(Boolean).join("، و") +
        (res.received ? `، وسُجّلت الكميات الافتتاحية (${res.totalQuantity}) بحركات استلام في الدفتر` : ""),
    );
  } catch (error) {
    if (error instanceof DomainError && error.code === "VALIDATION" && Array.isArray(error.details)) {
      const details = (error.details as { line?: number; message?: string }[]).filter((d) => typeof d.message === "string");
      return fail(error.message, details.map((d) => ({ key: d.line ? `السطر ${d.line}` : "الملف", message: d.message! })));
    }
    return toErrorState(error);
  }
}
