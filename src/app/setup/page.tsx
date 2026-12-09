import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { EDITION } from "@/core/edition";
import { LocalSetupWorkspace, StoreSetupWorkspace } from "@/components/setup/SetupWorkspace";
import { Loading, PageHeader } from "@/components/ui/layout";
import { requireUser, getStoreContext } from "@/server/auth/session";

export const metadata: Metadata = { title: "تهيئة القطاع التجاري" };

async function SetupLoader() {
  await requireUser();
  const ctx = await getStoreContext();
  if (ctx?.role === "owner") {
    return (
      <StoreSetupWorkspace
        key={ctx.tenant.id}
        storeName={ctx.tenant.name}
        initial={{ sectors: ctx.tenant.sectors, primary: ctx.tenant.primarySector }}
      />
    );
  }
  return (
    <div className="space-y-4">
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
        {ctx ? "تعديل قطاعات المتجر للمالك فقط؛ هذه معاينة محلية لا تُحفظ." : "لا يوجد متجر نشط؛ هذه معاينة محلية لا تُحفظ."}
      </p>
      <LocalSetupWorkspace />
    </div>
  );
}

export default function SetupPage() {
  // إصدار المستودعات يُباع منفصلاً: لا شاشة اختيار قطاعات (تبقى في النواة لإصدارات أخرى).
  if (!EDITION.showSectorSetup) redirect("/");
  return (
    <div className="space-y-6">
      <PageHeader
        title="تهيئة القطاع التجاري"
        description="فعّل قطاعاً أو أكثر. كل القطاعات تعمل على نفس جداول المخزون؛ الاختلاف في الحقول والمصطلحات فقط."
      />
      <Suspense fallback={<Loading />}>
        <SetupLoader />
      </Suspense>
    </div>
  );
}
