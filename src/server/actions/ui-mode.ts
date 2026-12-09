"use server";
// تبديل وضع الواجهة (بسيط/كامل) — تفضيل عرض للمستخدم في هذا المتصفح.
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { UI_MODE_COOKIE } from "../ui-mode";

export async function setUiModeAction(fd: FormData): Promise<void> {
  const mode = fd.get("mode") === "full" ? "full" : "simple";
  (await cookies()).set(UI_MODE_COOKIE, mode, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
  revalidatePath("/", "layout");
}
