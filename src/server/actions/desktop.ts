"use server";
// إجراءات نسخة سطح المكتب: التجربة، والتفعيل، والتحقق من التجديد، وهواتف المحل. مرفوضة على المواقع.
import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DESKTOP, EDITION } from "@/core/edition";
import { chooseOwnTemplate } from "@/core/services/own-template";
import type { ActionState } from "@/lib/action-state";
import { fail, ok, text, toErrorState } from "../action-utils";
import { getAuth } from "../auth";
import { requireStore } from "../auth/session";
import { getRuntime } from "../db";
import { templatesOpen, activateDesktop, desktopState, openSession, refreshLicense, resumeTrial, startTrial } from "../desktop";
import { setLan } from "../desktop-lan";

const ONLY = "متاح في تطبيق سطح المكتب فقط";
/** بدء التجربة ومتابعتها من شاشة هذا الجهاز وحده، لا من هاتف على الشبكة. */
const onThisDevice = async () => /^(localhost|127\.0\.0\.1)(:|$)/.test((await headers()).get("host") ?? "");

async function enter(email: string, password: string, tenantId: string): Promise<void> {
  const session = await (await getAuth()).api.signInEmail({ body: { email, password }, headers: await headers() });
  await openSession(session.token, tenantId);
}

export async function startTrialAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  if (!DESKTOP || !(await onThisDevice())) return fail(ONLY);
  const input = { name: text(fd, "name"), store: text(fd, "store"), whatsapp: text(fd, "whatsapp") };
  if (!input.name || !input.store || !input.whatsapp) return fail("اكتب اسمك واسم محلك ورقم واتساب");
  try {
    const password = randomBytes(24).toString("base64url");
    const r = await startTrial(input, password);
    if (!r.ok) return fail(r.message);
    await enter(r.email, password, r.tenantId);
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath("/", "layout");
  redirect("/");
}

/** خرج من التجربة أثناء مدتها: يعود إليها بلا كلمة مرور، على هذا الجهاز. */
export async function resumeTrialAction(): Promise<ActionState> {
  if (!DESKTOP || !(await onThisDevice())) return fail(ONLY);
  try {
    const password = randomBytes(24).toString("base64url");
    const r = await resumeTrial(password);
    if (!r) return fail("لا تجربة سارية على هذا الجهاز");
    await enter(r.email, password, r.tenantId);
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath("/", "layout");
  redirect("/");
}

export async function activateAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  if (!DESKTOP) return fail(ONLY);
  const email = text(fd, "email").toLowerCase();
  const password = text(fd, "password");
  if (!email || !password) return fail("أدخل البريد وكلمة المرور");
  try {
    const r = await activateDesktop(email, password);
    if (!r.ok) return fail(r.message);
    await enter(r.email, password, r.tenantId);
  } catch (error) {
    return toErrorState(error);
  }
  revalidatePath("/", "layout");
  redirect("/");
}

export async function checkLicenseAction(): Promise<ActionState> {
  if (!DESKTOP) return fail(ONLY);
  try {
    const { admin } = await getRuntime();
    const problem = await refreshLicense(admin!);
    revalidatePath("/", "layout");
    return problem ? fail(problem) : ok("تم التحقق من نسختك");
  } catch (error) {
    return toErrorState(error);
  }
}

export async function lanAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  if (!DESKTOP) return fail(ONLY);
  try {
    await requireStore("owner");
    const on = text(fd, "on") === "1";
    // في التجربة لا بريد ولا كلمة مرور يدخل بهما الهاتف
    if (on && !(await desktopState()).verdict.cert?.email) return fail("هواتف المحل متاحة بعد أن تفتح لك كايروس النسخة ببريد وكلمة مرور");
    await setLan((await getRuntime()).admin!, on);
    revalidatePath("/settings/license");
    return ok(on ? "يمكن للهواتف أن تدخل الآن" : "أُغلق دخول الهواتف");
  } catch (error) {
    return toErrorState(error);
  }
}

/** يختار صاحب المحل قالب مهنته على جهازه، إن فتحها له مالك المنصة. في المواقع يطبّقه مالك المنصة من غرفة التحكم. */
export async function chooseTradeAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  if (!DESKTOP) return fail(ONLY);
  try {
    const ctx = await requireStore("owner");
    if (!(await templatesOpen())) return fail("قوالب المهن غير مفتوحة لنسختك. اطلبها من كايروس.");
    const name = await chooseOwnTemplate((await getRuntime()).admin!, ctx.tenant.id, text(fd, "trade") || null, EDITION);
    revalidatePath("/", "layout");
    return ok(name ? `صار نظامك على قالب «${name}». جرّب إضافة صنف.` : "عدت إلى الوضع العادي");
  } catch (error) {
    return toErrorState(error);
  }
}
