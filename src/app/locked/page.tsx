// وجهة كل صفحة أو عملية بعد انتهاء المدة (requireStore). الغلاف قد يكون محفوظاً في المتصفح من قبل الانتهاء، فتعرض الصفحة القفل بنفسها.
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { TrialGate } from "@/components/shell/TrialGate";
import { getTrialLock } from "@/server/auth/session";

export const metadata: Metadata = { title: "انتهت المدة" };

async function Locked() {
  if (!(await getTrialLock())) redirect("/");
  return <TrialGate>{null}</TrialGate>;
}

export default function LockedPage() {
  return (
    <Suspense fallback={null}>
      <Locked />
    </Suspense>
  );
}
