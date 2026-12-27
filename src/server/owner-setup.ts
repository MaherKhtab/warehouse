// موقع جديد لم يُنشأ فيه حساب مالك المنصة بعد: الحالة الوحيدة التي يُسمح فيها بإنشاء حساب ذاتياً من ‎/signup.
import { DESKTOP } from "@/core/edition";
import { findUserIdTx } from "@/core/services/accounts";
import { platformAdminEmails } from "./auth/session";
import { getRuntime } from "./db";

export async function ownerSetupOpen(): Promise<boolean> {
  const { admin } = await getRuntime();
  const emails = platformAdminEmails();
  if (DESKTOP || !admin || emails.length === 0) return false;
  return admin.transaction(async (tx) => {
    for (const email of emails) if (await findUserIdTx(tx, email)) return false;
    return true;
  });
}
