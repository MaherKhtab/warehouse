// زبائن التطبيقات لصفحات غرفة التحكم، مرة واحدة لكل طلب.
import { cache } from "react";
import { ago } from "@/core/console/when";
import { appHref, appNo, appStatus } from "@/core/console/apps";
import { dayMonth } from "@/core/customization-snapshot";
import { APP_NAMES } from "@/core/license/app-certificate";
import { listAppLicenses, type AppLicense, type AppLicenseStatus } from "@/core/services/app-licenses";
import type { LicenseRow } from "@/components/console/AccessDesk";
import { requestTime } from "./clock";
import { getConsole } from "./console-page";

/** قاعدة لم تُرحَّل بعد لا توقف الغرفة: قائمة فارغة. */
export const getAppCustomers = cache(async (): Promise<AppLicense[]> => {
  const access = await getConsole();
  if (!access.ok) return [];
  return listAppLicenses(access.sites[0]!.admin, requestTime()).catch((error: unknown) => {
    console.error("app licenses", error);
    return [];
  });
});

const STATUS: Readonly<Record<AppLicenseStatus, { label: string; tone: string }>> = {
  waiting: { label: "لم تُستعمل بعد", tone: "" },
  trial: { label: "تجربة مجانية", tone: "gold" },
  active: { label: "مشترك", tone: "ok" },
  expired: { label: "انتهت", tone: "warn" },
  suspended: { label: "موقوفة", tone: "bad" },
};

export function licenseRow(l: AppLicense, now: number): LicenseRow {
  return {
    id: l.id, no: appNo(l.no), href: appHref(l.no), app: APP_NAMES[l.app], name: l.customerName, store: l.storeName, email: l.email, whatsapp: l.whatsapp,
    status: STATUS[l.status].label, tone: STATUS[l.status].tone, line: appStatus(l, now).text, started: l.started, suspended: l.status === "suspended",
    device: l.deviceName, templates: l.app === "accounting" ? l.templates : null,
    until: l.permanent ? "دائمة" : l.expiresAt ? `${l.status === "expired" ? "انتهت" : "حتى"} ${dayMonth(l.expiresAt)}` : `${l.days} يوماً من أول تفعيل`,
    seen: l.lastSeenAt ? ago(l.lastSeenAt, new Date(now)) : "—",
  };
}
