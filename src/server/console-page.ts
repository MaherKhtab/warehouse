// بيانات صفحات غرفة التحكم، مرة واحدة لكل طلب: الشريط والصفحة يقرآن النسخة نفسها.
// كل صفحة تتحقق من مالك المنصة بنفسها عبر getConsole (التخطيط لا يُعاد تنفيذه عند التنقل، فلا يُعتمد عليه).
import { cache } from "react";
import { EDITION } from "@/core/edition";
import { listCustomers, sweepExpiredFeatures, type ConsoleSite, type CustomerCard, type SiteState } from "@/core/services/console";
import { parseSlug } from "@/components/console/links";
import { getConsoleSites } from "./admin-sites";
import { isPlatformAdmin, requireUser } from "./auth/session";

export type ConsoleAccess = { ok: true; sites: ConsoleSite[]; email: string } | { ok: false; reason: string };

export const getConsole = cache(async (): Promise<ConsoleAccess> => {
  const session = await requireUser();
  if (!(await isPlatformAdmin())) return { ok: false, reason: "هذه الغرفة لمالك المنصة وحده، وبريدك ليس ضمن PLATFORM_ADMIN_EMAILS." };
  const sites = await getConsoleSites();
  if (sites.length === 0) return { ok: false, reason: "اتصال الإدارة غير مهيأ على هذا الخادم: اضبط MIGRATION_DATABASE_URL ثم أعد النشر." };
  return { ok: true, sites, email: session.user.email };
});

/** زبائن كل المواقع الموصولة، بعد تسجيل ما انتهت مدته من ميزات مؤقتة. */
export const getConsoleCustomers = cache(async (): Promise<{ customers: CustomerCard[]; sites: SiteState[] }> => {
  const access = await getConsole();
  if (!access.ok) return { customers: [], sites: [] };
  // الميزة المؤقتة تُقفل في موعدها وحدها؛ هذا يكتب ذلك في محادثة الزبون. فشله لا يمنع فتح الغرفة
  await Promise.all(access.sites.map((s) => sweepExpiredFeatures(s).catch(() => 0)));
  return listCustomers(access.sites);
});

/** الزبون من رابطه («warehouse-1» أو «1»)، مع موقعه. null = لا زبون بهذا الرقم. */
export async function findCustomer(slug: string): Promise<{ card: CustomerCard; site: ConsoleSite; customers: CustomerCard[] } | null> {
  const access = await getConsole();
  const want = parseSlug(slug, EDITION.id);
  if (!access.ok || !want) return null;
  const { customers } = await getConsoleCustomers();
  // رقم بلا موقع: زبون القسم الجاري، وإلا أي قسم (الأرقام لا تتكرر في القاعدة المشتركة)
  const card = customers.find((c) => c.site === want.site && c.no === want.no) ?? (/^\d+$/.test(slug) ? customers.find((c) => c.no === want.no) : undefined);
  const site = access.sites.find((s) => s.id === card?.site);
  return card && site ? { card, site, customers } : null;
}
