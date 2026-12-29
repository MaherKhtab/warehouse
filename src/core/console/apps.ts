// زبائن التطبيقات كما تعرضهم غرفة التحكم: حالة بكلمات، ومن يحتاجك اليوم. حساب نقي بلا قاعدة بيانات.
import { whatsappLink } from "../accounting/whatsapp";
import { dayMonth } from "../customization-snapshot";
import { APP_NAMES } from "../license/app-certificate";
import type { AppLicense } from "../services/app-licenses";
import type { Attention } from "../services/console";
import { daysAfter, daysCount } from "./ops";

const DAY = 86_400_000;
export type AppTone = "ok" | "warn" | "bad";

export const appHref = (no: number): string => `/admin/apps/${no}`;
/** رقم زبون التطبيق يُكتب بحرف حتى لا يختلط برقم زبون موقع. */
export const appNo = (no: number): string => `ت${no}`;

export function appDaysLeft(l: AppLicense, now: number): number | null {
  return l.permanent || !l.expiresAt ? null : Math.max(0, Math.ceil((l.expiresAt.getTime() - now) / DAY));
}

export function appStatus(l: AppLicense, now: number): { text: string; tone: AppTone } {
  const left = appDaysLeft(l, now);
  if (l.status === "suspended") return { text: "موقوف", tone: "bad" };
  if (l.status === "expired") return { text: `${l.email ? "انتهت نسخته" : "انتهت تجربته"} ${dayMonth(l.expiresAt!)}`, tone: "bad" };
  if (l.status === "waiting") return { text: "لم يستعمل كلمة المرور بعد", tone: "warn" };
  if (l.permanent) return { text: "نسخة دائمة", tone: "ok" };
  if (l.status === "trial") return { text: `تجربة · ${daysCount(left ?? 0)}`, tone: "warn" };
  return { text: `مشترك حتى ${dayMonth(l.expiresAt!)}`, tone: (left ?? 99) <= 5 ? "warn" : "ok" };
}

/** من يحتاجك من زبائن التطبيقات. لكل سطر رسالة واتساب جاهزة ترسلها أنت. */
export function appAttention(list: readonly AppLicense[], now: number): Attention[] {
  const out: Attention[] = [];
  for (const l of list) {
    const left = appDaysLeft(l, now);
    const ended = l.expiresAt ? Math.floor((now - l.expiresAt.getTime()) / DAY) : 0;
    const push = (tone: Attention["tone"], title: string, detail: string, message: string) =>
      out.push({
        ref: `app:${l.id}`, no: l.no, label: appNo(l.no), href: appHref(l.no), name: `${l.customerName}، ${l.storeName}`, siteName: APP_NAMES[l.app], tone, title, detail, say: null, action: null,
        whatsapp: l.whatsapp ? whatsappLink(l.whatsapp, `${message}\n— فريق كايروس`) : null,
      });
    if (l.status === "trial" && left !== null && left <= 2) push("warn", left <= 1 ? "تجربته تنتهي اليوم أو غداً" : `تجربته تنتهي بعد ${daysAfter(left)}`, "افتح له النسخة إن وافق", `مرحباً ${l.customerName}، تجربتك لتطبيق كايروس تنتهي ${dayMonth(l.expiresAt!)}. هل نفعّل نسختك؟`);
    else if (l.status === "trial" && now - l.createdAt.getTime() < 2 * DAY) push("info", "بدأ تجربة جديدة", `على ${l.deviceName ?? "جهازه"}`, `مرحباً ${l.customerName}، أهلاً بك في كايروس. هل نساعدك في أول خطوة؟`);
    else if (l.status === "expired" && ended <= (l.email ? 30 : 14)) push("bad", l.email ? "انتهت نسخته والتطبيق مقفل عليه" : "انتهت تجربته والتطبيق مقفل عليه", `منذ ${dayMonth(l.expiresAt!)}`, `مرحباً ${l.customerName}، انتهت مدة نسختك من كايروس. بياناتك محفوظة على جهازك. هل نجددها؟`);
    else if (l.status === "active" && left !== null && left <= 5) push("warn", `نسخته تنتهي بعد ${daysAfter(left)}`, appStatus(l, now).text, `مرحباً ${l.customerName}، نسختك من كايروس تنتهي ${dayMonth(l.expiresAt!)}. هل نجددها؟`);
  }
  return out;
}
