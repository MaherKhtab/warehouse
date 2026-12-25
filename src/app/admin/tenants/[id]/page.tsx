// رابط قديم بمعرّف المتجر: يفتح التعديل اليدوي للزبون نفسه برقمه.
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getConsoleCustomers } from "@/server/console-page";
import { customerHref } from "@/components/console/links";

async function Forward({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const card = (await getConsoleCustomers()).customers.find((c) => c.tenantId === id);
  if (!card) notFound();
  return redirect(`${customerHref(card.ref, card.no)}/edit`);
}

export default function OldTenantPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={null}>
      <Forward params={params} />
    </Suspense>
  );
}
