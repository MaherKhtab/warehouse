// تصدير CSV: الرصيد الحالي وسجل الحركات، عبر سياق المتجر الموثّق (RLS) فقط.
import { TERMS } from "@/core/edition";
import { zonedDay } from "@/core/time";
import { exportProductsCsv } from "@/core/services/catalog-import";
import { exportMovementsCsv, exportStockCsv } from "@/core/services/export";
import { getFeatures, getTrialLock, requireStore } from "@/server/auth/session";

const FILES = {
  "stock.csv": { build: exportStockCsv, name: "stock" },
  "products.csv": { build: exportProductsCsv, name: "products" },
  "movements.csv": { build: exportMovementsCsv, name: "movements" },
} as const;

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const spec = FILES[file as keyof typeof FILES];
  if (!spec) return new Response("غير موجود", { status: 404 });
  const ctx = await requireStore();
  if (await getTrialLock()) return new Response(`${TERMS.thePlace} مقفل (انتهت التجربة أو الاشتراك موقوف). تواصل مع الدعم لتفعيل الاشتراك.`, { status: 403 });
  if (!(await getFeatures()).has("export")) return new Response("ميزة التصدير مقفلة. تواصل مع كايروس لفتحها.", { status: 403 });
  const csv = await spec.build(ctx.db, ctx.tenant.id);
  const date = zonedDay(new Date());
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${ctx.tenant.slug}-${spec.name}-${date}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
