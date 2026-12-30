// لا تسجيل ذاتي: الزائر يطلب تجربته، وكايروس تنشئ حسابه من غرفة التحكم.
// الاستثناء: موقع جديد بلا حساب لمالك المنصة، فيظهر نموذج إنشائه مرة واحدة.
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { EDITION } from "@/core/edition";
import { OwnerSetupForm } from "@/components/auth/AuthForms";
import { AuthShell } from "@/components/auth/AuthShell";
import { Loading } from "@/components/ui/layout";
import { askedTrade, trialMessage } from "@/components/gallery/links";
import { btn } from "@/components/ui/styles";
import { getSession } from "@/server/auth/session";
import { ownerSetupOpen } from "@/server/owner-setup";
import { supportLink } from "@/server/support";

export const metadata: Metadata = { title: "اطلب تجربتك المجانية" };

type Search = Promise<Record<string, string | string[] | undefined>>;

async function SignUpContent({ searchParams }: { searchParams: Search }) {
  if (await getSession()) redirect("/stores");
  if (await ownerSetupOpen()) return <OwnerSetupForm />;
  // جاء من صفحة مهنة: رسالته تذكر قالبها، فيُنشأ حسابه جاهزاً عليه
  const trade = askedTrade((await searchParams).trade, EDITION.id);
  const ask = supportLink(trialMessage(EDITION.id, trade));
  return (
    <div className="space-y-5">
      {trade ? <p className="rounded-xl bg-gold/10 px-4 py-3 leading-relaxed text-gold">اخترت قالب «{trade.name}». نجهّز حسابك عليه، فتدخل وتجد خانات مهنتك.</p> : null}
      <p className="leading-relaxed text-ink-600">
        {ask ? "راسلنا بواتساب باسمك واسم محلك، " : "تواصل مع كايروس باسمك واسم محلك، "}
        ويصلك بريد وكلمة مرور تدخل بهما مباشرة. التجربة ثلاثة أيام بكل الميزات، وبياناتك تبقى معك إن اشتركت.
      </p>
      {ask ? <a href={ask} target="_blank" rel="noreferrer" className={btn("primary")}>اطلبها بواتساب</a> : null}
      <p className="text-sm text-ink-600">
        وصلك حسابك؟{" "}
        <Link href="/login" className="font-medium text-ink-900 underline">
          سجّل الدخول
        </Link>
      </p>
    </div>
  );
}

export default function SignUpPage({ searchParams }: { searchParams: Search }) {
  return (
    <AuthShell title="تجربتك المجانية" subtitle="ثلاثة أيام، ونحن نجهّز لك الحساب.">
      <Suspense fallback={<Loading variant="lines" />}>
        <SignUpContent searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}
