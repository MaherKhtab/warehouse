// أدوات مشتركة لـ Server Actions: قراءة FormData وترجمة الأخطاء إلى رسائل عربية.
// الهوية والمتجر يأتيان من requireStore()/requireUser() في ./auth/session — لا من المدخلات.
import { isAPIError } from "better-auth/api";
import { unstable_rethrow } from "next/navigation";
import { DomainError } from "@/core/db/errors";
import { domainErrorMessage } from "@/core/db/error-messages";
import { ImpactConfirmationRequired } from "@/core/services/customization-impact";
import type { ActionState, FieldIssue } from "@/lib/action-state";
import { readField } from "@/lib/numbers";



/** رموز أخطاء Better Auth الشائعة → رسائل عربية (الرسالة لا تكشف وجود الحساب). */
const AUTH_MESSAGES: Readonly<Record<string, string>> = {
  INVALID_EMAIL_OR_PASSWORD: "البريد أو كلمة المرور غير صحيحة",
  INVALID_EMAIL: "البريد الإلكتروني غير صالح",
  INVALID_PASSWORD: "البريد أو كلمة المرور غير صحيحة",
  PASSWORD_TOO_SHORT: "كلمة المرور قصيرة جداً (8 أحرف على الأقل)",
  PASSWORD_TOO_LONG: "كلمة المرور طويلة جداً",
  USER_ALREADY_EXISTS: "يوجد حساب بهذا البريد مسبقاً",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "يوجد حساب بهذا البريد مسبقاً",
};


export function ok(message: string): ActionState {
  return { status: "ok", message, at: Date.now() };
}

export function fail(message: string, issues?: readonly FieldIssue[]): ActionState {
  return { status: "error", message, issues, at: Date.now() };
}

function isIssueList(v: unknown): v is FieldIssue[] {
  return Array.isArray(v) && v.every((i) => typeof i === "object" && i !== null && "key" in i && "message" in i);
}

function authErrorCode(error: unknown): { code?: string; status: number } | null {
  if (!isAPIError(error)) return null;
  const code = error.body?.code;
  return { code: typeof code === "string" ? code : undefined, status: error.statusCode };
}

/**
 * يحوّل أي خطأ إلى حالة نموذج. أخطاء التوجيه في Next (redirect/notFound) تُعاد رميها كما هي.
 * الأخطاء غير المتوقعة تُسجَّل ولا تُعرض تفاصيلها للمستخدم.
 */
export function toErrorState(error: unknown): ActionState {
  unstable_rethrow(error);
  if (error instanceof ImpactConfirmationRequired) {
    return {
      status: "confirm",
      message: "لهذا التغيير أثر على بيانات العميل. راجعه ثم أكّد.",
      warnings: error.warnings.map((w) => w.text),
      token: error.token,
      at: Date.now(),
    };
  }
  if (error instanceof DomainError) {
    if (error.code === "VALIDATION") {
      // قيمة تجاوزت تحقق الخدمة ورفضتها قاعدة البيانات: الرسالة واضحة للمستخدم، والتفصيل في سجل الخادم لنا
      if (error.cause) console.warn("value rejected by the database:", error.details);
      return fail(error.message, isIssueList(error.details) ? error.details : undefined);
    }
    return fail(domainErrorMessage(error));
  }
  const auth = authErrorCode(error);
  if (auth) {
    if (auth.status === 429) return fail("محاولات كثيرة. انتظر قليلاً ثم حاول مجدداً.");
    return fail((auth.code && AUTH_MESSAGES[auth.code]) ?? "تعذر إتمام العملية. تحقق من البيانات وحاول مجدداً.");
  }
  console.error(error);
  return fail("حدث خطأ غير متوقع. حاول مرة أخرى.");
}

/** قيمة خانة من النموذج: مقصوصة، وأرقامها لاتينية مهما كانت لوحة المفاتيح (انظر lib/numbers). */
export function text(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? readField(key, v) : "";
}

/** سطور متعددة: خانات بالاسم نفسه مكررة لكل سطر. السطر الذي خانته الأولى فارغة يُتجاهل. */
export function formRows(fd: FormData, ...names: string[]): Record<string, string>[] {
  const cols = names.map((n) => fd.getAll(n).map((v) => (typeof v === "string" ? readField(n, v) : "")));
  const count = Math.max(0, ...cols.map((c) => c.length));
  const out: Record<string, string>[] = [];
  for (let i = 0; i < count; i++) {
    const row: Record<string, string> = {};
    names.forEach((n, j) => (row[n] = cols[j]?.[i] ?? ""));
    if (row[names[0] as string]) out.push(row);
  }
  return out;
}

export function optionalText(fd: FormData, key: string): string | undefined {
  const v = text(fd, key);
  return v === "" ? undefined : v;
}

/** يقرأ حقلاً مخفياً يحمل JSON (مثل attributes) ويرفض غير الكائنات. */
export function jsonObject(fd: FormData, key: string): Record<string, unknown> {
  const raw = text(fd, key);
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v === "object" && v !== null && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // يقع في الخطأ أدناه
  }
  throw new DomainError("VALIDATION", "بيانات الخصائص غير صالحة");
}
