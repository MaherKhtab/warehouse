import { TERMS } from "@/core/edition";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignInForm } from "@/components/auth/AuthForms";
import { AuthShell } from "@/components/auth/AuthShell";
import { Loading } from "@/components/ui/layout";
import { getSession } from "@/server/auth/session";

export const metadata: Metadata = { title: "تسجيل الدخول" };

async function LoginContent({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getSession()) redirect("/stores");
  const { next } = await searchParams;
  return <SignInForm next={typeof next === "string" ? next : undefined} />;
}

export default function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  return (
    <AuthShell title="تسجيل الدخول" subtitle={`مرحباً بعودتك. ادخل لمتابعة عمل ${TERMS.yourPlace}.`}>
      <Suspense fallback={<Loading variant="lines" />}>
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}
