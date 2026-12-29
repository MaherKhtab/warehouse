"use server";
// تسجيل الدخول/الحساب الجديد/الخروج عبر Better Auth من Server Actions (nextCookies يضبط الكوكي).
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { DESKTOP } from "@/core/edition";
import { hashNewPassword, insertUserTx } from "@/core/services/accounts";
import { listUserStores } from "@/core/services/memberships";
import type { ActionState } from "@/lib/action-state";
import { fail, text, toErrorState } from "../action-utils";
import { getAuth } from "../auth";
import { VIEW_COOKIE, isPlatformAdminEmail } from "../auth/session";
import { getDatabase, getRuntime } from "../db";
import { ownerSetupOpen } from "../owner-setup";

/** يمنع إعادة التوجيه المفتوح: مسار داخلي فقط. */
function safeNext(raw: string): string {
  return raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\") ? raw : "/stores";
}

/** إن كان للمستخدم متجر واحد يُفعَّل تلقائياً في جلسته الجديدة. */
async function autoSelectSingleStore(userId: string, sessionToken: string): Promise<boolean> {
  const stores = await listUserStores(await getDatabase(), userId);
  if (stores.length !== 1 || !stores[0]) return false;
  const ctx = await (await getAuth()).$context;
  await ctx.internalAdapter.updateSession(sessionToken, { activeTenantId: stores[0].tenant.id });
  return true;
}

const guesses = { count: 0, until: 0 };

export async function signInAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const email = text(fd, "email").toLowerCase();
  const password = typeof fd.get("password") === "string" ? String(fd.get("password")) : "";
  if (!email || !password) return fail("أدخل البريد وكلمة المرور");
  // التطبيق على شبكة المحل: تخمين كلمة المرور من هاتف قريب يتوقف بعد 15 محاولة فاشلة كل عشر دقائق
  if (DESKTOP && guesses.until > Date.now() && guesses.count >= 15) return fail("محاولات كثيرة. انتظر عشر دقائق ثم حاول مجدداً.");
  let destination: string;
  try {
    const auth = await getAuth();
    const result = await auth.api.signInEmail({ body: { email, password }, headers: await headers() });
    const next = text(fd, "next");
    if (isPlatformAdminEmail(result.user.email)) {
      // مالك المنصة يدخل إلى لوحة الإدارة، لا إلى مستودع كزبون
      destination = next ? safeNext(next) : "/admin";
    } else {
      const selected = await autoSelectSingleStore(result.user.id, result.token);
      destination = next ? safeNext(next) : selected ? "/stock" : "/stores";
    }
  } catch (error) {
    if (DESKTOP) {
      if (guesses.until <= Date.now()) Object.assign(guesses, { count: 0, until: Date.now() + 600_000 });
      guesses.count += 1;
    }
    return toErrorState(error);
  }
  redirect(destination);
}

/** حساب مالك المنصة على موقع جديد. كل حساب آخر يُنشأ من غرفة التحكم. */
export async function signUpAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const name = text(fd, "name");
  const email = text(fd, "email").toLowerCase();
  const password = typeof fd.get("password") === "string" ? String(fd.get("password")) : "";
  if (!name) return fail("الاسم مطلوب", [{ key: "name", message: "مطلوب" }]);
  if (password.length < 8) return fail("كلمة المرور 8 أحرف على الأقل", [{ key: "password", message: "قصيرة" }]);
  if (password !== fd.get("confirmPassword")) {
    return fail("تأكيد كلمة المرور غير مطابق", [{ key: "confirmPassword", message: "غير مطابق" }]);
  }
  try {
    if (!isPlatformAdminEmail(email) || !(await ownerSetupOpen())) return fail("الحسابات تنشئها كايروس. تواصل معنا لنفتح لك حسابك.");
    const { admin } = await getRuntime();
    const passwordHash = await hashNewPassword(password);
    await admin!.transaction((tx) => insertUserTx(tx, { name, email, passwordHash }));
    await (await getAuth()).api.signInEmail({ body: { email, password }, headers: await headers() });
  } catch (error) {
    return toErrorState(error);
  }
  redirect("/admin");
}

export async function signOutAction(): Promise<void> {
  (await cookies()).delete(VIEW_COOKIE);
  const auth = await getAuth();
  await auth.api.signOut({ headers: await headers() });
  redirect("/login");
}
