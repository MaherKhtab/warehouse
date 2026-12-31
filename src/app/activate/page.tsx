// أول شاشة في تطبيق سطح المكتب: بدء التجربة، أو الدخول ببريد وكلمة مرور من كايروس. لا وجود لها في المواقع (proxy.ts).
import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/AuthShell";
import { ActivateForm, ResumeTrial, TrialForm } from "@/components/desktop/DesktopForms";
import { Loading } from "@/components/ui/layout";
import { APP_LOCK_TEXT, TRIAL_OVER_TEXT } from "@/core/license/app-certificate";
import { ALHADI_NAME, KAIROS_WHATSAPP } from "@/core/alhadi";
import { ALHADI } from "@/core/edition";
import { desktopState } from "@/server/desktop";
import { supportLink } from "@/server/support";

export const metadata: Metadata = { title: "فتح النسخة" };

async function Content() {
  const { verdict, support } = await desktopState();
  const trial = verdict.cert?.email === "";
  if (ALHADI && !verdict.ok && verdict.reason === "missing") {
    return (
      <div className="space-y-6">
        <ActivateForm />
        <p className="text-sm text-ink-600">لا تعرف البريد أو كلمة المرور؟ <a href={supportLink(`مرحباً، أريد تفعيل تطبيق ${ALHADI_NAME}.`, KAIROS_WHATSAPP.international)!} target="_blank" rel="noreferrer" className="font-medium text-ink-900 underline">راسل كايروس بواتساب</a></p>
      </div>
    );
  }
  if (!verdict.ok && verdict.reason === "missing") {
    return (
      <div className="space-y-6">
        <TrialForm />
        <details className="border-t border-ink-900/10 pt-5">
          <summary className="cursor-pointer font-medium text-ink-900">لديّ بريد وكلمة مرور من كايروس</summary>
          <div className="pt-4"><ActivateForm /></div>
        </details>
      </div>
    );
  }
  const over = trial && !verdict.ok && verdict.reason === "expired";
  const contact = over ? supportLink(`مرحباً، انتهت تجربتي (${verdict.cert?.store ?? ""}) وأريد النسخة.`, support ?? "") : null;
  const copy = over ? TRIAL_OVER_TEXT : verdict.ok ? null : APP_LOCK_TEXT[verdict.reason];
  return (
    <div className="space-y-6">
      {copy ? <div className="space-y-1"><p className="font-semibold text-ink-900">{copy.title}</p><p className="leading-relaxed text-ink-600">{copy.body}</p></div> : null}
      {contact ? <p><a href={contact} target="_blank" rel="noreferrer" className="font-medium text-ink-900 underline">تواصل مع كايروس بواتساب</a></p> : null}
      {trial && verdict.ok ? <ResumeTrial /> : null}
      <ActivateForm />
    </div>
  );
}

export default function ActivatePage() {
  return (
    <AuthShell title={ALHADI ? `افتح ${ALHADI_NAME}` : "افتح نسختك"} subtitle="يلزم الإنترنت في هذه الخطوة وحدها، وبعدها يعمل التطبيق بلا إنترنت.">
      <Suspense fallback={<Loading variant="lines" />}>
        <Content />
      </Suspense>
    </AuthShell>
  );
}
