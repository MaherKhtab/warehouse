// وضع الواجهة: «بسيط» (افتراضي) لمن لا يعرف أنظمة المستودعات، أو «كامل» لكل الأدوات المتقدمة.
// تفضيل عرض فقط في كوكي المتصفح — لا يغيّر صلاحيات ولا بيانات (الصفحات المتقدمة تبقى متاحة بروابطها).
import { cookies } from "next/headers";
import { cache } from "react";

export type UiMode = "simple" | "full";
export const UI_MODE_COOKIE = "wh_mode";

export const getUiMode = cache(async (): Promise<UiMode> => {
  const v = (await cookies()).get(UI_MODE_COOKIE)?.value;
  return v === "full" ? "full" : "simple";
});
