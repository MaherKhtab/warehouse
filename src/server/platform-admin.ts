// حارس إجراءات مالك المنصة: يتحقق منه، ويحدد الموقع المقصود (الحقل «site»؛ غائب = الموقع الجاري).
import { EDITION } from "@/core/edition";
import type { Database } from "@/core/db/types";
import type { AdminActor } from "@/core/services/customization";
import type { ActionState } from "@/lib/action-state";
import { fail, text } from "./action-utils";
import { getConsoleSites } from "./admin-sites";
import { isPlatformAdmin, requireUser } from "./auth/session";

export type AdminContext = { ok: true; admin: Database; actor: AdminActor } | { ok: false; error: ActionState };

export async function platformAdmin(fd: FormData): Promise<AdminContext> {
  const session = await requireUser();
  if (!(await isPlatformAdmin())) return { ok: false, error: fail("هذه اللوحة لمالك المنصة فقط") };
  const sites = await getConsoleSites();
  if (sites.length === 0) return { ok: false, error: fail("اتصال الإدارة غير مهيأ (MIGRATION_DATABASE_URL)") };
  const site = sites.find((s) => s.id === (text(fd, "site") || EDITION.id));
  if (!site) return { ok: false, error: fail("هذا الموقع غير موصول بغرفة التحكم") };
  return { ok: true, admin: site.admin, actor: { email: session.user.email, edition: site.edition } };
}
