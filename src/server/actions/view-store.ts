"use server";
// مشاهدة متجر زبون من غرفة التحكم (مالك المنصة فقط). القراءة فقط مفروضة في قاعدة البيانات: انظر viewerDatabase.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { EDITION } from "@/core/edition";
import { logStoreView, parseRef } from "@/core/services/console";
import { customerHref } from "@/components/console/links";
import { getConsole, getConsoleCustomers } from "../console-page";
import { VIEW_COOKIE, getStoreContext } from "../auth/session";

export async function openStoreAction(fd: FormData): Promise<void> {
  const access = await getConsole();
  const { site, tenantId } = parseRef(String(fd.get("ref") ?? ""));
  const here = access.ok ? access.sites.find((s) => s.id === site && s.id === EDITION.id) : undefined;
  if (!access.ok || !here) redirect("/admin");
  await logStoreView(here, tenantId, { email: access.email });
  (await cookies()).set(VIEW_COOKIE, tenantId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 });
  redirect("/");
}

export async function closeStoreAction(): Promise<void> {
  const ctx = await getStoreContext();
  (await cookies()).delete(VIEW_COOKIE);
  const card = ctx?.viewing ? (await getConsoleCustomers()).customers.find((c) => c.tenantId === ctx.tenant.id) : undefined;
  redirect(card ? customerHref(card.ref, card.no) : "/admin");
}
