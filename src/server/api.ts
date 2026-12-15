// طبقة واجهة API العامة (/api/v1): مصادقة بمفتاح Bearer، فرض ميزة «api» للمتجر، وأخطاء JSON موحّدة.
// المفتاح يحدد المتجر (لا يُقبل tenantId من الطلب)، وكل معاملة تعمل تحت RLS بدور التطبيق وبفاعل api_<prefix>.
import { DomainError } from "@/core/db/errors";
import { domainErrorMessage } from "@/core/db/error-messages";
import type { Database } from "@/core/db/types";
import { getEnabledFeatures } from "@/core/services/features";
import { getLicenseState } from "@/core/services/license";
import { getTrialState } from "@/core/services/trial";
import { apiDatabase, authenticateApiKey, type ApiPrincipal } from "@/core/services/integrations";
import { getRuntime } from "./db";

export interface ApiContext {
  db: Database;
  tenantId: string;
  principal: ApiPrincipal;
}

const STATUS: Partial<Record<DomainError["code"], number>> = {
  VALIDATION: 422,
  NOT_FOUND: 404,
  ALREADY_EXISTS: 409,
  INSUFFICIENT_STOCK: 409,
  RESERVED: 409,
  ON_HOLD: 409,
  PACK_RULE: 409,
  DOCK_CONFLICT: 409,
  FEATURE_DISABLED: 403,
  PERMISSION_DENIED: 403,
  TENANT_MISMATCH: 403,
};

export function apiError(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

/** يحوّل أي خطأ إلى استجابة JSON؛ الأخطاء غير المتوقعة لا تكشف تفاصيلها. */
export function apiFailure(error: unknown): Response {
  if (error instanceof DomainError) {
    return apiError(STATUS[error.code] ?? 400, error.code, domainErrorMessage(error));
  }
  console.error("api error", error);
  return apiError(500, "INTERNAL", "حدث خطأ غير متوقع");
}

/** يتحقق من المفتاح والميزة والصلاحية؛ يعيد Response عند الرفض. */
export async function apiContext(req: Request, opts: { write: boolean }): Promise<ApiContext | Response> {
  const raw = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!raw) return apiError(401, "UNAUTHORIZED", "أرسل المفتاح في ترويسة Authorization: Bearer <key>");
  const { app } = await getRuntime();
  const principal = await authenticateApiKey(app, raw);
  if (!principal) return apiError(401, "UNAUTHORIZED", "مفتاح API غير صالح أو ملغى");
  const db = apiDatabase(app, principal);
  const license = await getLicenseState(db, principal.tenantId);
  if (license && !license.active) return apiError(403, "SUBSCRIPTION_INACTIVE", "اشتراك هذا المتجر موقوف أو منتهٍ. جدّد الاشتراك الشهري لاستخدام API.");
  const trial = await getTrialState(db, principal.tenantId);
  if (trial?.expired) return apiError(403, "TRIAL_EXPIRED", "انتهت الفترة التجريبية لهذا المتجر. تواصل مع الدعم لتفعيل الاشتراك.");
  const features = await getEnabledFeatures(db, principal.tenantId);
  if (!features.has("api")) return apiError(403, "FEATURE_DISABLED", "واجهة API غير مفعّلة لهذا المتجر");
  if (opts.write && !principal.canWrite) return apiError(403, "READ_ONLY_KEY", "هذا المفتاح للقراءة فقط");
  return { db, tenantId: principal.tenantId, principal };
}

export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  const body: unknown = await req.json().catch(() => null);
  return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

export const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
