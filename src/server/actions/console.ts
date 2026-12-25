"use server";
// إجراءات غرفة التحكم (مالك المنصة فقط): معاينة أمر، تنفيذ ما عُرض، تسجيل طلب ميزة، وحالته.
// المعاينة لا تغيّر شيئاً. التنفيذ يحمل بصمة الخطة المعروضة، والخدمة ترفضه إن تغيّر الزبون منذ عرضها.
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { domainErrorMessage } from "@/core/db/error-messages";
import { DomainError } from "@/core/db/errors";
import {
  previewCommand, recordRequest, runCommand, setRequestStatus,
  type ConsoleContext, type ConsoleReply, type ConsoleSite, type DoneReply, type RequestStatus,
} from "@/core/services/console";
import type { AdminActor } from "@/core/services/customization";
import { getConsoleSites } from "../admin-sites";
import { isPlatformAdmin, requireUser } from "../auth/session";

export interface ConsoleFailure {
  kind: "error";
  message: string;
}

async function owner(): Promise<{ sites: ConsoleSite[]; actor: AdminActor } | ConsoleFailure> {
  const session = await requireUser();
  if (!(await isPlatformAdmin())) return { kind: "error", message: "غرفة التحكم لمالك المنصة فقط" };
  const sites = await getConsoleSites();
  if (sites.length === 0) return { kind: "error", message: "اتصال الإدارة غير مهيأ (MIGRATION_DATABASE_URL)" };
  return { sites, actor: { email: session.user.email } };
}

function failure(e: unknown): ConsoleFailure {
  unstable_rethrow(e); // انتهت الجلسة: التحويل إلى صفحة الدخول ليس خطأً
  if (e instanceof DomainError) return { kind: "error", message: e.code === "VALIDATION" || e.code === "NOT_FOUND" ? e.message : domainErrorMessage(e) };
  console.error("console action failed", e);
  return { kind: "error", message: "تعذر تنفيذ الأمر. تحقق من الاتصال وحاول مجدداً." };
}

function refresh() {
  // الغرفة وصفحات الزبون في هذا الموقع تُقرأ من قاعدة البيانات في كل طلب؛ هذا يبطل أي نسخة مخزنة منها
  revalidatePath("/", "layout");
}

const clean = (text: unknown) => (typeof text === "string" ? text.trim().slice(0, 500) : "");

export async function consolePreviewAction(text: string, ctx: ConsoleContext): Promise<ConsoleReply | ConsoleFailure> {
  try {
    const who = await owner();
    if ("kind" in who) return who;
    const said = clean(text);
    if (!said) return { kind: "error", message: "اكتب أو قل ما تريد" };
    return await previewCommand(who.sites, said, ctx);
  } catch (e) {
    return failure(e);
  }
}

export async function consoleRunAction(text: string, token: string, ctx: ConsoleContext): Promise<DoneReply | ConsoleReply | ConsoleFailure> {
  try {
    const who = await owner();
    if ("kind" in who) return who;
    const reply = await runCommand(who.sites, clean(text), String(token), ctx, who.actor);
    if (reply.kind === "done") refresh();
    return reply;
  } catch (e) {
    return failure(e);
  }
}

export async function consoleRequestAction(refs: readonly string[], title: string, command: string): Promise<{ kind: "ok"; message: string } | ConsoleFailure> {
  try {
    const who = await owner();
    if ("kind" in who) return who;
    const added = await recordRequest(who.sites, refs.slice(0, 200), clean(title), clean(command) || null, who.actor);
    refresh();
    return { kind: "ok", message: added > 0 ? `سُجّل الطلب «${clean(title)}» في دفتر الطلبات` : "هذا الطلب مسجل عنده أصلاً" };
  } catch (e) {
    return failure(e);
  }
}

const STATUSES: readonly RequestStatus[] = ["open", "planned", "done", "declined"];

export async function consoleRequestStatusAction(topic: string, status: RequestStatus): Promise<{ kind: "ok"; message: string } | ConsoleFailure> {
  try {
    const who = await owner();
    if ("kind" in who) return who;
    if (!STATUSES.includes(status)) return { kind: "error", message: "حالة غير معروفة" };
    await setRequestStatus(who.sites, clean(topic), status);
    refresh();
    return { kind: "ok", message: "حُفظت حالة الطلب" };
  } catch (e) {
    return failure(e);
  }
}
