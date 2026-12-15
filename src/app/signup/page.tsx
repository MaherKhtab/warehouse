import { TERMS } from "@/core/edition";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignUpForm } from "@/components/auth/AuthForms";
import { AuthShell } from "@/components/auth/AuthShell";
import { Loading } from "@/components/ui/layout";
import { getSession } from "@/server/auth/session";

export const metadata: Metadata = { title: "حساب جديد" };

async function SignUpContent() {
  if (await getSession()) redirect("/stores");
  return <SignUpForm />;
}

export default function SignUpPage() {
  return (
    <AuthShell title="حساب جديد" subtitle={`أنشئ حسابك، ثم ${TERMS.yourPlace} ببيانات تجريبية جاهزة.`}>
      <Suspense fallback={<Loading variant="lines" />}>
        <SignUpContent />
      </Suspense>
    </AuthShell>
  );
}
