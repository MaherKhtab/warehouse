// حدّ الترخيص في التخطيط (خادم): يلف المحتوى بحارس الترخيص للعميل داخل متجر.
// مالك المنصة ومن لا متجر له لا يحتاجون ترخيص أوفلاين.
import type { ReactNode } from "react";
import { getStoreContext, getTrialLock, isPlatformAdmin } from "@/server/auth/session";
import { LicenseGuard } from "./LicenseGuard";

export async function LicenseBoundary({ children }: { children: ReactNode }) {
  const ctx = await getStoreContext();
  if (!ctx || (await isPlatformAdmin())) return children;
  const lock = await getTrialLock();
  return (
    <LicenseGuard userId={ctx.user.id} tenantId={ctx.tenant.id} serverLocked={lock !== null}>
      {children}
    </LicenseGuard>
  );
}
