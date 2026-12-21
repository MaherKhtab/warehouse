"use server";
// تخصيص النماذج:
//   - setCustomValuesAction: عضو المتجر (مدير فما فوق) يعدّل قيم الخانات المخصصة لسجل في متجره النشط.
//   - بقية الإجراءات لمالك المنصة فقط، عبر اتصال مالك الجداول، ولمتجر واحد يُمرَّر معرّفه صراحةً.
import { revalidatePath } from "next/cache";
import { isFormId, type FieldSettingInput } from "@/core/customization";
import {
  adminCreateCustomField,
  adminDeleteCustomField,
  adminRestoreRevision,
  adminSaveFieldSettings,
  adminUpdateCustomField,
  setRecordCustomValues,
  type AdminActor,
} from "@/core/services/customization";
import type { Database } from "@/core/db/types";
import type { ActionState } from "@/lib/action-state";
import { fail, jsonObject, ok, optionalText, text, toErrorState } from "../action-utils";
import { isPlatformAdmin, requireStore, requireUser } from "../auth/session";
import { getRuntime } from "../db";

const SAFE_PATH = /^\/(catalog|locations)(\/[0-9a-f-]{36})?$/i;

export async function setCustomValuesAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const form = text(fd, "form");
    if (!isFormId(form)) return fail("نموذج غير معروف");
    await setRecordCustomValues(ctx.db, ctx.tenant.id, form, text(fd, "recordId"), jsonObject(fd, "custom"));
    const path = text(fd, "revalidate");
    if (SAFE_PATH.test(path)) revalidatePath(path);
    return ok("حُفظت الخانات");
  } catch (e) {
    return toErrorState(e);
  }
}

// ── مالك المنصة ──

type AdminContext = { ok: true; admin: Database; actor: AdminActor } | { ok: false; error: ActionState };

async function platformAdmin(): Promise<AdminContext> {
  const session = await requireUser();
  if (!(await isPlatformAdmin())) return { ok: false, error: fail("هذه اللوحة لمالك المنصة فقط") };
  const { admin } = await getRuntime();
  if (!admin) return { ok: false, error: fail("اتصال الإدارة غير مهيأ (MIGRATION_DATABASE_URL)") };
  return { ok: true, admin, actor: { email: session.user.email } };
}

function refresh(tenantId: string) {
  revalidatePath(`/admin/tenants/${tenantId}`);
  // نماذج المتجر تُقرأ من قاعدة البيانات في كل طلب؛ هذا يبطل أي نسخة مخزنة من صفحاته
  revalidatePath("/", "layout");
}

const intOrNull = (v: string): number | null => (v === "" ? null : Number.isInteger(Number(v)) ? Number(v) : NaN);

/** حفظ إعدادات خانات نموذج واحد لمتجر واحد. الحقول: fields[] = مفاتيح، ولكل مفتاح k: hidden.k / required.k / label.k / order.k */
export async function saveFieldSettingsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const form = text(fd, "form");
    const inputs: FieldSettingInput[] = fd.getAll("fields").filter((k): k is string => typeof k === "string").map((key) => {
      const req = text(fd, `required.${key}`);
      return {
        fieldKey: key,
        hidden: fd.get(`hidden.${key}`) === "on",
        required: req === "yes" ? true : req === "no" ? false : null,
        label: optionalText(fd, `label.${key}`) ?? null,
        sortOrder: intOrNull(text(fd, `order.${key}`)),
      };
    });
    const stored = await adminSaveFieldSettings(ctx.admin, tenantId, form, inputs, ctx.actor);
    refresh(tenantId);
    return ok(stored === 0 ? "أُعيد النموذج إلى الافتراضي لهذا المتجر" : `حُفظ ${stored} تخصيصاً لهذا المتجر فقط`);
  } catch (e) {
    return toErrorState(e);
  }
}

export async function resetFormSettingsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    await adminSaveFieldSettings(ctx.admin, tenantId, text(fd, "form"), [], ctx.actor);
    refresh(tenantId);
    return ok("أُعيد النموذج إلى الافتراضي لهذا المتجر");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function createCustomFieldAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const order = intOrNull(text(fd, "sortOrder"));
    const field = await adminCreateCustomField(ctx.admin, tenantId, {
      form: text(fd, "form"),
      key: text(fd, "key"),
      label: text(fd, "label"),
      type: text(fd, "type"),
      required: fd.get("required") === "on",
      options: typeof fd.get("options") === "string" ? (fd.get("options") as string) : "",
      sortOrder: order ?? undefined,
    }, ctx.actor);
    refresh(tenantId);
    return ok(`أُضيفت الخانة «${field.label}» لهذا المتجر فقط`);
  } catch (e) {
    return toErrorState(e);
  }
}

export async function updateCustomFieldAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const order = intOrNull(text(fd, "sortOrder"));
    const options = fd.get("options");
    await adminUpdateCustomField(ctx.admin, tenantId, text(fd, "fieldId"), {
      label: text(fd, "label"),
      required: fd.get("required") === "on",
      sortOrder: order ?? undefined,
      options: typeof options === "string" ? options : undefined,
    }, ctx.actor);
    refresh(tenantId);
    return ok("حُفظت الخانة");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function toggleCustomFieldAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const active = text(fd, "active") === "true";
    await adminUpdateCustomField(ctx.admin, tenantId, text(fd, "fieldId"), { active }, ctx.actor);
    refresh(tenantId);
    return ok(active ? "أُعيد تفعيل الخانة" : "أُرشفت الخانة (القيم محفوظة)");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function deleteCustomFieldAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    await adminDeleteCustomField(ctx.admin, tenantId, text(fd, "fieldId"), ctx.actor);
    refresh(tenantId);
    return ok("حُذفت الخانة وقيمها من هذا المتجر");
  } catch (e) {
    return toErrorState(e);
  }
}

/** التراجع: point=before يعيد الحالة قبل المراجعة، وpoint=after يعيد نسخة المراجعة نفسها. */
export async function restoreRevisionAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const point = text(fd, "point") === "after" ? "after" : "before";
    const { revision, dropped } = await adminRestoreRevision(ctx.admin, tenantId, text(fd, "revisionId"), point, ctx.actor);
    refresh(tenantId);
    if (!revision) return ok("الإعدادات مطابقة لتلك الحالة أصلاً؛ لا شيء تغيّر");
    const note = dropped.length > 0 ? ` (أُسقط ${dropped.length} إعداداً لا يناسب قطاعات المتجر الحالية)` : "";
    return ok(`استُعيدت الإعدادات — المراجعة #${revision.seq}${note}`);
  } catch (e) {
    return toErrorState(e);
  }
}
